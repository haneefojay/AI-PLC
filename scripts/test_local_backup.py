"""Synthetic expiry and corruption checks. Never touch an existing backup directory."""

import tempfile
import unittest
from pathlib import Path

import local_backup


class BackupTest(unittest.TestCase):
    def test_rotation_and_corruption(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)
            for i in range(1, 10):
                day = path / f"2026010{i}T000000Z"
                day.mkdir()
                (day / "verified").touch()
            unrelated = path / "20250101T000000Z"
            unrelated.mkdir()
            local_backup.rotate(path)
            self.assertTrue(unrelated.exists())
            self.assertEqual(len(list(path.glob("*/verified"))), 7)
            self.assertTrue((path / "20260103T000000Z").exists())
            dump = path / "database.dump"
            dump.write_bytes(b"archive")
            dump.with_suffix(".sha256").write_text(local_backup.digest(dump))
            dump.write_bytes(b"corrupt")
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                local_backup.verify(dump)


if __name__ == "__main__":
    unittest.main()
