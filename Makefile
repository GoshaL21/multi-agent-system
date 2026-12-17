.PHONY: install lint format test test-docker validate sandbox-test

install:
	uv sync

lint:
	uv run ruff check .
	uv run ruff format --check .

format:
	uv run ruff check --fix .
	uv run ruff format .

test:
	uv run pytest -m "not docker"

# Slow: sandbox integration tests (Docker must be running).
test-docker:
	uv run pytest -m docker -v

# Slow: builds and runs every benchmark bug in Docker.
validate:
	uv run python benchmark/tools/validate.py

# Run an app's own suites in the sandbox, e.g. make sandbox-test APP=benchmark/apps/todo
sandbox-test:
	uv run python -m repair.sandbox $(APP)
