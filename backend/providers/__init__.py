"""Chooses the speech and language providers from STT_PROVIDER, LLM_PROVIDER, TTS_PROVIDER and TELEPHONY_PROVIDER.

To add one: write an adapter that subclasses the interface in base.py and add a line to REGISTRY.
"""
from importlib import import_module

from config import read_env

REGISTRY = {
    "stt": {"sarvam": "providers.sarvam:SarvamSTT"},
    "llm": {"sarvam": "providers.sarvam:SarvamLLM"},
    "tts": {"sarvam": "providers.sarvam:SarvamTTS"},
    "telephony": {},  # no phone provider is built yet
}
DEFAULTS = {"stt": "sarvam", "llm": "sarvam", "tts": "sarvam", "telephony": ""}


def load(kind):
    setting = f"{kind.upper()}_PROVIDER"
    name = read_env(setting) or DEFAULTS[kind]
    if not name:
        return None
    if name not in REGISTRY[kind]:
        choices = ", ".join(REGISTRY[kind]) or "none yet"
        raise ValueError(f'{setting} is "{name}". Available: {choices}')
    module, _, cls = REGISTRY[kind][name].partition(":")
    return getattr(import_module(module), cls)()


def problems(languages):
    """What is wrong with the chosen providers, for a clear message at start-up."""
    found = []
    for kind in REGISTRY:
        try:
            provider = load(kind)
        except ValueError as error:
            found.append(str(error))
            continue
        if provider is None:
            continue
        found.extend(provider.problems())
        missing = [code for code in languages if code not in getattr(provider, "languages", languages)]
        if missing:
            found.append(f"{kind} provider {provider.name} does not speak {', '.join(missing)}")
    return found


def status():
    """For the platform owner: which provider and model does each job, and whether it is set up. No keys."""
    listed = []
    for kind in REGISTRY:
        try:
            provider = load(kind)
        except ValueError:
            provider = None
        listed.append({
            "kind": kind,
            "name": provider.name if provider else "",
            "model": getattr(provider, "model", "") if provider else "",
            "configured": bool(provider) and not provider.problems(),
        })
    return listed
