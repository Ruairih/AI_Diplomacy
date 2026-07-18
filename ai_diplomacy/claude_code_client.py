"""Opponents powered by the local Claude Code CLI (``claude -p``).

Registered under the ``claudecode:`` prefix — e.g. ``claudecode:sonnet``,
``claudecode:opus``, ``claudecode:haiku``.  The suffix is passed straight to
``claude --model``, so any alias or full model id your installation accepts
works.  Authentication comes from the user's existing Claude Code login
(subscription); no API key is read or stored by this client.

Every high-level call (orders, negotiation, diaries) goes through the base
class and funnels into :meth:`generate_response`, which runs one headless
``claude -p`` process per call.  Calls are made concurrently by the game loop;
each subprocess is independent.
"""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
from typing import Optional

from .clients import BaseModelClient

logger = logging.getLogger(__name__)

# Generous ceiling: opus with a long prompt can think for a while.  The retry
# wrapper upstream treats TimeoutError as retryable.
DEFAULT_TIMEOUT_SECONDS = 300


class ClaudeCodeCLIError(RuntimeError):
    pass


def _clean_environment() -> dict:
    """Drop nested-session variables so `claude` starts a fresh context."""
    return {
        key: value
        for key, value in os.environ.items()
        if not key.startswith("CLAUDE")
    }


class ClaudeCodeClient(BaseModelClient):
    def __init__(self, model_name: str, prompts_dir: Optional[str] = None):
        super().__init__(model_name, prompts_dir=prompts_dir)
        suffix = model_name.split(":", 1)[1].strip() if ":" in model_name else ""
        self.cli_model = suffix or "sonnet"
        self.timeout_seconds = DEFAULT_TIMEOUT_SECONDS
        if shutil.which("claude") is None:
            raise ClaudeCodeCLIError(
                "The `claude` CLI was not found on PATH. Install Claude Code "
                "and sign in, or choose different opponents (e.g. demo:balanced)."
            )

    async def generate_response(self, prompt: str, temperature: float = 0.0, inject_random_seed: bool = True) -> str:
        command = [
            "claude",
            "-p",
            "--model",
            self.cli_model,
            "--output-format",
            "text",
        ]
        if self.system_prompt:
            command += ["--append-system-prompt", self.system_prompt]

        process = await asyncio.create_subprocess_exec(
            *command,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=_clean_environment(),
        )
        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(prompt.encode("utf-8")),
                timeout=self.timeout_seconds,
            )
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()
            raise TimeoutError(
                f"claude -p ({self.cli_model}) exceeded {self.timeout_seconds}s"
            ) from None

        if process.returncode != 0:
            detail = (stderr or stdout or b"").decode("utf-8", "replace").strip()
            raise ClaudeCodeCLIError(
                f"claude -p ({self.cli_model}) exited {process.returncode}: {detail[:400]}"
            )

        text = stdout.decode("utf-8", "replace").strip()
        if not text:
            raise ClaudeCodeCLIError(f"claude -p ({self.cli_model}) returned empty output")
        return text

    async def close(self):
        return None
