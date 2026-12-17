"""Verification Engine (spec §6): deterministic, real test execution, no LLM.

Agent-facing code may use `baseline` and `verify` only. `evaluate` (hidden
tests, evaluation-mode sandbox) lives in repair.verification.evaluate and is for
benchmark/experiment tooling only (D-015.3).
"""

from .baseline import BaselineError, baseline
from .models import Baseline, CheckResult, TamperFinding, VerificationResult
from .patch import PatchError, apply_patch, file_diff, parse_patch, reverse_patch, sha256
from .tamper import check_tamper, protected_reason
from .verify import verify

__all__ = [
    "Baseline",
    "BaselineError",
    "CheckResult",
    "PatchError",
    "TamperFinding",
    "VerificationResult",
    "apply_patch",
    "baseline",
    "check_tamper",
    "file_diff",
    "parse_patch",
    "protected_reason",
    "reverse_patch",
    "sha256",
    "verify",
]
