"""Human controller backed by the web session instead of the terminal.

Reuses :class:`~ai_diplomacy.human_controller.HumanController` so the web
player runs through exactly the same legal-orders contract as the terminal
player; only the transport differs (an awaited future resolved by the
browser instead of ``input()``).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, List

from ..human_controller import HumanController, HumanMessage

if TYPE_CHECKING:  # pragma: no cover
    from .session import WebGameSession


def _no_input(prompt: str) -> str:
    raise RuntimeError("WebHumanController must never fall back to terminal input.")


class WebHumanController(HumanController):
    def __init__(self, power_name: str, session: "WebGameSession", max_messages_per_round: int = 6):
        super().__init__(
            power_name,
            input_fn=_no_input,
            output_fn=lambda text: None,
            max_messages_per_round=max_messages_per_round,
        )
        self._session = session

    async def collect_orders(self, game) -> List[str]:
        possible_orders = {
            location: choices
            for location, choices in self._possible_orders(game).items()
            if choices
        }
        if not possible_orders:
            return []
        submitted = await self._session.wait_for_human({
            "kind": "orders",
            "phase": game.get_current_phase(),
            "phase_type": game.phase_type,
            "possible_orders": possible_orders,
        })
        return list(submitted or [])

    async def collect_messages(self, game, game_history, round_index: int, max_rounds: int) -> List[HumanMessage]:
        raw_messages = await self._session.wait_for_human({
            "kind": "messages",
            "phase": game.get_current_phase(),
            "round_index": round_index,
            "max_rounds": max_rounds,
            "max_messages": self.max_messages_per_round,
        })

        messages: List[HumanMessage] = []
        for item in list(raw_messages or [])[: self.max_messages_per_round]:
            if not isinstance(item, dict):
                continue
            recipient = self._normalize_recipient(str(item.get("recipient", "")))
            content = str(item.get("content", "")).strip()
            if recipient is None or recipient == self.power_name or not content:
                continue
            messages.append(HumanMessage(recipient=recipient, content=content))
        return messages
