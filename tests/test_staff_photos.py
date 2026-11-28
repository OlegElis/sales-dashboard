import json
from pathlib import Path
import tempfile
import unittest
from sync_staff_photos import manager_ids, photo_extension, sync_photos, check_photo_url, encoded_photo_url


class PhotosTest(unittest.TestCase):
    def test_real_ids_and_image_types(self):
        rows = [["deal", "", "", "", "", "96200"] + [""] * 9,
                ["meeting", "", "", "", "", "legacy:690"] + [""] * 9,
                ["deal", "", "", "", "", "30"] + [""] * 8 + ["1"]]
        self.assertEqual(manager_ids(rows), ["96200"])
        self.assertEqual(photo_extension(b"\xff\xd8\xffpicture"), "jpg")
        with self.assertRaises(ValueError):
            photo_extension(b"<html>login</html>")
        with self.assertRaises(ValueError):
            check_photo_url("http://localhost/private")
        self.assertEqual(encoded_photo_url("https://cdn-ru.bitrix24.ru/a b/Фото%20.jpg?q=1%2B2"),
                         "https://cdn-ru.bitrix24.ru/a%20b/%D0%A4%D0%BE%D1%82%D0%BE%20.jpg?q=1%2B2")

    def test_index_has_no_url_or_employee_details(self):
        class Client:
            def list_all(self, method, params, project):
                self.method, self.params = method, params
                return [project({"ID": "96200", "PERSONAL_PHOTO": "https://cdn-ru.bitrix24.ru/private",
                                 "NAME": "Не сохранять", "EMAIL": "Не сохранять"}),
                        project({"ID": "66682", "PERSONAL_PHOTO": ""})]
        with tempfile.TemporaryDirectory() as tmp:
            client = Client()
            report = sync_photos(client, ["66682", "96200"], Path(tmp), lambda url: b"\xff\xd8\xffpicture")
            self.assertEqual(client.method, "user.get")
            self.assertEqual(report["photos"], 1)
            self.assertEqual(report["missing_ids"], ["66682"])
            text = (Path(tmp) / "index.json").read_text()
            self.assertNotIn("https:", text)
            self.assertNotIn("Не сохранять", text)
            self.assertTrue((Path(tmp) / Path(json.loads(text)["photos"]["96200"]).name).is_file())


if __name__ == "__main__":
    unittest.main()
