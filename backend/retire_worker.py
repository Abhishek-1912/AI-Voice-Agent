"""For a voice service that is gone for good, so that deletions stop waiting for it:  python retire_worker.py ID

Its recordings that never reached storage are on its disk. If that disk still exists, they stay there until it is wiped.
"""
import sys

import cluster

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python retire_worker.py WORKER_ID")
    shared = cluster.connect("127.0.0.1", 0, 0)
    try:
        calls = shared.retire(sys.argv[1])
    except ValueError as error:
        raise SystemExit(str(error)) from error
    print(f"retired {sys.argv[1]}: {calls} calls no longer wait for it")
