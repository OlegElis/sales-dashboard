import copy
import hashlib
import json
import unittest

from firebase_snapshot import prepare


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        self.feed = {"headers": ["kind", "id", "snapshot_at", "expected_rows"],
                     "rows": [["deal", 1, "stamp", ""], ["meta", "snapshot", "stamp", 1]]}

    def test_lossless_and_digest(self):
        result = prepare(self.feed)
        self.assertEqual(json.loads(result["payload"]), self.feed)
        self.assertEqual(result["revision"], hashlib.sha256(result["payload"].encode()).hexdigest())

    def test_incomplete_mixed_and_duplicate(self):
        for change in [lambda f: f["rows"].pop(0), lambda f: f["rows"][0].__setitem__(2, "old"),
                       lambda f: f["rows"].insert(0, copy.deepcopy(f["rows"][0]))]:
            feed = copy.deepcopy(self.feed)
            change(feed)
            with self.assertRaises(ValueError):
                prepare(feed)


if __name__ == "__main__":
    unittest.main()
