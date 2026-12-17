.PHONY: install lint format test validate

install:
	uv sync

lint:
	uv run ruff check .
	uv run ruff format --check .

format:
	uv run ruff check --fix .
	uv run ruff format .

test:
	uv run pytest

# Slow: builds and runs every benchmark bug in Docker.
validate:
	uv run python benchmark/tools/validate.py
