"""What every live call must say first. Code adds it; the business's greeting cannot change or remove it."""

# language: (we are an AI, the call is recorded)
NOTICES = {
    "te-IN": ("నమస్కారం, మీరు ఒక AI అసిస్టెంట్‌తో మాట్లాడుతున్నారు.", "ఈ కాల్ రికార్డ్ అవుతుంది."),
    "hi-IN": ("नमस्ते, आप एक AI असिस्टेंट से बात कर रहे हैं।", "यह कॉल रिकॉर्ड की जा रही है।"),
    "en-IN": ("You are speaking with an AI assistant.", "This call is being recorded."),
}


def opening(greeting, language):
    return " ".join(part for part in (*NOTICES[language], greeting.strip()) if part)
