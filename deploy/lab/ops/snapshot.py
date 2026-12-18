"""Offline local volume backup + extraction drill; export counts only."""

import hashlib
import sqlite3
import sys
import tarfile
import tempfile
from pathlib import Path

root = Path("/app/backend/data")
name = Path("/snap/volume.tar.gz")


def scan(tree):
    files = {}
    dbs = media = 0
    for p in tree.rglob("*"):
        if p.is_symlink() or not (p.is_dir() or p.is_file()):
            raise ValueError("Unexpected file in lab")
        if not p.is_file():
            continue
        with p.open("rb") as stream:
            sqlite = stream.read(16) == b"SQLite format 3\0"
            stream.seek(0)
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if sqlite:
            conn = sqlite3.connect(p.resolve().as_uri() + "?mode=ro", uri=True)
            if conn.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                raise RuntimeError("Bad database")
            conn.close()
            dbs += 1
        elif "media" in p.parts:
            media += 1
        files[str(p.relative_to(tree))] = digest
    if not dbs:
        raise ValueError("No SQLite data found")
    return files, dbs, media


def restore(dst):
    if any(dst.iterdir()):
        raise RuntimeError("Refuse overwrite")
    with tarfile.open(name, "r:gz") as f:
        if not all(x.isfile() or x.isdir() for x in f):
            raise RuntimeError("Unexpected member")
        f.extractall(dst, filter="data")


if sys.argv[1] == "backup":
    with tarfile.open(name, "x:gz") as a:
        for part in root.iterdir():
            a.add(part, arcname=part.name)
    with tempfile.TemporaryDirectory() as t:
        temp = Path(t)
        restore(temp)
        files, dbs, media = scan(temp)
        original = {}
        for p in root.rglob("*"):
            if p.is_file():
                with p.open("rb") as stream:
                    original[str(p.relative_to(root))] = hashlib.file_digest(
                        stream, "sha256"
                    ).hexdigest()
        if original != files:
            raise RuntimeError("File digest mismatch")
        with name.open("rb") as src:
            Path("/snap/digest").write_text(
                hashlib.file_digest(src, "sha256").hexdigest()
            )
        print(
            "Verified full-volume backup:",
            len(files),
            "files /",
            dbs,
            "SQLite /",
            media,
            "media",
        )
elif sys.argv[1] == "restore":
    with name.open("rb") as src:
        if (
            hashlib.file_digest(src, "sha256").hexdigest()
            != Path("/snap/digest").read_text()
        ):
            raise RuntimeError("Corrupt backup")
    restore(root)
    files, dbs, media = scan(root)
    print("Restored into fresh volume:", dbs, "SQLite /", media, "media")
else:
    raise ValueError("Unknown action")
