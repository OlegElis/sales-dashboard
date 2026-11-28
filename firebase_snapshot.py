"""Prepare the existing verified feed for private Firebase, without changing CRM or schedules."""
import argparse
import hashlib
import json
import urllib.request
from pathlib import Path


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def prepare(feed):
    rows, headers = feed.get("rows", []), feed.get("headers", [])
    if not rows or not headers or any(len(row) != len(headers) for row in rows):
        raise ValueError("Неверный формат снимка")
    index = {name: i for i, name in enumerate(headers)}
    meta = [r for r in rows if r[index["kind"]] == "meta"]
    if len(meta) != 1 or int(meta[0][index["expected_rows"]]) != len(rows) - 1:
        raise ValueError("Неполный снимок")
    keys = [(r[index["kind"]], str(r[index["id"]])) for r in rows]
    if len(keys) != len(set(keys)):
        raise ValueError("Повтор записи")
    stamp = meta[0][index["snapshot_at"]]
    if any(r[index["snapshot_at"]] != stamp for r in rows):
        raise ValueError("Смешение срезов")
    # Rows remain byte-for-byte equivalent values. The existing adapter owns calculations.
    payload = encode({"headers": headers, "rows": rows})
    if len(payload) >= 10_000_000:
        raise ValueError("Снимок превышает лимит строки Firebase; нужна разбивка")
    return {"version": 1, "revision": hashlib.sha256(payload).hexdigest(),
            "snapshotAt": stamp, "payload": payload.decode()}


def emulator_request(path, body, *, auth=False):
    # Intentionally has no production URL or credentials. Only local emulators.
    url = ("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/" + path + "?key=demo-pulse-private" if auth else
           "http://127.0.0.1:9000/" + path + ".json?ns=demo-pulse-private-default-rtdb")
    request = urllib.request.Request(url, data=encode(body), method="POST" if auth else "PUT",
                                   headers={"Content-Type": "application/json", **({} if auth else {"Authorization": "Bearer owner"})})
    with urllib.request.urlopen(request, timeout=40) as response:
        return json.load(response)


def seed(snapshot):
    from urllib.parse import urlencode
    user = emulator_request("accounts:signInWithIdp", {
        "postBody": urlencode({"providerId": "google.com", "id_token": json.dumps({
            "sub": "test-owner@pulse.example", "email": "owner@pulse.example", "email_verified": True, "name": "Владелец - локальный тест"})}),
        "requestUri": "http://127.0.0.1", "returnSecureToken": True}, auth=True)
    emulator_request("pulsePrivate", {"ownerUid": user["localId"], "snapshot": snapshot,
        "access": {"employee@pulse,example": {"email": "employee@pulse.example", "enabled": True, "addedAt": 0}},
        "settings": {"planDefault": {"deals": 16, "avgCheck": 225000, "conv1": 25, "conv24": 65, "total": 100}}})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--feed", type=Path, default=Path("out/legacy-pulse-feed.json"))
    parser.add_argument("--seed-emulator", action="store_true", help="Only 127.0.0.1; replaces test data")
    args = parser.parse_args()
    snapshot = prepare(json.loads(args.feed.read_text()))
    target = Path("out/private-firebase-snapshot.json")
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(encode(snapshot))
    if args.seed_emulator:
        seed(snapshot)
    print(json.dumps({"status": "local_emulator" if args.seed_emulator else "prepared_locally",
                      "bytes": len(encode(snapshot)), "revision": snapshot["revision"]}))


if __name__ == "__main__":
    main()
