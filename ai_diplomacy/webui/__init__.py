"""Local web interface for playing one human power against LLM opponents.

Thin aiohttp layer over the existing ``lm_game.run_game`` loop: the browser
talks JSON over a WebSocket, a :class:`WebHumanController` feeds human orders
and messages into the same code path the terminal controller uses, and the
Diplomacy engine remains the only authority on legal moves.
"""

from .server import create_app  # noqa: F401
