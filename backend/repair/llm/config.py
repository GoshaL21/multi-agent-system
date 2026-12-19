"""Budget and model profiles (config/budget.yaml, config/models.yaml)."""

import os
from pathlib import Path

import yaml
from pydantic import BaseModel

from repair.sandbox.workspace import REPO_ROOT

CONFIG_DIR = REPO_ROOT / "config"


class Budget(BaseModel):
    max_attempts: int
    max_tokens: int
    max_wall_time_s: float
    max_changed_files: int
    max_tool_calls_per_attempt: int
    campaign_caps_usd: dict[str, float]


class ModelProfile(BaseModel):
    name: str
    slug: str
    provider: dict
    params: dict


def load_budget(path: Path = CONFIG_DIR / "budget.yaml") -> Budget:
    return Budget(**yaml.safe_load(path.read_text()))


def load_model(name: str | None = None, path: Path = CONFIG_DIR / "models.yaml") -> ModelProfile:
    """Profile by name (default: LLM_MODEL from the environment)."""
    profiles = yaml.safe_load(path.read_text())
    name = name or os.environ.get("LLM_MODEL") or ""
    if name not in profiles:
        raise ValueError(f"unknown model profile {name!r} (known: {', '.join(profiles)})")
    return ModelProfile(name=name, **profiles[name])


def load_dotenv(path: Path = REPO_ROOT / ".env") -> None:
    """Minimal .env loader (KEY=VALUE lines); existing environment variables win."""
    if not path.is_file():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip("\"'"))
