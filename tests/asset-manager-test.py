import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

from PIL import Image

spec = importlib.util.spec_from_file_location("manage_assets", Path(__file__).resolve().parents[1] / "scripts/manage-assets.py")
assets = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assets)


class AssetBatch(unittest.TestCase):
    def test_duplicate_prepare_review_apply_and_rollback(self):
        with tempfile.TemporaryDirectory(prefix="fitquest-assets-test-") as temporary:
            root = (Path(temporary) / "intake").resolve()
            new_repo = (Path(temporary) / "preview").resolve()
            old_repo = assets.REPO
            assets.REPO = new_repo
            self.addCleanup(setattr, assets, "REPO", old_repo)
            drop = root / assets.INBOX
            drop.mkdir(parents=True)
            raw = io.BytesIO()
            picture = Image.new("RGBA", (32, 24), (120, 170, 85, 255))
            picture.putpixel((0, 0), (0, 0, 0, 0))
            picture.save(raw, "PNG")
            original = raw.getvalue()
            (drop / "new.png").write_bytes(original)
            (drop / "repeat.png").write_bytes(original)
            ledger = {}
            assets.scan(root, ledger, process=True)
            self.assertEqual(len(ledger), 1)
            row = next(iter(ledger.values()))
            self.assertTrue(row["alpha"])
            self.assertEqual(row["duplicates"], [assets.INBOX + "/repeat.png"])
            self.assertTrue((root / row["prepared"]).exists())
            common = dict(id=row["id"], sha256=row["sha256"], approved=True,
                          originKind="generated-illustration", source="synthetic test",
                          usage="form", screens=["form"])
            existing = {**common, "destination": "content/forms/existing.webp"}
            new = {**common, "destination": "content/forms/added.webp"}
            destination = new_repo / existing["destination"]
            destination.parent.mkdir(parents=True)
            destination.write_bytes(b"previous")
            with self.assertRaises(ValueError):
                assets.reviewed_batch(root, ledger, [{**existing, "approved": False}])
            self.assertEqual(destination.read_bytes(), b"previous")
            # Distinct approved images can be applied as one transaction.
            picture.putpixel((1, 1), (0, 0, 0, 255))
            picture.save(drop / "independent.png")
            assets.scan(root, ledger, process=True)
            second = next(value for value in ledger.values() if value is not row)
            new.update(id=second["id"], sha256=second["sha256"])
            assets.reviewed_batch(root, ledger, [existing, new])
            self.assertTrue(assets.identify(assets.read_image(destination.read_bytes()))[0])
            self.assertTrue((new_repo / new["destination"]).exists())
            assets.reviewed_batch(root, ledger, [existing, new], restore=True)
            self.assertEqual(destination.read_bytes(), b"previous")
            self.assertFalse((new_repo / new["destination"]).exists())
            self.assertEqual((drop / "new.png").read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
