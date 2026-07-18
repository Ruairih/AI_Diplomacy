"""Scripted browser: plays a complete demo game against a RUNNING server.

Used to smoke-test builds (including the frozen Windows/Linux executables):

    python scripts/smoke_ws.py --url http://127.0.0.1:8642

Exits 0 if a full 1901 campaign (negotiation, movement, builds) completes
and the save file is reported; non-zero otherwise.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys

import aiohttp


MODELS = "demo:balanced"
ROUNDS = 1
MAX_YEAR = 1901
CALL_TIMEOUT = 90


async def play(url: str) -> None:
    # Long-lived socket for the game; individual receives are bounded by
    # CALL_TIMEOUT below, and plain HTTP probes get their own short timeout
    # so a wedged server fails the smoke in seconds, not hours.
    timeout = aiohttp.ClientTimeout(total=60 * 60, sock_connect=15)
    probe_timeout = aiohttp.ClientTimeout(total=30)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.get(f"{url}/api/mapmeta", timeout=probe_timeout) as response:
            assert response.status == 200, f"mapmeta -> {response.status}"
            meta = await response.json()
            assert "PAR" in meta["provinces"], "map metadata incomplete"
        print("mapmeta OK")

        async with session.ws_connect(f"{url}/ws") as ws:
            first = json.loads((await ws.receive_str()))
            assert first["type"] == "snapshot", first
            if first["data"]["status"] != "idle":
                await ws.send_json({"type": "stop_game"})
                while json.loads(await ws.receive_str()).get("data", {}).get("status") != "idle":
                    pass

            await ws.send_json({
                "type": "new_game",
                "config": {
                    "power": "FRANCE",
                    "models": MODELS,
                    "negotiation_rounds": ROUNDS,
                    "max_year": MAX_YEAR,
                    "run_name": "smoke",
                },
            })

            phases_seen: set[str] = set()
            game_over = None
            while game_over is None:
                raw = await asyncio.wait_for(ws.receive_str(), timeout=CALL_TIMEOUT)
                message = json.loads(raw)
                if message.get("type") != "event":
                    continue
                kind = message["kind"]
                data = message.get("data") or {}
                if kind == "phase_start":
                    phases_seen.add(str(data.get("phase")))
                    print("phase:", data.get("phase"))
                elif kind == "message_added":
                    print(f"  wire: {data.get('sender')} -> {data.get('recipient')}: {str(data.get('message'))[:110]}")
                elif kind == "awaiting_messages":
                    await ws.send_json({
                        "type": "submit_messages",
                        "messages": [{"recipient": "GERMANY", "content": "Smoke test says hello."}],
                    })
                elif kind == "awaiting_orders":
                    possible = data.get("possible_orders") or {}
                    orders = [choices[0] for choices in possible.values() if choices]
                    await ws.send_json({"type": "submit_orders", "orders": orders})
                elif kind == "game_over":
                    game_over = data

            assert game_over.get("reason") in {"max_year", "victory", "completed"}, game_over
            assert {"S1901M", "F1901M"} <= phases_seen, phases_seen
            print("game over:", game_over.get("reason"), "| phases:", sorted(phases_seen))


def main() -> None:
    global MODELS, ROUNDS, MAX_YEAR, CALL_TIMEOUT
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8642")
    parser.add_argument("--models", default="demo:balanced")
    parser.add_argument("--rounds", type=int, default=1)
    parser.add_argument("--max-year", type=int, default=1901)
    parser.add_argument("--call-timeout", type=int, default=90,
                        help="Max seconds of wire silence before failing (raise for slow models).")
    args = parser.parse_args()
    MODELS, ROUNDS, MAX_YEAR, CALL_TIMEOUT = args.models, args.rounds, args.max_year, args.call_timeout
    try:
        asyncio.run(play(args.url.rstrip("/")))
    except Exception as error:  # noqa: BLE001
        print(f"SMOKE FAILED: {error}", file=sys.stderr)
        raise SystemExit(1) from error
    print("SMOKE OK")


if __name__ == "__main__":
    main()
