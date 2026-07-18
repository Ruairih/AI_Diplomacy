"""Lightweight event emission for observing a running game.

A sink is any object with ``async def emit(kind: str, data: dict)``.  The game
loop stays fully functional with no sink attached, and a failing sink must
never be able to crash a running game, so every emission is guarded here.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional, Protocol

logger = logging.getLogger(__name__)


class GameEventSink(Protocol):
    """Protocol for observers of a running game (e.g. a web session)."""

    async def emit(self, kind: str, data: Dict[str, Any]) -> None: ...


async def emit_event(event_sink: Optional[GameEventSink], kind: str, data: Dict[str, Any]) -> None:
    """Send one event to the sink, swallowing (but logging) sink failures."""
    if event_sink is None:
        return
    try:
        await event_sink.emit(kind, data)
    except Exception:
        logger.exception("Event sink failed while handling %r", kind)
