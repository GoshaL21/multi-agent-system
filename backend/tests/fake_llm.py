"""Scripted stand-in for the LLM API (OpenAI chat.completion format). No network."""

import copy
import json
from itertools import count

from repair.llm import RetryableError


def tool_calls(*calls: tuple[str, dict]) -> dict:
    """Assistant response calling the given tools."""
    return {
        "role": "assistant",
        "content": None,
        "tool_calls": [
            {
                "id": f"call_{next(_ids)}",
                "type": "function",
                "function": {"name": name, "arguments": json.dumps(args)},
            }
            for name, args in calls
        ],
    }


_ids = count(1)


class FakeLLM:
    """Transport that plays one script per attempt; records every request.

    attempts: list (one per attempt) of lists of assistant messages. The last
    script is reused when there are more attempts than scripts.
    errors: number of RetryableErrors to raise before the first answer
    (or "always" to fail every request).
    """

    def __init__(
        self,
        attempts: list[list[dict]],
        errors: int | str = 0,
        prompt_tokens: int = 1000,
        completion_tokens: int = 100,
        cost: float = 0.001,
    ):
        self.attempts = attempts
        self.errors = errors
        self.requests: list[dict] = []
        self.attempt = -1
        self.step = 0
        self.usage = {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "prompt_tokens_details": {"cached_tokens": 0},
            "cost": cost,
        }

    def __call__(self, **request) -> dict:
        self.requests.append(copy.deepcopy(request))  # the caller mutates messages
        if self.errors == "always" or (isinstance(self.errors, int) and self.errors > 0):
            if self.errors != "always":
                self.errors -= 1
            raise RetryableError("HTTP 503: upstream overloaded")
        if len(request["messages"]) == 2:  # system + first user message: new attempt
            self.attempt += 1
            self.step = 0
        script = self.attempts[min(self.attempt, len(self.attempts) - 1)]
        message = script[min(self.step, len(script) - 1)]
        self.step += 1
        return {
            "choices": [{"message": message, "finish_reason": "tool_calls"}],
            "usage": self.usage,
            "provider": "FakeProvider",
        }

    def sent_text(self) -> str:
        """Everything that was sent to the model, as one string."""
        return json.dumps([r["messages"] for r in self.requests])
