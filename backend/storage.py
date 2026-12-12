"""Recordings in S3-compatible object storage. Without S3_BUCKET they stay on this service's disk.

The bucket must be private. Only this service holds its keys; the website asks for a short-lived link after it
has checked that the person may hear the recording.
"""
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from config import number, read_env

PREFIX = "recordings/"


def bucket():
    return read_env("S3_BUCKET")


def enabled():
    return bool(bucket())


def keep_local():
    """Keeps a second copy on disk after uploading, in recordings/uploaded/."""
    return read_env("KEEP_LOCAL_RECORDINGS") == "1"


def problems():
    if not enabled():
        return []
    found = [f"{name} is not set" for name in ("S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY") if not read_env(name)]
    for name in ("S3_ENDPOINT", "S3_PUBLIC_ENDPOINT"):
        value = read_env(name)
        if value and not value.startswith(("http://", "https://")):
            found.append(f"{name} must start with http:// or https://")
    return found


@lru_cache(maxsize=2)
def _client(endpoint):
    return boto3.client(
        "s3",
        endpoint_url=endpoint or None,
        region_name=read_env("S3_REGION") or "ap-south-1",
        aws_access_key_id=read_env("S3_ACCESS_KEY_ID"),
        aws_secret_access_key=read_env("S3_SECRET_ACCESS_KEY"),
        config=Config(
            signature_version="s3v4",  # the only kind some services, such as Cloudflare R2, accept
            s3={"addressing_style": "path"} if endpoint else {},
            connect_timeout=5, read_timeout=60, retries={"max_attempts": 2},
        ),
    )


def client():
    return _client(read_env("S3_ENDPOINT"))


def reachable():
    """Can the bucket be reached with these keys? For monitoring."""
    try:
        client().head_bucket(Bucket=bucket())
        return True
    except (BotoCoreError, ClientError):
        return False


def key(session_id):
    return f"{PREFIX}{session_id}.wav"


def exists(session_id):
    try:
        client().head_object(Bucket=bucket(), Key=key(session_id))
        return True
    except ClientError as error:
        if error.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
            return False
        raise


def upload(path, session_id):
    """Returns only once the stored copy is confirmed to be the whole file."""
    client().upload_file(str(path), bucket(), key(session_id), ExtraArgs={"ContentType": "audio/wav"})
    stored = client().head_object(Bucket=bucket(), Key=key(session_id))["ContentLength"]
    if stored != path.stat().st_size:
        raise OSError("the stored recording is not complete")


def link(session_id):
    """A link to play one recording for a few minutes."""
    # The browser may reach the storage at another address than this service does.
    signer = _client(read_env("S3_PUBLIC_ENDPOINT") or read_env("S3_ENDPOINT"))
    return signer.generate_presigned_url(
        "get_object", Params={"Bucket": bucket(), "Key": key(session_id)}, ExpiresIn=int(number("SIGNED_URL_SECONDS", 300))
    )


def delete(session_id):
    """Removes the stored recording. True if there was one. Deleting what is not there is not an error."""
    had = exists(session_id)
    client().delete_object(Bucket=bucket(), Key=key(session_id))
    return had
