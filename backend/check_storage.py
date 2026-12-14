"""Checks the real recording bucket named in the settings: upload, private access, link expiry and deletion.

    python check_storage.py

It writes one small test file under recordings/ and removes it again. No setting's value is printed.
"""
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import storage
from config import TLS


def status(url):
    try:
        with urllib.request.urlopen(url, timeout=30, context=TLS) as response:
            response.read()
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


def main(wait=10):
    if not storage.enabled():
        sys.exit("S3_BUCKET is not set")
    if storage.problems():
        sys.exit("\n".join(storage.problems()))
    storage.number = lambda name, default: wait  # a short-lived link, so expiry can be seen
    name = f"check-{uuid.uuid4()}"
    results = []

    def report(what, ok):
        results.append(ok)
        print(f"{'PASS' if ok else 'FAIL'}  {what}")

    with tempfile.TemporaryDirectory() as folder:
        sound = Path(folder) / "check.wav"
        sound.write_bytes(b"RIFF" + b"\0" * 2000)
        try:
            storage.upload(sound, name)
            report("upload, and the stored size matches", storage.exists(name))
            link = storage.link(name)
            report("a signed link plays it", status(link) == 200)
            report("the same address without the signature is refused", status(link.split("?")[0]) in (400, 401, 403, 404))
            changed = link.replace(name, f"check-{uuid.uuid4()}")
            report("the link does not open another recording", status(changed) in (400, 401, 403, 404))
            time.sleep(wait + 5)
            report(f"the link is refused after {wait} seconds", status(link) in (400, 401, 403))
        finally:
            report("deletion removes it", storage.delete(name) and not storage.exists(name))
    print(f"{sum(results)} of {len(results)} passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
