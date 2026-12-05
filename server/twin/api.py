"""twin module. Owner: Anish."""
from server.common import todo


def run(raw_text: str) -> dict:
    """Same model, raw email, fake refund() tool, no guardrails. The tool never does anything real."""
    todo("Anish", "Gemini call with fake refund tool; record tool calls")
