"""One live game session shared by all connected browser tabs.

The session owns a single ``run_game`` task, receives its progress through
the event-sink hook, holds the pending human-input future the
:class:`WebHumanController` awaits, and broadcasts JSON messages to every
connected WebSocket.  All coordination happens on one asyncio loop; there is
no cross-thread access to the engine.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from typing import Any, Dict, List, Optional

from .controller import WebHumanController
from .serialize import (
    message_visible_to,
    serialize_board,
    serialize_history,
    serialize_phase_result,
    visible_messages,
)

logger = logging.getLogger(__name__)

VALID_POWERS = ("AUSTRIA", "ENGLAND", "FRANCE", "GERMANY", "ITALY", "RUSSIA", "TURKEY")
DEFAULT_MODEL = "demo:balanced"


def _game_entrypoints():
    """Import lazily so the package can be imported without repo-root on path."""
    import lm_game

    return lm_game.parse_arguments, lm_game.run_game


class WebGameSession:
    def __init__(self, results_root: str):
        self.results_root = os.path.abspath(results_root)
        os.makedirs(self.results_root, exist_ok=True)

        self.sockets: set = set()
        self._lifecycle_lock = asyncio.Lock()

        self.game_task: Optional[asyncio.Task] = None
        self.game = None
        self.agents: Dict[str, Any] = {}
        self.game_history = None
        self.run_dir: Optional[str] = None
        self.human_power: Optional[str] = None
        self.status = "idle"
        self.pending: Optional[dict] = None  # {"payload": dict, "future": Future}
        self.ai_status: Dict[str, str] = {}
        self.activity: Optional[str] = None
        self.last_result: Optional[dict] = None
        self.game_over: Optional[dict] = None
        self.error: Optional[str] = None
        self.settings: Dict[str, Any] = {}

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------
    async def new_game(self, config: dict) -> None:
        async with self._lifecycle_lock:
            if self.game_task and not self.game_task.done():
                raise ValueError("A game is already running. Stop it before starting a new one.")

            power = str(config.get("power") or "").upper().strip()
            if power and power not in VALID_POWERS:
                raise ValueError(f"Unknown power '{power}'.")

            models = str(config.get("models") or DEFAULT_MODEL).strip() or DEFAULT_MODEL
            negotiation_rounds = max(0, min(6, int(config.get("negotiation_rounds", 2))))
            max_year = max(1901, min(1935, int(config.get("max_year", 1910))))

            run_name = re.sub(r"[^A-Za-z0-9_-]+", "-", str(config.get("run_name") or "")).strip("-")
            timestamp = time.strftime("%Y%m%d_%H%M%S")
            dir_name = f"web_{timestamp}" + (f"_{run_name}" if run_name else "")
            run_dir = os.path.join(self.results_root, dir_name)

            parse_arguments, run_game = _game_entrypoints()
            args = parse_arguments([])
            args.models = models
            args.human_power = power
            args.num_negotiation_rounds = negotiation_rounds
            args.max_year = max_year
            args.run_dir = run_dir
            args.concurrent_ai_orders = True

            self._reset_game_state()
            self.human_power = power or None
            self.run_dir = run_dir
            self.status = "starting"
            self.settings = {
                "models": models,
                "negotiation_rounds": negotiation_rounds,
                "max_year": max_year,
            }

            controller = WebHumanController(power, self) if power else None
            self.game_task = asyncio.create_task(
                run_game(args, human_controller=controller, event_sink=self),
                name="diplomacy-web-game",
            )
            self.game_task.add_done_callback(self._on_game_task_done)

        await self.broadcast_snapshot()

    async def resume_game(self, config: dict) -> None:
        async with self._lifecycle_lock:
            if self.game_task and not self.game_task.done():
                raise ValueError("A game is already running. Stop it before resuming another.")

            run_dir = str(config.get("run_dir") or "").strip()
            if not run_dir:
                raise ValueError("run_dir is required to resume.")
            run_dir = os.path.abspath(os.path.join(self.results_root, run_dir)) \
                if not os.path.isabs(run_dir) else run_dir
            if os.path.commonpath([run_dir, self.results_root]) != self.results_root:
                raise ValueError("run_dir must live inside the results directory.")
            if not os.path.exists(os.path.join(run_dir, "lmvsgame.json")):
                raise ValueError(f"No saved game found in {run_dir}.")

            saved_config = read_saved_run_config(run_dir) or {}

            power = str(config.get("power") if config.get("power") is not None
                        else saved_config.get("human_power") or "").upper().strip()
            if power and power not in VALID_POWERS:
                raise ValueError(f"Unknown power '{power}'.")

            models = str(config.get("models") or saved_config.get("models") or DEFAULT_MODEL).strip() or DEFAULT_MODEL
            negotiation_rounds = int(config.get("negotiation_rounds",
                                                saved_config.get("num_negotiation_rounds", 2) or 0))
            negotiation_rounds = max(0, min(6, negotiation_rounds))
            max_year = int(config.get("max_year", saved_config.get("max_year") or 1910))
            max_year = max(1901, min(1935, max_year))

            parse_arguments, run_game = _game_entrypoints()
            args = parse_arguments([])
            args.models = models
            args.human_power = power
            args.num_negotiation_rounds = negotiation_rounds
            args.max_year = max_year
            args.run_dir = run_dir
            args.concurrent_ai_orders = True

            self._reset_game_state()
            self.human_power = power or None
            self.run_dir = run_dir
            self.status = "starting"
            self.settings = {
                "models": models,
                "negotiation_rounds": negotiation_rounds,
                "max_year": max_year,
            }

            controller = WebHumanController(power, self) if power else None
            self.game_task = asyncio.create_task(
                run_game(args, human_controller=controller, event_sink=self),
                name="diplomacy-web-game",
            )
            self.game_task.add_done_callback(self._on_game_task_done)

        await self.broadcast_snapshot()

    async def stop_game(self) -> None:
        async with self._lifecycle_lock:
            task = self.game_task
            if task and not task.done():
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):  # noqa: BLE001 - session must survive
                    pass
            self._reset_game_state()
            self.status = "idle"
        await self.broadcast_snapshot()

    def _reset_game_state(self) -> None:
        if self.pending:
            future = self.pending.get("future")
            if future and not future.done():
                future.cancel()
        self.pending = None
        self.game = None
        self.agents = {}
        self.game_history = None
        self.run_dir = None
        self.human_power = None
        self.ai_status = {}
        self.activity = None
        self.last_result = None
        self.game_over = None
        self.error = None
        self.settings = {}

    def _on_game_task_done(self, task: asyncio.Task) -> None:
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            logger.exception("Game task crashed", exc_info=exc)
            self.error = f"{type(exc).__name__}: {exc}"
            self.status = "error"
            asyncio.ensure_future(self.broadcast_snapshot())
        elif self.status not in ("finished", "idle"):
            self.status = "finished"
            asyncio.ensure_future(self.broadcast_snapshot())

    # ------------------------------------------------------------------
    # Human input plumbing (called from WebHumanController)
    # ------------------------------------------------------------------
    async def wait_for_human(self, payload: dict) -> Any:
        loop = asyncio.get_running_loop()
        future: asyncio.Future = loop.create_future()
        self.pending = {"payload": payload, "future": future}
        self.status = f"awaiting_{payload.get('kind', 'input')}"
        await self.broadcast_event(f"awaiting_{payload.get('kind')}", payload)
        await self.broadcast_snapshot()
        try:
            return await future
        finally:
            self.pending = None
            if self.status.startswith("awaiting_"):
                self.status = "running"

    def submit_orders(self, orders: List[str]) -> None:
        pending = self.pending
        if not pending or pending["payload"].get("kind") != "orders":
            raise ValueError("Not currently waiting for orders.")
        future = pending["future"]
        if future.done():
            raise ValueError("Orders already submitted.")

        possible = pending["payload"].get("possible_orders", {})
        order_to_location: Dict[str, str] = {}
        for location, choices in possible.items():
            for choice in choices:
                order_to_location.setdefault(choice, location)

        cleaned: List[str] = []
        used_locations = set()
        for raw_order in orders or []:
            order = str(raw_order).strip()
            if not order:
                continue
            location = order_to_location.get(order)
            if location is None:
                raise ValueError(f"'{order}' is not a legal order this phase.")
            if order.upper() != "WAIVE":
                if location in used_locations:
                    raise ValueError(f"Two orders target {location}; only one is allowed.")
                used_locations.add(location)
            cleaned.append(order)

        future.set_result(cleaned)
        # Clear immediately (the controller's finally will do it too, but only
        # once the game task resumes) so the snapshot broadcast that follows
        # this request no longer advertises a pending prompt.
        self.pending = None
        self.status = "running"

    def submit_messages(self, messages: List[dict]) -> None:
        pending = self.pending
        if not pending or pending["payload"].get("kind") != "messages":
            raise ValueError("Not currently waiting for diplomatic messages.")
        future = pending["future"]
        if future.done():
            raise ValueError("Messages already submitted.")

        cleaned: List[dict] = []
        limit = int(pending["payload"].get("max_messages", 6))
        for item in list(messages or [])[:limit]:
            if not isinstance(item, dict):
                continue
            recipient = str(item.get("recipient", "")).strip()
            content = str(item.get("content", "")).strip()
            if recipient and content:
                cleaned.append({"recipient": recipient, "content": content[:4000]})

        future.set_result(cleaned)
        self.pending = None
        self.status = "running"

    # ------------------------------------------------------------------
    # Event sink (called from run_game / negotiations)
    # ------------------------------------------------------------------
    async def emit(self, kind: str, data: dict) -> None:
        if kind == "session_started":
            self.game = data.get("game")
            self.agents = data.get("agents") or {}
            self.game_history = data.get("game_history")
            self.run_dir = data.get("run_dir") or self.run_dir
            self.status = "running"
            await self.broadcast_event(kind, {
                "run_dir": self._relative_run_dir(),
                "is_resuming": bool(data.get("is_resuming")),
            })
            await self.broadcast_snapshot()
            return

        if kind == "phase_start":
            self.ai_status = {}
            self.activity = None
            self.last_result = None
            self.status = "running"
            await self.broadcast_event(kind, data)
            await self.broadcast_snapshot()
            return

        if kind == "negotiation_round_started":
            self.activity = f"Negotiation round {data.get('round_index', 0) + 1}/{data.get('max_rounds', '?')}"
            await self.broadcast_event(kind, data)
            return

        if kind == "message_added":
            if message_visible_to(data.get("sender", ""), data.get("recipient", ""), self.human_power):
                await self.broadcast_event(kind, data)
            return

        if kind == "ai_orders_started":
            powers = data.get("powers") or []
            self.ai_status = {power: "thinking" for power in powers}
            self.activity = "Powers are writing their orders"
            await self.broadcast_event(kind, data)
            return

        if kind == "power_orders_done":
            power = data.get("power")
            if power:
                self.ai_status[power] = "done"
            await self.broadcast_event(kind, data)
            return

        if kind == "human_orders_set":
            await self.broadcast_event(kind, data)
            return

        if kind == "phase_processed":
            game = data.get("game") or self.game
            phase_data = data.get("phase_data")
            payload = None
            if game is not None and phase_data is not None:
                payload = serialize_phase_result(phase_data, game, data.get("submitted_orders"))
                self.last_result = payload
            self.activity = None
            await self.broadcast_event(kind, payload or {"phase": data.get("phase")})
            await self.broadcast_snapshot()
            return

        if kind == "agents_updating":
            self.activity = "Powers are updating their journals"
            await self.broadcast_event(kind, data)
            return

        if kind == "game_saved":
            await self.broadcast_event(kind, {
                "phase": data.get("phase"),
                "run_dir": self._relative_run_dir(),
            })
            return

        if kind == "game_over":
            self.game_over = {
                "reason": data.get("reason"),
                "winner": data.get("winner"),
                "centers": data.get("centers", {}),
            }
            self.status = "finished"
            self.activity = None
            await self.broadcast_event(kind, self.game_over)
            await self.broadcast_snapshot()
            return

        # Unknown events are still forwarded; the client ignores what it
        # does not understand.
        await self.broadcast_event(kind, {k: v for k, v in data.items() if _json_safe(v)})

    # ------------------------------------------------------------------
    # Snapshot & broadcast
    # ------------------------------------------------------------------
    def snapshot(self) -> dict:
        board = None
        messages: List[dict] = []
        history: List[dict] = []
        model_map: Dict[str, str] = {}
        if self.game is not None:
            board = serialize_board(self.game)
            messages = visible_messages(self.game, self.human_power)
            history = serialize_history(self.game)
            model_map = dict(getattr(self.game, "power_model_map", {}) or {})
        if not model_map and self.agents:
            model_map = {power: agent.client.model_name for power, agent in self.agents.items()}
            if self.human_power:
                model_map[self.human_power] = "human"

        pending_payload = None
        if self.pending:
            pending_payload = dict(self.pending["payload"])

        return {
            "status": self.status,
            "human_power": self.human_power,
            "run_dir": self._relative_run_dir(),
            "settings": self.settings,
            "power_model_map": model_map,
            "board": board,
            "messages": messages,
            "history": history,
            "pending": pending_payload,
            "ai_status": self.ai_status,
            "activity": self.activity,
            "last_result": self.last_result,
            "game_over": self.game_over,
            "error": self.error,
        }

    def _relative_run_dir(self) -> Optional[str]:
        if not self.run_dir:
            return None
        try:
            return os.path.relpath(self.run_dir, self.results_root)
        except ValueError:
            return self.run_dir

    async def broadcast_event(self, kind: str, data: Optional[dict]) -> None:
        await self._send_all({"type": "event", "kind": kind, "data": data or {}})

    async def broadcast_snapshot(self) -> None:
        await self._send_all({"type": "snapshot", "data": self.snapshot()})

    async def _send_all(self, payload: dict) -> None:
        if not self.sockets:
            return
        text = json.dumps(payload, default=str)
        dead = []
        for socket in list(self.sockets):
            try:
                await socket.send_str(text)
            except (ConnectionError, RuntimeError):
                dead.append(socket)
        for socket in dead:
            self.sockets.discard(socket)


def _json_safe(value) -> bool:
    try:
        json.dumps(value, default=str)
        return True
    except (TypeError, ValueError):
        return False


def read_saved_run_config(run_dir: str) -> Optional[dict]:
    """Pull the most recent per-phase run config out of a saved game file."""
    path = os.path.join(run_dir, "lmvsgame.json")
    try:
        with open(path, "r", encoding="utf-8") as handle:
            saved = json.load(handle)
    except (OSError, ValueError):
        return None
    for phase in reversed(saved.get("phases", [])):
        config = phase.get("config")
        if isinstance(config, dict):
            return config
    return None


def list_saved_runs(results_root: str) -> List[dict]:
    """Enumerate resumable runs (newest first) for the resume screen."""
    runs = []
    try:
        entries = os.listdir(results_root)
    except OSError:
        return runs
    for name in entries:
        run_dir = os.path.join(results_root, name)
        save_path = os.path.join(run_dir, "lmvsgame.json")
        if not os.path.isfile(save_path):
            continue
        info = {
            "run_dir": name,
            "modified": os.path.getmtime(save_path),
        }
        try:
            with open(save_path, "r", encoding="utf-8") as handle:
                saved = json.load(handle)
            phases = saved.get("phases", [])
            info["phase_count"] = len(phases)
            info["current_phase"] = phases[-1].get("name") if phases else None
            config = read_saved_run_config(run_dir) or {}
            info["human_power"] = config.get("human_power") or None
            info["models"] = config.get("models") or None
            info["max_year"] = config.get("max_year")
            info["num_negotiation_rounds"] = config.get("num_negotiation_rounds")
            centers = (phases[-1].get("state") or {}).get("centers") if phases else None
            if centers:
                info["sc_counts"] = {power: len(owned) for power, owned in centers.items()}
        except (OSError, ValueError, KeyError, IndexError):
            info["error"] = "unreadable save"
        runs.append(info)
    runs.sort(key=lambda item: item.get("modified", 0), reverse=True)
    return runs
