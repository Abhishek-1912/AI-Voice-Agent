"""The only place the model's instructions are built."""
import rules
from agent.spec import AgentSpec, Business, Context

WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
TONES = {"warm": "Speak in a warm, friendly way.", "professional": "Speak in a calm, professional way.", "brief": "Be especially brief."}
FORMALITY = {"formal": "Use respectful, formal words.", "casual": "Use relaxed, everyday words."}


def clock(minute):
    hour = minute // 60
    return f"{hour % 12 or 12}:{minute % 60:02d} {'AM' if hour < 12 else 'PM'}"


def facts(business):
    closed = ", ".join(day for i, day in enumerate(WEEK) if business.closedDays & (1 << i))
    lines = [
        f"Business name: {business.name}",
        f"Working hours: {clock(business.opens)} to {clock(business.closes)}",
        f"Weekly holiday: {closed or 'none, open all days'}",
        business.address and f"Address: {business.address}",
        business.fees and f"Fees and prices: {business.fees}",
        business.info and f"Other: {business.info}",
    ]
    return "\n".join(line for line in lines if line)


def detail(field):
    extra = [field.ask and f"ask: {field.ask}", field.required and "required"]
    note = "; ".join(e for e in extra if e)
    return f"{field.label} ({note})" if note else field.label


def bullets(title, items):
    return title + "".join(f"\n- {item}" for item in items)


def compose(spec: AgentSpec, business: Business, context: Context, now):
    personality = spec.personality
    job = [
        spec.role and f"Your role: {spec.role}.",
        spec.instructions,
        " ".join(p for p in (TONES.get(personality.tone), FORMALITY.get(personality.formality), personality.notes) if p),
        spec.rules.always and bullets("Always:", spec.rules.always),
        spec.rules.never and bullets("Never:", spec.rules.never),
        spec.fields and f"Details to collect: {', '.join(detail(f) for f in spec.fields)}",
        context.leadName
        and f"You are calling {context.leadName} back about their enquiry"
        + (f" on: {context.leadInterest}" if context.leadInterest else "")
        + ".",
    ]
    text = "\n".join(part for part in job if part)
    text += f"\n\nBusiness information. Answer the caller's questions from this and never guess beyond it:\n{facts(business)}"
    if spec.knowledge:
        text += "\n\n" + bullets(
            "More you know. Use it to answer and never guess beyond it:", [f"{k.title}: {k.content}" for k in spec.knowledge]
        )
    return rules.system_prompt(text, spec.language_code, now)
