"""What the website sends to run a call: the AI caller's settings, the business's facts and this call's context.

The settings are the document of frontend/lib/agents/config.ts. They are never changed during a call.
"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

LANGUAGE_CODES = {"Telugu": "te-IN", "Hindi": "hi-IN", "English": "en-IN"}


class Voice(BaseModel):
    provider: str = Field("", max_length=40)
    voice: str = Field("", max_length=40)
    pace: float = Field(1, ge=0.8, le=1.2)


class Personality(BaseModel):
    tone: Literal["", "warm", "professional", "brief"] = ""
    formality: Literal["", "formal", "casual"] = ""
    notes: str = Field("", max_length=1000)


class Rules(BaseModel):
    always: list[str] = Field(default_factory=list, max_length=20)
    never: list[str] = Field(default_factory=list, max_length=20)


class Knowledge(BaseModel):
    title: str = Field(max_length=160)
    content: str = Field(max_length=4000)


class Detail(BaseModel):
    key: str = Field(max_length=20)
    label: str = Field(max_length=500)
    ask: str = Field("", max_length=500)
    required: bool = False


class Capabilities(BaseModel):
    booking: bool = True
    qualification: bool = False


class Handoff(BaseModel):
    enabled: bool = False
    onRequest: bool = False
    topics: list[str] = Field(default_factory=list, max_length=20)
    message: str = Field("", max_length=400)


class AgentSpec(BaseModel):
    format: Literal[1] = Field(alias="schema")
    name: str = Field(max_length=120)
    role: str = Field("", max_length=120)
    language: Literal["Telugu", "Hindi", "English"]
    voice: Voice = Field(default_factory=Voice)
    greeting: str = Field(max_length=400)
    personality: Personality = Field(default_factory=Personality)
    instructions: str = Field(max_length=4000)
    rules: Rules = Field(default_factory=Rules)
    knowledge: list[Knowledge] = Field(default_factory=list, max_length=100)
    fields: list[Detail] = Field(default_factory=list, max_length=12)
    capabilities: Capabilities = Field(default_factory=Capabilities)
    handoff: Handoff = Field(default_factory=Handoff)
    maxCallSeconds: int = Field(600, ge=60, le=600)

    @property
    def language_code(self):
        return LANGUAGE_CODES[self.language]


class Business(BaseModel):
    name: str = Field(max_length=200)
    address: str = Field("", max_length=2000)
    fees: str = Field("", max_length=4000)
    info: str = Field("", max_length=8000)
    opens: int = Field(540, ge=0, le=1440)
    closes: int = Field(1260, ge=0, le=1440)
    closedDays: int = Field(0, ge=0, le=126)


class Context(BaseModel):
    leadName: str = Field("", max_length=200)
    leadInterest: str = Field("", max_length=1000)
    booked: list[datetime] = Field(default_factory=list, max_length=500)
