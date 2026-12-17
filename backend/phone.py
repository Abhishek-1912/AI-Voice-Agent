"""Phone calls through Plivo: who may stream audio here, and how that audio is read and written.

Plivo sends and plays 8 kHz mu-law in JSON messages over a WebSocket. Pipecat's serializer converts it to and from
the pipeline's own rate. Only incoming calls: nothing here can dial or end a call through Plivo's API.
https://www.plivo.com/docs/voice-agents/audio-streaming/concepts/audio-streaming-reference
"""
import asyncio
import base64
import hashlib
import hmac
import json
import secrets

from pipecat.serializers.plivo import PlivoFrameSerializer
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport

import config


def _token():
    return config.read_env("PLIVO_AUTH_TOKEN")


def _base():
    """The public address Plivo reaches the stream at, such as wss://voice.example.com/plivo/stream."""
    return (config.read_env("PLIVO_STREAM_URL") or "").rstrip("/")


def enabled():
    return bool(_token() and _base())


def problems():
    base = _base()
    if base and not base.startswith(("wss://", "ws://127.0.0.1", "ws://localhost")):
        return ["PLIVO_STREAM_URL must start with wss://"]
    return []


def address():
    """A new one-time address: (its secret part, the whole URL)."""
    token = secrets.token_urlsafe(32)
    return token, f"{_base()}/{token}"


def signed(token, nonce, signatures):
    """Whether Plivo opened this stream. It signs the address it was given, "." and a one-time number."""
    if not (enabled() and nonce and signatures):
        return False
    text = f"{_base()}/{token}.{nonce}".encode()
    expected = base64.b64encode(hmac.new(_token().encode(), text, hashlib.sha256).digest())
    return any(hmac.compare_digest(expected, given.strip().encode()) for given in signatures.split(","))


async def stream_id(socket, seconds):
    """Plivo's first message names the stream. Audio is sent back under that name."""
    message = json.loads(await asyncio.wait_for(socket.receive_text(), seconds))
    if message.get("event") != "start":
        raise ValueError("no start message")
    return str(message["start"]["streamId"])


def transport(socket, stream):
    return FastAPIWebsocketTransport(
        websocket=socket,
        params=FastAPIWebsocketParams(
            audio_in_enabled=True,
            audio_out_enabled=True,
            add_wav_header=False,
            allowed_origins=[],  # Plivo is not a browser; the signature above is what lets it in
            # Closing the stream ends the call (keepCallAlive), so no Plivo key is needed to hang up.
            serializer=PlivoFrameSerializer(stream, params=PlivoFrameSerializer.InputParams(auto_hang_up=False)),
        ),
    )
