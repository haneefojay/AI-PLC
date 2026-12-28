"""Backup the local Compose database. Restore only into an isolated temporary container."""
# ruff: noqa: S603 - fixed Docker commands with argument lists and no shell

import argparse
import datetime as dt
import gzip
import hashlib
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

DOCKER = shutil.which("docker") or "/usr/bin/docker"
ROOT = Path("var/backups")
IMAGE = "postgres:17-alpine"
CHECKS = """
DO $$
BEGIN
IF (SELECT count(*) FROM pg_trigger WHERE tgenabled='O' AND tgname IN
('audit_events_append_only','runs_guard','run_traces_immutable')) <> 3 THEN
RAISE EXCEPTION 'integrity triggers missing';
END IF;
IF EXISTS (SELECT 1 FROM organizations o WHERE NOT EXISTS
(SELECT FROM memberships m WHERE m.organization_id=o.id AND m.role='owner'))
THEN RAISE EXCEPTION 'owner missing'; END IF;
IF EXISTS (SELECT FROM organizations o JOIN memberships m ON m.organization_id=o.id
WHERE o.personal GROUP BY o.id HAVING count(*) <> 1)
THEN RAISE EXCEPTION 'personal workspace shared'; END IF;
IF EXISTS (SELECT FROM platform_staff s LEFT JOIN users u ON u.id=s.user_id
LEFT JOIN mfa_totp f ON f.user_id=s.user_id
WHERE u.email_verified_at IS NULL OR f.confirmed_at IS NULL OR u.deletion_due IS NOT NULL)
THEN RAISE EXCEPTION 'invalid staff credentials'; END IF;
IF EXISTS (SELECT 1 FROM runs r WHERE status='passed' AND
(SELECT count(*) FROM run_scenarios s JOIN run_traces t
ON t.run_id=s.run_id AND t.scenario_id=s.scenario_id AND t.sha256=s.trace_sha256
WHERE s.run_id=r.id AND s.outcome='passed') <> r.scenarios_total)
THEN RAISE EXCEPTION 'missing verification evidence'; END IF;
END $$;
SELECT (SELECT version_num FROM alembic_version) AS revision,
(SELECT count(*) FROM users) AS accounts,(SELECT count(*) FROM projects) AS projects,
(SELECT count(*) FROM platform_staff) AS staff,
(SELECT count(*) FROM audit_events) AS events,(SELECT count(*) FROM runs) AS runs;
"""


def digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def verify(dump: Path) -> None:
    if digest(dump) != dump.with_suffix(".sha256").read_text().strip():
        raise ValueError("Backup checksum mismatch")
    name = "b12-restore-" + uuid4().hex
    subprocess.run(
        [
            DOCKER,
            "run",
            "-d",
            "--rm",
            "--network",
            "none",
            "--name",
            name,
            "--tmpfs",
            "/var/lib/postgresql/data:rw,size=2g",
            "-e",
            "POSTGRES_HOST_AUTH_METHOD=trust",
            IMAGE,
        ],
        check=True,
    )
    cli = [DOCKER, "exec", "-i", name]
    try:
        for _ in range(90):
            if (
                subprocess.run(
                    [*cli, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                    stdout=subprocess.DEVNULL,
                ).returncode
                == 0
            ):
                break
            time.sleep(1)
        else:
            raise TimeoutError("Restore database did not start")
        with dump.open("rb") as source:
            subprocess.run(
                [
                    *cli,
                    "pg_restore",
                    "-U",
                    "postgres",
                    "--exit-on-error",
                    "--no-owner",
                    "--no-acl",
                    "-d",
                    "postgres",
                ],
                stdin=source,
                check=True,
            )
        psql = [*cli, "psql", "-X", "-U", "postgres", "-v", "ON_ERROR_STOP=1"]
        subprocess.run(psql, input=CHECKS, text=True, check=True)
        query = "SELECT sha256,encode(data,'hex') FROM run_traces"
        with subprocess.Popen([*psql, "-Atc", query], stdout=subprocess.PIPE) as proc:
            if proc.stdout is None:
                raise RuntimeError("Missing trace output")
            total = 0
            for row in proc.stdout:
                expected, blob = row.decode().strip().split("|")
                if hashlib.sha256(gzip.decompress(bytes.fromhex(blob))).hexdigest() != expected:
                    raise ValueError("Restored trace checksum mismatch")
                total += 1
            if proc.wait():
                raise RuntimeError("Trace read failed")
            print(f"Verified {total} restored traces")
    finally:
        subprocess.run([DOCKER, "stop", "-t", "5", name], check=True)


def rotate(directory: Path) -> None:
    verified = sorted(p for p in directory.glob("20??????T??????Z") if (p / "verified").is_file())
    for old in verified[:-7]:
        if old.is_symlink():
            continue
        for file in ("database.dump", "database.sha256", "verified"):
            (old / file).unlink(missing_ok=True)
        old.rmdir()


def backup(database: str) -> None:
    if not re.fullmatch("aiplc(_[a-z0-9]+)?", database):
        raise ValueError("Only local aiplc databases are supported")
    directory = ROOT / database
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        _snapshot(database)
    except Exception:
        (directory / "failed").touch()
        raise
    (directory / "failed").unlink(missing_ok=True)


def _snapshot(database: str) -> None:
    directory = ROOT / database
    with TemporaryDirectory(dir=directory) as temp:
        path = Path(temp)
        dump = path / "database.dump"
        with dump.open("xb") as out:
            subprocess.run(
                [
                    DOCKER,
                    "compose",
                    "exec",
                    "-T",
                    "postgres",
                    "pg_dump",
                    "-U",
                    "aiplc",
                    "-Fc",
                    "-d",
                    database,
                ],
                stdout=out,
                check=True,
            )
        dump.with_suffix(".sha256").write_text(digest(dump))
        verify(dump)
        (path / "verified").write_text(str(int(time.time())))
        path.rename(directory / dt.datetime.now(dt.UTC).strftime("%Y%m%dT%H%M%SZ"))
    rotate(directory)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", default="aiplc")
    parser.add_argument("--verify", type=Path)
    parser.add_argument("--daily", action="store_true")
    args = parser.parse_args()
    if args.verify:
        verify(args.verify)
    elif args.daily:
        while True:
            try:
                backup(args.database)
            except (OSError, subprocess.SubprocessError, ValueError, RuntimeError) as exc:
                print(f"Backup failed ({type(exc).__name__}), retry in one hour", flush=True)
                time.sleep(3600)
            else:
                time.sleep(86400)
    else:
        backup(args.database)
