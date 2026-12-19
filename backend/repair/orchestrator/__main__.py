"""CLI: python -m repair.orchestrator [--campaign C] [--model PROFILE] [--seeds 0 1 2] BUG-ID ..."""

import argparse
import json
import sys

from repair.llm import load_dotenv, load_model

from .run import DEFAULT_CAMPAIGN, SpendCapReached, run_bug, run_pilot


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="python -m repair.orchestrator")
    parser.add_argument("bugs", nargs="+", help="benchmark bug ids, e.g. BUG-TODO-001")
    parser.add_argument("--model", help="profile in config/models.yaml (default: LLM_MODEL)")
    parser.add_argument(
        "--campaign",
        default=DEFAULT_CAMPAIGN,
        help="spend campaign with a cap in config/budget.yaml (default: pilot)",
    )
    parser.add_argument("--seeds", type=int, nargs="+", default=[0], help="repetition indices")
    args = parser.parse_args(argv)
    load_dotenv()
    profile = load_model(args.model)
    if len(args.bugs) == 1 and len(args.seeds) == 1:
        try:
            result = run_bug(args.bugs[0], profile, args.seeds[0], campaign=args.campaign)
        except SpendCapReached as e:
            print(f"refused: {e}", file=sys.stderr)
            return 2
        print(json.dumps({k: v for k, v in result.items() if k != "attempt_log"}, indent=2))
        return 0
    summary = run_pilot(args.bugs, args.seeds, profile, campaign=args.campaign)
    print(f"summary: {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
