"""Tests for the offline demo model client."""

import asyncio

from diplomacy import Game

from ai_diplomacy.clients import load_model_client
from ai_diplomacy.demo_client import DemoModelClient
from ai_diplomacy.utils import gather_possible_orders


def test_load_model_client_returns_demo_client():
    client = load_model_client("demo:balanced")
    assert isinstance(client, DemoModelClient)
    assert client.style == "balanced"
    # Model id must round-trip so saved games resume with a demo client.
    assert client.model_name == "demo:balanced"


def test_demo_style_parsing_defaults_to_balanced():
    assert load_model_client("demo:aggressive").style == "aggressive"
    assert load_model_client("demo:nonsense").style == "balanced"


def test_demo_orders_are_engine_legal():
    game = Game()
    client = load_model_client("demo:balanced")
    for power_name in game.powers:
        possible = gather_possible_orders(game, power_name)
        orders = asyncio.run(
            client.get_orders(
                game,
                game.get_state(),
                power_name,
                possible,
                None,
                {},
                log_file_path="",
                phase=game.get_current_phase(),
            )
        )
        assert len(orders) == len([loc for loc, choices in possible.items() if choices])
        legal = {order for choices in possible.values() for order in choices}
        assert set(orders) <= legal


def test_demo_conversation_reply_shape():
    game = Game()
    client = load_model_client("demo:balanced")
    powers = list(game.powers)
    for _ in range(20):
        messages = asyncio.run(
            client.get_conversation_reply(
                game,
                game.get_state(),
                "FRANCE",
                {},
                None,
                game.get_current_phase(),
                log_file_path="",
                active_powers=powers,
            )
        )
        for message in messages:
            assert message["message_type"] in {"private", "global"}
            assert message["content"]
            if message["message_type"] == "private":
                assert message["recipient"] in powers
                assert message["recipient"] != "FRANCE"


def test_demo_generate_response_returns_parseable_json():
    import json

    client = load_model_client("demo:balanced")
    raw = asyncio.run(client.generate_response("Please respond in JSON."))
    parsed = json.loads(raw)
    assert "goals" in parsed and isinstance(parsed["goals"], list)
