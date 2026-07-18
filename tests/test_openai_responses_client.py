import asyncio

import aiohttp
import pytest

from ai_diplomacy import clients
from ai_diplomacy.utils import run_llm_and_log


def test_responses_model_effort_suffix_is_routed_and_removed(monkeypatch):
    class StubResponsesClient:
        def __init__(self, model_name, prompts_dir, api_key=None, reasoning_effort=None):
            self.model_name = model_name
            self.reasoning_effort = reasoning_effort

    monkeypatch.setattr(clients, "OpenAIResponsesClient", StubResponsesClient)

    client = clients.load_model_client("openai-responses:gpt-5.6-luna:low")

    assert client.model_name == "gpt-5.6-luna"
    assert client.reasoning_effort == "low"


def test_responses_output_parser_skips_reasoning_items():
    client = object.__new__(clients.OpenAIResponsesClient)
    client.model_name = "gpt-5.6-luna"

    text = client._extract_output_text(
        {
            "output": [
                {"type": "reasoning", "summary": []},
                {
                    "type": "message",
                    "content": [
                        {"type": "output_text", "text": "{\"orders\": [\"A PAR H\"]}"}
                    ],
                },
            ]
        }
    )

    assert text == '{"orders": ["A PAR H"]}'


def test_gpt_56_responses_request_uses_compact_output_controls():
    captured = {}

    class StubResponse:
        status = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def json(self):
            return {"output": [{"type": "message", "content": [{"type": "output_text", "text": "ok"}]}]}

    class StubSession:
        closed = False

        def post(self, _url, *, json, headers):
            captured["payload"] = json
            captured["headers"] = headers
            return StubResponse()

    client = object.__new__(clients.OpenAIResponsesClient)
    client.model_name = "gpt-5.6-luna"
    client.system_prompt = "System instructions"
    client.max_tokens = 900
    client.reasoning_effort = "low"
    client.api_key = "test-key"
    client.base_url = "https://api.openai.com/v1/responses"
    client._session = StubSession()

    assert asyncio.run(client.generate_response("Make legal orders", inject_random_seed=False)) == "ok"
    assert captured["payload"]["text"] == {"verbosity": "low"}
    assert captured["payload"]["reasoning"] == {"effort": "low"}
    assert "separate reasoning" in captured["payload"]["input"]


def test_non_retryable_http_error_is_not_retried():
    class PermanentClientError(aiohttp.ClientError):
        status = 400

    class StubClient:
        model_name = "test-model"
        calls = 0

        async def generate_response(self, _prompt, temperature):
            self.calls += 1
            raise PermanentClientError("bad request")

    client = StubClient()
    with pytest.raises(PermanentClientError):
        asyncio.run(
            run_llm_and_log(
                client=client,
                prompt="test",
                power_name="FRANCE",
                phase="S1901M",
                response_type="order",
                attempts=3,
                jitter=0,
            )
        )

    assert client.calls == 1
