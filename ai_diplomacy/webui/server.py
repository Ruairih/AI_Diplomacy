"""aiohttp application: static frontend, map data API, and the game WebSocket."""

from __future__ import annotations

import json
import logging
import os
from typing import Optional

from aiohttp import WSMsgType, web

from .mapdata import get_map_meta, svg_path
from .session import WebGameSession, list_saved_runs

logger = logging.getLogger(__name__)


def create_app(results_root: str, dist_dir: Optional[str] = None) -> web.Application:
    app = web.Application(client_max_size=2 * 1024 * 1024)
    session = WebGameSession(results_root)
    app["session"] = session

    app.router.add_get("/api/mapmeta", _handle_mapmeta)
    app.router.add_get("/api/map.svg", _handle_map_svg)
    app.router.add_get("/api/runs", _handle_runs)
    app.router.add_get("/ws", _handle_websocket)

    if dist_dir and os.path.isdir(dist_dir):
        app["dist_dir"] = os.path.abspath(dist_dir)
        app.router.add_get("/", _handle_index)
        app.router.add_static("/", app["dist_dir"], show_index=False)
    else:
        app["dist_dir"] = None
        app.router.add_get("/", _handle_no_frontend)

    app.on_shutdown.append(_on_shutdown)
    return app


async def _on_shutdown(app: web.Application) -> None:
    session: WebGameSession = app["session"]
    for socket in list(session.sockets):
        try:
            await socket.close()
        except Exception:  # noqa: BLE001
            pass
    task = session.game_task
    if task and not task.done():
        task.cancel()
        try:
            await task
        except (Exception, BaseException):  # noqa: BLE001 - shutdown must not raise
            pass


async def _handle_index(request: web.Request) -> web.StreamResponse:
    # The bundle filenames are content-hashed, but index.html itself must
    # never be cached or browsers keep running stale code after updates.
    return web.FileResponse(
        os.path.join(request.app["dist_dir"], "index.html"),
        headers={"Cache-Control": "no-cache"},
    )


async def _handle_no_frontend(request: web.Request) -> web.Response:
    return web.Response(
        text=(
            "AI Diplomacy web service is running, but the frontend build was not found.\n"
            "Run `npm install && npm run build` inside web_ui/, then restart.\n"
        ),
        content_type="text/plain",
    )


async def _handle_mapmeta(request: web.Request) -> web.Response:
    return web.json_response(get_map_meta())


async def _handle_map_svg(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(svg_path(), headers={"Content-Type": "image/svg+xml"})


async def _handle_runs(request: web.Request) -> web.Response:
    session: WebGameSession = request.app["session"]
    return web.json_response({"runs": list_saved_runs(session.results_root)})


async def _handle_websocket(request: web.Request) -> web.WebSocketResponse:
    ws = web.WebSocketResponse(heartbeat=30)
    await ws.prepare(request)

    session: WebGameSession = request.app["session"]
    session.sockets.add(ws)
    logger.info("Browser connected (%d client(s)).", len(session.sockets))

    try:
        await ws.send_str(json.dumps({"type": "snapshot", "data": session.snapshot()}, default=str))
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                if msg.type == WSMsgType.ERROR:
                    logger.warning("WebSocket error: %s", ws.exception())
                continue
            try:
                request_payload = json.loads(msg.data)
            except ValueError:
                await _send_error(ws, "Malformed JSON request.")
                continue
            await _dispatch(session, ws, request_payload)
    finally:
        session.sockets.discard(ws)
        logger.info("Browser disconnected (%d client(s) remain).", len(session.sockets))

    return ws


async def _dispatch(session: WebGameSession, ws: web.WebSocketResponse, request_payload: dict) -> None:
    request_type = str(request_payload.get("type", ""))
    try:
        if request_type == "new_game":
            await session.new_game(request_payload.get("config") or {})
        elif request_type == "resume_game":
            await session.resume_game(request_payload.get("config") or {})
        elif request_type == "stop_game":
            await session.stop_game()
        elif request_type == "submit_orders":
            session.submit_orders(request_payload.get("orders") or [])
            await session.broadcast_snapshot()
        elif request_type == "submit_messages":
            session.submit_messages(request_payload.get("messages") or [])
            await session.broadcast_snapshot()
        elif request_type == "get_snapshot":
            await ws.send_str(json.dumps({"type": "snapshot", "data": session.snapshot()}, default=str))
        else:
            await _send_error(ws, f"Unknown request type '{request_type}'.")
    except ValueError as exc:
        await _send_error(ws, str(exc), request_type=request_type)
    except Exception as exc:  # noqa: BLE001 - report, don't kill the socket
        logger.exception("Request %s failed", request_type)
        await _send_error(ws, f"Internal error: {exc}", request_type=request_type)


async def _send_error(ws: web.WebSocketResponse, message: str, request_type: str = "") -> None:
    try:
        await ws.send_str(json.dumps({"type": "error", "message": message, "request_type": request_type}))
    except (ConnectionError, RuntimeError):
        pass
