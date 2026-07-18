"""Launch the AI Diplomacy web interface.

Serves the built frontend from web_ui/dist, exposes the game WebSocket, and
opens your browser.  Works both from a checkout and from the frozen Windows
build (where the frontend and map data are bundled alongside the executable).

    ./.venv/bin/python play_web.py            # then play at http://127.0.0.1:8642
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import socket
import sys
import webbrowser

logger = logging.getLogger("play_web")

BANNER = r"""
    ___    ____   ____  _       __
   /   |  /  _/  / __ \(_)___  / /___  ____ ___  ____ ________  __
  / /| |  / /   / / / / / __ \/ / __ \/ __ `__ \/ __ `/ ___/ / / /
 / ___ |_/ /   / /_/ / / /_/ / / /_/ / / / / / / /_/ / /__/ /_/ /
/_/  |_/___/  /_____/_/ .___/_/\____/_/ /_/ /_/\__,_/\___/\__, /
                     /_/                                 /____/
"""


def app_root() -> str:
    """Directory holding bundled resources (checkout root, or PyInstaller dir)."""
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))


def default_results_dir() -> str:
    if getattr(sys, "frozen", False):
        # Keep saves next to the executable so they survive re-downloads.
        return os.path.join(os.path.dirname(sys.executable), "results")
    return os.path.join(app_root(), "results")


def find_dist_dir() -> str | None:
    candidates = [
        os.path.join(app_root(), "web_ui", "dist"),
        os.path.join(app_root(), "web_ui_dist"),
    ]
    for candidate in candidates:
        if os.path.isfile(os.path.join(candidate, "index.html")):
            return candidate
    return None


def pick_port(host: str, requested: int) -> int:
    """Use the requested port, or fall back to an OS-assigned free one."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        # Match the server's own bind semantics, or TIME_WAIT remnants from a
        # recent restart make a genuinely free port look busy.
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((host, requested))
            return requested
        except OSError:
            pass
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind((host, 0))
        return probe.getsockname()[1]


async def serve(host: str, port: int, results_dir: str, open_browser: bool) -> None:
    from aiohttp import web

    from ai_diplomacy.webui import create_app

    dist_dir = find_dist_dir()
    if dist_dir is None:
        logger.warning("Frontend build not found; the API will run without a UI.")

    app = create_app(results_dir, dist_dir)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, host, port)
    await site.start()

    url = f"http://{host}:{port}"
    print(BANNER)
    print(f"  Playing at:  {url}")
    print(f"  Saves in:    {results_dir}")
    print("  Stop with:   Ctrl+C\n")
    if open_browser:
        try:
            webbrowser.open(url)
        except Exception:  # noqa: BLE001 - headless environments
            pass

    try:
        await asyncio.Event().wait()
    finally:
        await runner.cleanup()


def main() -> None:
    parser = argparse.ArgumentParser(description="Play Diplomacy against AI opponents in your browser.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1).")
    parser.add_argument("--port", type=int, default=8642, help="Port (default: 8642; falls back if busy).")
    parser.add_argument("--results_dir", default=default_results_dir(), help="Where game saves are stored.")
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser window.")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s - %(message)s", datefmt="%H:%M:%S")

    # Make repo-root modules (lm_game, config) importable when frozen or when
    # launched from another working directory.
    if app_root() not in sys.path:
        sys.path.insert(0, app_root())

    port = pick_port(args.host, args.port)
    if port != args.port:
        logger.info("Port %d busy; using %d instead.", args.port, port)

    try:
        asyncio.run(serve(args.host, port, os.path.abspath(args.results_dir), not args.no_browser))
    except KeyboardInterrupt:
        print("\nGoodbye — your game is saved and can be resumed any time.")


if __name__ == "__main__":
    # Required before anything else in frozen Windows builds: without it,
    # any multiprocessing spawn re-executes the whole app.
    import multiprocessing

    multiprocessing.freeze_support()
    main()
