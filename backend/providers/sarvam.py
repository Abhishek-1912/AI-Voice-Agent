"""Sarvam AI: speech to text, the language model and text to speech."""
import json
import urllib.error
import urllib.request

from pipecat.services.sarvam.llm import SarvamLLMService
from pipecat.services.sarvam.stt import SarvamSTTService
from pipecat.services.sarvam.tts import SarvamTTSService, SarvamTTSSpeakerV3
from pipecat.transcriptions.language import Language

from config import TLS, read_env
from providers.base import LLMProvider, STTProvider, TTSProvider

API = "https://api.sarvam.ai"
LANGUAGES = {"te-IN": Language.TE_IN, "hi-IN": Language.HI_IN, "en-IN": Language.EN_IN}


def api_key():
    return read_env("SARVAM_API_KEY")


def request(path, data, content_type):
    """One blocking call to the Sarvam API."""
    call = urllib.request.Request(API + path, data=data, headers={"api-subscription-key": api_key(), "Content-Type": content_type})
    try:
        with urllib.request.urlopen(call, timeout=60, context=TLS) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Sarvam {path} failed ({error.code}): {error.read().decode(errors='replace')[:300]}") from error


class Sarvam:
    name = "sarvam"
    languages = frozenset(LANGUAGES)

    def problems(self):
        return [] if api_key() else ["SARVAM_API_KEY is not set"]


class SarvamSTT(Sarvam, STTProvider):
    @property
    def model(self):
        return read_env("SARVAM_STT_MODEL") or "saaras:v4"

    def service(self, language):
        return SarvamSTTService(api_key=api_key(), settings=SarvamSTTService.Settings(model=self.model, language=LANGUAGES[language]))


class SarvamTTS(Sarvam, TTSProvider):
    @property
    def model(self):
        return read_env("SARVAM_TTS_MODEL") or "bulbul:v3"

    @property
    def default_voice(self):
        return read_env("SARVAM_TTS_VOICE") or "priya"

    @property
    def voices(self):
        # The names listed are those of bulbul:v3. Another model has its own, so none are offered for it.
        return {v.value: v.value.capitalize() for v in SarvamTTSSpeakerV3} if self.model == "bulbul:v3" else {}

    def service(self, language, voice=None, pace=None):
        settings = SarvamTTSService.Settings(model=self.model, voice=self.pick(voice), language=LANGUAGES[language], pace=pace or 1.0)
        return SarvamTTSService(api_key=api_key(), settings=settings)


class SarvamLLM(Sarvam, LLMProvider):
    @property
    def model(self):
        return read_env("SARVAM_LLM_MODEL") or "sarvam-105b-conversations"

    def service(self, system_prompt):
        settings = SarvamLLMService.Settings(model=self.model, system_instruction=system_prompt, temperature=0.1, max_tokens=200)
        return SarvamLLMService(api_key=api_key(), settings=settings)

    def complete(self, system, messages, max_tokens, temperature):
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}] + messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        result = request("/v1/chat/completions", json.dumps(payload).encode(), "application/json")
        return (result["choices"][0]["message"]["content"] or "").strip()
