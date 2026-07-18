"""End-to-end test of the web service: a scripted 'browser' plays a full
demo game as FRANCE over the real WebSocket protocol."""

import asyncio
import glob
import os

from aiohttp.test_utils import TestClient, TestServer

from ai_diplomacy.webui import create_app


async def _play_full_game(results_root: str) -> dict:
    app = create_app(results_root, dist_dir=None)
    server = TestServer(app)
    client = TestClient(server)
    await client.start_server()
    seen = {"awaiting_messages": 0, "awaiting_orders": 0, "phase_processed": 0, "message_added": 0}
    try:
        resp = await client.get("/api/mapmeta")
        assert resp.status == 200
        mapmeta = await resp.json()
        assert "PAR" in mapmeta["provinces"]
        assert mapmeta["provinces"]["PAR"]["is_supply_center"]
        assert mapmeta["provinces"]["PAR"]["coords"].get("unit")

        resp = await client.get("/api/map.svg")
        assert resp.status == 200
        assert "svg" in (await resp.text())[:200]

        ws = await client.ws_connect("/ws")
        first = await ws.receive_json()
        assert first["type"] == "snapshot"
        assert first["data"]["status"] == "idle"

        await ws.send_json({
            "type": "new_game",
            "config": {
                "power": "FRANCE",
                "models": "demo:balanced",
                "negotiation_rounds": 1,
                "max_year": 1901,
                "run_name": "pytest",
            },
        })

        game_over = None
        while game_over is None:
            msg = await asyncio.wait_for(ws.receive_json(), timeout=60)
            if msg["type"] != "event":
                continue
            kind, data = msg["kind"], msg["data"]
            if kind in seen:
                seen[kind] += 1
            if kind == "awaiting_messages":
                await ws.send_json({
                    "type": "submit_messages",
                    "messages": [{"recipient": "GERMANY", "content": "Greetings from the test suite."}],
                })
            elif kind == "awaiting_orders":
                possible = data["possible_orders"]
                orders = [choices[0] for choices in possible.values() if choices]
                await ws.send_json({"type": "submit_orders", "orders": orders})
            elif kind == "game_over":
                game_over = data

        assert game_over["reason"] in ("max_year", "victory", "completed")
        assert seen["awaiting_orders"] >= 2, "human should order in S1901M and F1901M"
        assert seen["awaiting_messages"] >= 2
        assert seen["phase_processed"] >= 2
        assert seen["message_added"] >= 2, "own message should be echoed back"

        final = await ws.receive_json()
        assert final["type"] in ("snapshot", "event")

        await ws.close()
    finally:
        await client.close()

    saves = glob.glob(os.path.join(results_root, "web_*_pytest", "lmvsgame.json"))
    assert saves, "game save should exist"
    return seen


def test_webui_full_demo_game(tmp_path):
    asyncio.run(_play_full_game(str(tmp_path)))


def test_webui_rejects_illegal_orders(tmp_path):
    async def run() -> None:
        app = create_app(str(tmp_path), dist_dir=None)
        server = TestServer(app)
        client = TestClient(server)
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            await ws.receive_json()  # idle snapshot
            await ws.send_json({
                "type": "new_game",
                "config": {"power": "FRANCE", "models": "demo:balanced",
                           "negotiation_rounds": 0, "max_year": 1901},
            })
            while True:
                msg = await asyncio.wait_for(ws.receive_json(), timeout=60)
                if msg["type"] == "event" and msg["kind"] == "awaiting_orders":
                    break
            await ws.send_json({"type": "submit_orders", "orders": ["A PAR - LON"]})
            while True:
                msg = await asyncio.wait_for(ws.receive_json(), timeout=60)
                if msg["type"] == "error":
                    assert "not a legal order" in msg["message"]
                    break
            await ws.send_json({"type": "stop_game"})
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())
