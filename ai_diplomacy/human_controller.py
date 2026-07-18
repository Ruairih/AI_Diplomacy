"""Terminal controller for a single human power in an LLM Diplomacy game."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Callable, Dict, List, TYPE_CHECKING

from diplomacy.engine.message import GLOBAL

if TYPE_CHECKING:
    from diplomacy import Game
    from .game_history import GameHistory


POWERS = ("AUSTRIA", "ENGLAND", "FRANCE", "GERMANY", "ITALY", "RUSSIA", "TURKEY")
GLOBAL_ALIASES = {"ALL", "GLOBAL", "EVERYONE"}


@dataclass(frozen=True)
class HumanMessage:
    """A message the terminal player wants to send during negotiations."""

    recipient: str
    content: str


class HumanController:
    """Collect legal orders and diplomatic messages from a terminal player.

    The controller deliberately accepts only an order from the list supplied by
    the Diplomacy engine. This keeps human and model orders on the same rules
    path and prevents a typo from silently becoming an unintended hold.
    """

    def __init__(
        self,
        power_name: str,
        *,
        input_fn: Callable[[str], str] = input,
        output_fn: Callable[[str], None] = print,
        max_messages_per_round: int = 3,
    ) -> None:
        normalized_power = power_name.upper().strip()
        if normalized_power not in POWERS:
            raise ValueError(f"Unknown human power '{power_name}'. Choose one of: {', '.join(POWERS)}.")

        self.power_name = normalized_power
        self._input = input_fn
        self._output = output_fn
        self.max_messages_per_round = max_messages_per_round

    async def collect_messages(
        self,
        game: "Game",
        game_history: "GameHistory",
        round_index: int,
        max_rounds: int,
    ) -> List[HumanMessage]:
        """Display visible messages and collect up to three outgoing messages."""
        self._output(f"\n{'=' * 72}\n{game.get_current_phase()} — negotiation round {round_index + 1}/{max_rounds}")
        self._output(f"You are playing {self.power_name}.")

        visible_messages = game_history.get_messages_this_round(self.power_name, game.current_short_phase)
        self._output("\nMessages visible to you:\n" + visible_messages)
        self._output(
            "\nSend up to %d messages. Recipients: %s, or ALL. "
            "Press Enter at recipient to finish this round." % (self.max_messages_per_round, ", ".join(POWERS))
        )

        messages: List[HumanMessage] = []
        for _ in range(self.max_messages_per_round):
            raw_recipient = (await self._ask("Recipient: ")).strip()
            if not raw_recipient:
                break

            recipient = self._normalize_recipient(raw_recipient)
            if recipient is None:
                self._output("Unknown recipient. Use a power name or ALL.")
                continue
            if recipient == self.power_name:
                self._output("You cannot message yourself.")
                continue

            content = (await self._ask("Message: ")).strip()
            if not content:
                self._output("Blank message discarded.")
                continue

            messages.append(HumanMessage(recipient=recipient, content=content))

        return messages

    async def collect_orders(self, game: "Game") -> List[str]:
        """Prompt for exactly one legal order per orderable location.

        Choosing a numbered option is easiest. Entering the full displayed
        order is also accepted. A blank entry selects a legal hold order when
        one exists, otherwise it leaves the location unordered.
        """
        possible_orders = self._possible_orders(game)
        self._output(f"\n{'=' * 72}\n{game.get_current_phase()} — orders for {self.power_name}")
        self._display_board(game)

        if not possible_orders:
            self._output("You have no orders to enter this phase.")
            return []

        selected_orders: List[str] = []
        for location, choices in possible_orders.items():
            if not choices:
                continue

            self._output(f"\nLegal orders for {location}:")
            for number, order in enumerate(choices, start=1):
                self._output(f"  {number:>2}. {order}")

            selected_orders.append(await self._choose_order(location, choices))

        self._output("\nSubmitted orders:")
        for order in selected_orders:
            self._output(f"  {order}")
        return selected_orders

    def _possible_orders(self, game: "Game") -> Dict[str, List[str]]:
        all_possible_orders = game.get_all_possible_orders()
        return {
            location: all_possible_orders.get(location, [])
            for location in game.get_orderable_locations(self.power_name)
        }

    async def _choose_order(self, location: str, choices: List[str]) -> str:
        hold_order = next((order for order in choices if order.upper().endswith(" H")), None)

        while True:
            raw_choice = (await self._ask(f"Order for {location} (number, exact order, Enter={'hold' if hold_order else 'skip'}): ")).strip()
            if not raw_choice:
                if hold_order:
                    return hold_order
                self._output("There is no hold option for this location; choose a numbered order.")
                continue

            if raw_choice.isdigit():
                index = int(raw_choice) - 1
                if 0 <= index < len(choices):
                    return choices[index]

            matching_order = next((order for order in choices if order.upper() == raw_choice.upper()), None)
            if matching_order:
                return matching_order

            self._output("That is not a legal order for this location. Pick a displayed number or order.")

    async def _ask(self, prompt: str) -> str:
        """Run blocking terminal input outside the event loop."""
        return await asyncio.to_thread(self._input, prompt)

    def _display_board(self, game: "Game") -> None:
        self._output("\nCurrent public board:")
        for power_name, power in game.powers.items():
            if power.is_eliminated():
                self._output(f"  {power_name}: eliminated")
                continue
            units = ", ".join(power.units) or "none"
            centers = ", ".join(power.centers) or "none"
            self._output(f"  {power_name}: units [{units}] | centres [{centers}]")

    @staticmethod
    def _normalize_recipient(raw_recipient: str) -> str | None:
        recipient = raw_recipient.upper().strip()
        if recipient in GLOBAL_ALIASES:
            return GLOBAL
        if recipient in POWERS:
            return recipient
        return None
