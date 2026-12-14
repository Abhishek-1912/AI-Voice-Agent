"""The four things a voice call needs from outside, independent of who supplies them.

An adapter for a hosted service, a self-hosted open-source model or our own model implements the same
methods, so the pipeline and the business rules do not change. Languages are codes such as "te-IN".
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass

from logs import event


class Provider(ABC):
    name: str

    def problems(self):
        """Missing or wrong settings, as messages that contain no secret values."""
        return []


class STTProvider(Provider):
    languages: frozenset

    @abstractmethod
    def service(self, language):
        """A streaming pipeline processor: audio in, transcription frames out."""


class TTSProvider(Provider):
    languages: frozenset
    voices: dict = {}  # id to the name people see
    default_voice = ""

    def pick(self, voice):
        """The voice asked for, or the usual one when this provider does not have it."""
        if voice and voice not in self.voices:
            event("voice.fallback", "WARNING", provider=self.name)
        return voice if voice in self.voices else self.default_voice

    @abstractmethod
    def service(self, language, voice=None, pace=None):
        """A streaming pipeline processor: text in, audio frames out. Must stop when interrupted."""


class LLMProvider(Provider):
    @abstractmethod
    def service(self, system_prompt):
        """A streaming pipeline processor that answers the conversation."""

    @abstractmethod
    def complete(self, system, messages, max_tokens, temperature):
        """One blocking answer as text, for reading times and writing summaries."""


@dataclass
class IncomingCall:
    provider_call_id: str
    from_number: str
    to_number: str


class TelephonyProvider(Provider):
    """For real phone calls. No adapter exists yet: it needs a provider account and legal clearance."""

    @abstractmethod
    def place_call(self, to_number, from_number, stream_url):
        """Starts an outbound call that streams its audio to stream_url. Returns the provider's call id."""

    @abstractmethod
    def hang_up(self, provider_call_id):
        """Ends a call."""

    @abstractmethod
    def incoming(self, payload, headers):
        """Checks the provider's signature on a webhook and returns an IncomingCall."""

    @abstractmethod
    def transport(self, websocket):
        """The pipeline's audio input and output for one phone call."""
