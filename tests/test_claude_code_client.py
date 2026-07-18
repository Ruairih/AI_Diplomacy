"""Registration tests for the Claude Code CLI provider (no network calls)."""

import shutil

import pytest

requires_cli = pytest.mark.skipif(
    shutil.which("claude") is None, reason="claude CLI not installed"
)


@requires_cli
def test_load_model_client_returns_claude_code_client():
    from ai_diplomacy.claude_code_client import ClaudeCodeClient
    from ai_diplomacy.clients import load_model_client

    client = load_model_client("claudecode:sonnet")
    assert isinstance(client, ClaudeCodeClient)
    assert client.cli_model == "sonnet"
    # Full id round-trips so saved games resume with the same provider.
    assert client.model_name == "claudecode:sonnet"


@requires_cli
def test_model_suffix_defaults_to_sonnet():
    from ai_diplomacy.clients import load_model_client

    assert load_model_client("claudecode:").cli_model == "sonnet"
    assert load_model_client("claudecode:opus").cli_model == "opus"
