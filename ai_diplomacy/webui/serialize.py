"""Convert live engine objects into JSON-safe payloads for the browser.

The browser must never receive information the human player should not have:
:func:`visible_messages` filters private AI-to-AI press unless the session is
a pure spectator (no human power).
"""

from __future__ import annotations

from typing import Dict, List, Optional

from diplomacy.engine.message import GLOBAL


def serialize_board(game) -> dict:
    state = game.get_state()
    phase = state.get("name") or game.get_current_phase()
    year = None
    if isinstance(phase, str) and len(phase) >= 5 and phase[1:5].isdigit():
        year = int(phase[1:5])
    return {
        "phase": phase,
        "long_phase": game.phase,
        "phase_type": game.phase_type,
        "year": year,
        "units": state.get("units", {}),
        "retreats": state.get("retreats", {}),
        "centers": state.get("centers", {}),
        "homes": state.get("homes", {}),
        "influence": state.get("influence", {}),
        "builds": state.get("builds", {}),
        "sc_counts": {power: len(centers) for power, centers in state.get("centers", {}).items()},
        "unit_counts": {
            power: len([u for u in units if not u.startswith("*")])
            for power, units in state.get("units", {}).items()
        },
        "eliminated": [name for name, power in game.powers.items() if power.is_eliminated()],
        "is_done": game.is_game_done,
    }


def serialize_message(message, round_index: Optional[int] = None) -> dict:
    payload = {
        "sender": message.sender,
        "recipient": message.recipient,
        "message": message.message,
        "phase": message.phase,
        "time_sent": message.time_sent,
    }
    if round_index is not None:
        payload["round_index"] = round_index
    return payload


def message_visible_to(sender: str, recipient: str, human_power: Optional[str]) -> bool:
    """Spectators see everything; a player sees only their own and global press."""
    if not human_power:
        return True
    return sender == human_power or recipient in (human_power, GLOBAL)


def visible_messages(game, human_power: Optional[str]) -> List[dict]:
    collected = []
    for phase_messages in list(game.message_history.values()):
        collected.extend(phase_messages.values())
    collected.extend(game.messages.values())
    visible = [
        serialize_message(message)
        for message in collected
        if message_visible_to(message.sender, message.recipient, human_power)
    ]
    visible.sort(key=lambda item: (item["time_sent"] is None, item["time_sent"] or 0))
    return visible


def serialize_phase_result(phase_data, game, submitted_orders: Optional[Dict[str, List[str]]] = None) -> dict:
    orders = {
        power: list(power_orders) if power_orders else []
        for power, power_orders in (phase_data.orders or {}).items()
    }
    results = {
        unit: [str(code) for code in codes]
        for unit, codes in (phase_data.results or {}).items()
    }
    return {
        "phase": phase_data.name,
        "orders": orders,
        "submitted_orders": submitted_orders or {},
        "results": results,
        "board_after": serialize_board(game),
    }


def serialize_history(game) -> List[dict]:
    history = []
    for phase_data in game.get_phase_history():
        state = phase_data.state or {}
        history.append({
            "phase": phase_data.name,
            "orders": {
                power: list(orders) if orders else []
                for power, orders in (phase_data.orders or {}).items()
            },
            "results": {
                unit: [str(code) for code in codes]
                for unit, codes in (phase_data.results or {}).items()
            },
            "units": state.get("units", {}),
            "centers": state.get("centers", {}),
        })
    return history
