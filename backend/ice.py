"""STUN and TURN servers: how a caller's browser and this service reach each other across networks.

TURN_SECRET is the one coturn is given (use-auth-secret). Passwords made from it work for a short time only,
so the secret itself never leaves the server. A fixed TURN_USERNAME and TURN_PASSWORD also work.
"""
import base64
import hashlib
import hmac
import time

from config import number, read_env


def addresses(name):
    return [url.strip() for url in read_env(name).split(",") if url.strip()]


def credentials(label):
    secret = read_env("TURN_SECRET")
    if not secret:
        return read_env("TURN_USERNAME"), read_env("TURN_PASSWORD")
    username = f"{int(time.time() + number('TURN_TTL_SECONDS', 3600))}:{label}"
    return username, base64.b64encode(hmac.new(secret.encode(), username.encode(), hashlib.sha1).digest()).decode()


def servers(label):
    """In the form the browser's RTCPeerConnection takes."""
    found = [{"urls": url} for url in addresses("ICE_STUN_URLS")]
    turn = addresses("TURN_URLS")
    if turn:
        username, password = credentials(label)
        found.extend({"urls": url, "username": username, "credential": password} for url in turn)
    return found


def policy():
    """'relay' makes every browser use TURN, to check that TURN works."""
    return "relay" if read_env("ICE_RELAY_ONLY") == "1" else "all"


def problems():
    found = []
    try:
        if number("TURN_TTL_SECONDS", 3600) <= 0:
            raise ValueError
    except ValueError:
        found.append("TURN_TTL_SECONDS must be a number of seconds above zero")
    for name, schemes in (("ICE_STUN_URLS", ("stun:", "stuns:")), ("TURN_URLS", ("turn:", "turns:"))):
        if any(not url.startswith(schemes) for url in addresses(name)):
            found.append(f"{name} must start with {' or '.join(schemes)}")
    if addresses("TURN_URLS") and not (read_env("TURN_SECRET") or (read_env("TURN_USERNAME") and read_env("TURN_PASSWORD"))):
        found.append("TURN_URLS needs TURN_SECRET, or TURN_USERNAME and TURN_PASSWORD")
    return found
