"""Settings come from the environment, then backend/.env. NAME_FILE points at a mounted secret instead."""
import os
import ssl
from pathlib import Path

HERE = Path(__file__).parent


def read_env(wanted):
    if os.environ.get(wanted):
        return os.environ[wanted]
    secret_file = os.environ.get(f"{wanted}_FILE")
    if secret_file:
        return Path(secret_file).read_text(encoding="utf-8").strip()
    env = HERE / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == wanted:
                return value.strip().strip("\"'")
    return ""


def number(wanted, default):
    value = read_env(wanted)
    return float(value) if value else default


def tls_context():
    context = ssl.create_default_context()
    # python.org builds on macOS may have no certificates of their own.
    if not context.cert_store_stats()["x509_ca"] and Path("/etc/ssl/cert.pem").exists():
        context.load_verify_locations("/etc/ssl/cert.pem")
    return context


TLS = tls_context()


def service_secret():
    """Shared with the website, so only it and we can call each other."""
    return read_env("VOICE_SERVICE_SECRET")


def problems():
    """What is wrong with the settings, so the service can refuse to start. Never includes a value."""
    found = []
    if not service_secret():
        found.append("VOICE_SERVICE_SECRET is not set")
    for name in ("VOICE_PORT", "CONNECT_SECONDS", "RETRY_SECONDS", "MAX_CALL_SECONDS", "TOTAL_MAX_CONCURRENT"):
        try:
            if number(name, 1) <= 0:
                found.append(f"{name} must be above zero")
        except ValueError:
            found.append(f"{name} must be a number")
    address = read_env("APP_URL")
    if address and not address.startswith(("http://", "https://")):
        found.append("APP_URL must start with http:// or https://")
    return found
