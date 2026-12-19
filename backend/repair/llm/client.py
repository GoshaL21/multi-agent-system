"""Provider-agnostic chat client (OpenAI-compatible; first provider: OpenRouter).

Every call, including each retried failure, is one JSONL line (CLAUDE.md rule 8).
API errors (429, 5xx, timeouts, connection errors, empty responses) are retried
with exponential backoff; they return no tokens, so they never consume the repair
budget. Non-retryable errors and exhausted retries raise LLMError (run -> ERROR).
"""

import json
import os
import random
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel

from .config import ModelProfile

OPENROUTER_URL = "https://openrouter.ai/api/v1"
BACKOFF_S = [1, 2, 4, 8, 16]  # one entry per retry
REQUEST_TIMEOUT_S = 180

# transport(**request) -> OpenAI-format chat.completion as a dict
Transport = Callable[..., dict]


class LLMError(Exception):
    """The LLM API failed for good (not a repair failure: the run ends in ERROR)."""


class RetryableError(Exception):
    """Raised by a transport for errors worth retrying."""


class Usage(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    cached_tokens: int = 0
    cost_usd: float = 0.0

    @property
    def total_tokens(self) -> int:  # D-019.5: cached tokens are not discounted
        return self.prompt_tokens + self.completion_tokens


class LLMResponse(BaseModel):
    message: dict  # assistant message: {"role", "content", "tool_calls"?}
    finish_reason: str | None
    usage: Usage


def openrouter_transport() -> Transport:
    """Real transport: OpenAI SDK against OpenRouter, SDK retries off (we retry)."""
    import openai

    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise LLMError("OPENROUTER_API_KEY is not set (see .env.example)")
    client = openai.OpenAI(
        base_url=OPENROUTER_URL, api_key=key, max_retries=0, timeout=REQUEST_TIMEOUT_S
    )

    def transport(**request) -> dict:
        try:
            return client.chat.completions.create(**request).model_dump()
        except (openai.APIConnectionError, openai.APITimeoutError, openai.RateLimitError) as e:
            raise RetryableError(str(e)) from e
        except openai.APIStatusError as e:
            if e.status_code >= 500:
                raise RetryableError(f"HTTP {e.status_code}: {e.message}") from e
            raise LLMError(f"HTTP {e.status_code}: {e.message}") from e

    return transport


class LLMClient:
    def __init__(
        self,
        profile: ModelProfile,
        log_path: Path,
        run_id: str,
        transport: Transport | None = None,
        seed: int | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.profile = profile
        self.log_path = log_path
        self.run_id = run_id
        self.transport = transport or openrouter_transport()
        self.seed = seed  # best-effort only (D-019.4): providers may ignore it
        self.sleep = sleep
        self.calls = 0
        self.usage = Usage()  # totals over successful calls

    def request(self, messages: list[dict], tools: list[dict]) -> dict:
        """The exact request body (also recorded in config.json, minus messages)."""
        request = {
            "model": self.profile.slug,
            "messages": messages,
            **self.profile.params,
            "extra_body": {"provider": self.profile.provider, "usage": {"include": True}},
        }
        if tools:
            request["tools"] = tools
        if self.seed is not None:
            request["seed"] = self.seed
        return request

    def chat(self, messages: list[dict], tools: list[dict], role: str, attempt: int) -> LLMResponse:
        self.calls += 1
        request = self.request(messages, tools)
        for retry in range(len(BACKOFF_S) + 1):
            started = time.monotonic()
            try:
                data = self.transport(**request)
                if not data.get("choices"):
                    raise RetryableError(f"no choices in response: {data.get('error')}")
            except RetryableError as e:
                self._log(role, attempt, retry, "retry", time.monotonic() - started, error=str(e))
                if retry == len(BACKOFF_S):
                    raise LLMError(f"LLM API failed after {retry} retries: {e}") from e
                self.sleep(BACKOFF_S[retry] * (1 + random.random() / 2))
                continue
            except LLMError as e:
                self._log(role, attempt, retry, "error", time.monotonic() - started, error=str(e))
                raise
            usage = parse_usage(data.get("usage") or {})
            choice = data["choices"][0]
            self.usage.prompt_tokens += usage.prompt_tokens
            self.usage.completion_tokens += usage.completion_tokens
            self.usage.cached_tokens += usage.cached_tokens
            self.usage.cost_usd += usage.cost_usd
            self._log(
                role,
                attempt,
                retry,
                "ok",
                time.monotonic() - started,
                usage=usage,
                finish_reason=choice.get("finish_reason"),
                provider=data.get("provider"),
            )
            message = {k: v for k, v in choice["message"].items() if v is not None}
            message["role"] = "assistant"
            finish = choice.get("finish_reason")
            return LLMResponse(message=message, finish_reason=finish, usage=usage)
        raise AssertionError("unreachable")

    def _log(
        self,
        role,
        attempt,
        retry,
        status,
        latency,
        usage=None,
        error=None,
        finish_reason=None,
        provider=None,
    ) -> None:
        usage = usage or Usage()
        entry = {
            "ts": datetime.now(UTC).isoformat(timespec="milliseconds"),
            "run_id": self.run_id,
            "role": role,
            "model": self.profile.slug,
            "provider": provider,
            "attempt": attempt,
            "call": self.calls,
            "retry": retry,
            "status": status,
            "prompt_tokens": usage.prompt_tokens,
            "completion_tokens": usage.completion_tokens,
            "cached_tokens": usage.cached_tokens,
            "total_tokens": usage.total_tokens,
            "cost_usd": usage.cost_usd,
            "latency_s": round(latency, 3),
            "finish_reason": finish_reason,
            "error": error,
        }
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        with self.log_path.open("a") as f:
            f.write(json.dumps(entry) + "\n")


def parse_usage(raw: dict) -> Usage:
    details = raw.get("prompt_tokens_details") or {}
    return Usage(
        prompt_tokens=raw.get("prompt_tokens") or 0,
        completion_tokens=raw.get("completion_tokens") or 0,
        cached_tokens=details.get("cached_tokens") or 0,
        cost_usd=float(raw.get("cost") or 0.0),
    )


def total_spend(runs_dir: Path) -> float:
    """Sum of usage.cost over every llm_calls.jsonl under runs_dir, at any depth.

    On a campaign folder this is the campaign's spend (D-021.Q18); on
    experiments/runs/ it is the all-time total (reported only).
    """
    total = 0.0
    for log in runs_dir.rglob("llm_calls.jsonl"):
        for line in log.read_text().splitlines():
            if line.strip():
                total += json.loads(line).get("cost_usd") or 0.0
    return total
