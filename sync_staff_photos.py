"""Локальные фотографии менеджеров. CRM только на чтение, без публикации."""

import hashlib
import json
from datetime import datetime
from pathlib import Path
import re
import sys
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parent
PHOTO_DIR = ROOT / "out/staff-photos"
MAX_BYTES = 5 * 1024 * 1024


def manager_ids(rows):
    return sorted({str(row[5]) for row in rows
                   if len(row) > 14 and row[0] in {"deal", "meeting"}
                   and str(row[14]).lower() not in {"1", "true", "y"}
                   and re.fullmatch(r"[1-9][0-9]*", str(row[5]))}, key=int)


def photo_extension(data):
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "webp"
    raise ValueError("Не изображение JPEG, PNG или WebP")


def check_photo_url(url):
    parsed = urllib.parse.urlsplit(url)
    host = parsed.hostname or ""
    if (parsed.scheme != "https" or parsed.username or parsed.password
            or not any(host == d or host.endswith("." + d)
                       for d in ("bitrix24.ru", "bitrix24.com", "bitrix24.net"))):
        raise ValueError("Не адрес фотографии Битрикс24")


def encoded_photo_url(url):
    check_photo_url(url)
    parsed = urllib.parse.urlsplit(url)
    # Имена загруженных файлов в PERSONAL_PHOTO бывают с пробелами и кириллицей.
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc,
        urllib.parse.quote(parsed.path, safe="/%:@"),
        urllib.parse.quote(parsed.query, safe="=&%:+,/?"), ""))


class PhotoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_photo_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, encoded_photo_url(newurl))


def download_photo(url):
    check_photo_url(url)
    opener = urllib.request.build_opener(PhotoRedirect())
    with opener.open(encoded_photo_url(url), timeout=25) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Фотография больше 5 МБ")
    photo_extension(data)
    return data


def sync_photos(client, ids, directory=PHOTO_DIR, download=download_photo):
    directory.mkdir(parents=True, exist_ok=True)
    index_path = directory / "index.json"
    previous = json.loads(index_path.read_text()) if index_path.exists() else {}
    photos, missing, failed = {}, [], {}
    rows = client.list_all("user.get", {"filter": {"ID": [int(i) for i in ids]}},
                           project=lambda r: {"id": str(r["ID"]),
                                              "photo": r.get("PERSONAL_PHOTO") or ""}) if ids else []
    if len({r['id'] for r in rows}) != len(rows) or any(r['id'] not in ids for r in rows):
        raise ValueError("CRM вернула посторонний или повторный ID сотрудника")
    by_id = {row["id"]: row for row in rows}
    for user_id in ids:
        url = by_id.get(user_id, {}).get("photo")
        if not url:
            missing.append(user_id)
            continue
        try:
            data = download(url)
            ext = photo_extension(data)
            filename = user_id + "-" + hashlib.sha256(data).hexdigest()[:12] + "." + ext
            target = directory / filename
            if not target.exists():
                target.write_bytes(data)
            photos[user_id] = "out/staff-photos/" + filename
        except Exception as error:
            # Исключение загрузчика может содержать подписанный URL. Его не выводим.
            failed[user_id] = type(error).__name__
            old = previous.get("photos", {}).get(user_id, "")
            if re.fullmatch(r"out/staff-photos/" + user_id + r"-[a-f0-9]{12}\.(jpg|png|webp)", old):
                if (directory / Path(old).name).is_file():
                    photos[user_id] = old
    index = {"version": 1, "updated_at": datetime.now(ZoneInfo("Asia/Novosibirsk")).isoformat(),
             "photos": photos, "missing_ids": missing, "failed_ids": failed}
    temporary = directory / "index.json.tmp"
    temporary.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(index_path)
    return {"requested": len(ids), "photos": len(photos), "missing_ids": missing,
            "urls_with_spaces": sum(" " in r['photo'] for r in rows),
            "failed_ids": failed, "bytes": sum(p.stat().st_size for p in
               (directory / Path(value).name for value in photos.values()))}


def main():
    # Используем существующий клиент и его белый список. Вебхук не попадает в файлы.
    sys.path.insert(0, str(ROOT.parent / "b24-rawdata"))
    from b24_client import ReadOnlyClient, keychain_webhook, ClientError
    try:
        feed = json.loads((ROOT / "out/legacy-pulse-feed.json").read_text())
        ids = manager_ids(feed["rows"])
        report = sync_photos(ReadOnlyClient(keychain_webhook()), ids)
        print(json.dumps(report, ensure_ascii=False))
        return 1 if report["failed_ids"] else 0
    except ClientError as error:
        print(str(error))  # Сообщение клиента специально очищено от URL и секретов.
    except Exception as error:
        print("Загрузка фотографий не завершена: " + type(error).__name__)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
