"""Offline demo opponents that need no API key and no network.

Registered under the ``demo:`` model prefix (for example ``demo:balanced``)
so the whole pipeline — agents, negotiations, diaries, saving — runs
unchanged while every model call is answered locally and instantly.  This
exists so the web UI (and tests) can run a complete human-vs-AI game with
zero credentials and zero cost.  Demo opponents choose only engine-legal
orders; they are deliberately simple and are not a measure of LLM play.

Styles: ``demo:passive`` (mostly holds), ``demo:balanced`` (default) and
``demo:aggressive`` (strongly prefers advancing on supply centres).
"""

from __future__ import annotations

import logging
import random
from typing import Dict, List, Optional

from .clients import BaseModelClient

logger = logging.getLogger(__name__)

# (move, support, hold) weighting per style; convoys count as moves.
_STYLE_WEIGHTS = {
    "passive": (0.25, 0.25, 0.50),
    "balanced": (0.55, 0.25, 0.20),
    "aggressive": (0.75, 0.15, 0.10),
}

_CHAT_OPENERS = [
    "I have no designs on your territory this year. Can we keep our shared border quiet?",
    "A mutual understanding between us would serve both our interests. Shall we coordinate?",
    "I intend to move away from your sphere this season. I trust you will do the same.",
    "If you stay out of my way this year, I will remember it kindly next year.",
    "There is a greater threat growing elsewhere on the board. We should not weaken each other.",
    "I propose a simple arrangement: no surprises between us this season.",
]

_CHAT_GLOBALS = [
    "Peace serves us all better than chaos. I will honour any border agreed in good faith.",
    "Let it be known that I seek only my rightful sphere of influence.",
    "I will defend what is mine and covet nothing that is not.",
]


class DemoModelClient(BaseModelClient):
    """A deterministic-ish local stand-in for an LLM opponent."""

    def __init__(self, model_name: str, prompts_dir: Optional[str] = None):
        super().__init__(model_name, prompts_dir=prompts_dir)
        style = model_name.split(":", 1)[-1].strip().lower() if ":" in model_name else model_name
        self.style = style if style in _STYLE_WEIGHTS else "balanced"
        # Per-instance RNG so parallel powers do not share draw sequences.
        self._rng = random.Random(random.SystemRandom().randrange(2**32))

    # ------------------------------------------------------------------
    # Raw text path (diaries, initialization, consolidation, summaries).
    # Real parsing downstream is defensive, but we return well-formed JSON
    # with the commonly extracted keys so logs stay clean.
    # ------------------------------------------------------------------
    async def generate_response(self, prompt: str, temperature: float = 0.0, inject_random_seed: bool = True) -> str:
        wants_json = "json" in prompt.lower() or '"orders"' in prompt
        if not wants_json:
            return "Holding course: secure the homeland, then expand where unopposed."
        return (
            '{"negotiation_summary": "Exchanged assurances and kept commitments vague.", '
            '"summary": "The season unfolded roughly as expected; borders held.", '
            '"order_summary": "Issued cautious orders prioritising supply centres.", '
            '"intent": "Consolidate the homeland, then expand toward neutral supply centres.", '
            '"initial_goals": ["Secure home supply centres", "Expand into adjacent neutral centres", "Avoid early two-front wars"], '
            '"goals": ["Secure home supply centres", "Expand into adjacent neutral centres", "Avoid early two-front wars"]}'
        )

    # ------------------------------------------------------------------
    # Orders
    # ------------------------------------------------------------------
    async def get_orders(
        self,
        game,
        board_state,
        power_name: str,
        possible_orders: Dict[str, List[str]],
        conversation_text,  # GameHistory
        model_error_stats: dict,
        log_file_path: str,
        phase: str,
        agent_goals: Optional[List[str]] = None,
        agent_relationships: Optional[Dict[str, str]] = None,
        agent_private_diary_str: Optional[str] = None,
    ) -> List[str]:
        try:
            unowned_scs = self._unowned_supply_centers(game)
            orders = [
                self._choose_order(choices, unowned_scs)
                for choices in possible_orders.values()
                if choices
            ]
            logger.debug("[demo:%s] %s orders for %s: %s", self.style, phase, power_name, orders)
            return orders
        except Exception:
            logger.exception("Demo client failed to pick orders for %s; falling back.", power_name)
            return self.fallback_orders(possible_orders)

    def _unowned_supply_centers(self, game) -> set:
        try:
            all_scs = set(game.map.scs)
            for power in game.powers.values():
                all_scs -= set(power.centers)
            return all_scs
        except Exception:
            return set()

    def _choose_order(self, choices: List[str], unowned_scs: set) -> str:
        moves, supports, holds, others = [], [], [], []
        for order in choices:
            tokens = order.upper().split()
            if " S " in f" {order.upper()} ":
                supports.append(order)
            elif order.upper().endswith(" H"):
                holds.append(order)
            elif "-" in tokens:
                moves.append(order)
            else:
                others.append(order)  # convoys, builds, disbands, retreats

        move_w, support_w, hold_w = _STYLE_WEIGHTS[self.style]

        weighted: List[tuple] = []
        for order in moves:
            weight = move_w
            destination = order.upper().split("-")[-1].strip().split("/")[0].split()[0] if "-" in order else ""
            if destination in unowned_scs:
                weight *= 3.0  # advancing on a neutral centre is usually the fun choice
            weighted.append((order, weight))
        for order in supports:
            weighted.append((order, support_w))
        for order in holds:
            weighted.append((order, hold_w))
        for order in others:
            # Builds/retreats/disbands only appear in phases where they are the
            # meaningful action, so give them solid weight.
            weighted.append((order, 1.0))

        if not weighted:
            return choices[0]
        total = sum(w for _, w in weighted)
        pick = self._rng.uniform(0, total)
        acc = 0.0
        for order, weight in weighted:
            acc += weight
            if pick <= acc:
                return order
        return weighted[-1][0]

    # ------------------------------------------------------------------
    # Negotiation
    # ------------------------------------------------------------------
    async def get_conversation_reply(
        self,
        game,
        board_state,
        power_name: str,
        possible_orders: Dict[str, List[str]],
        game_history,
        game_phase: str,
        log_file_path: str,
        active_powers: Optional[List[str]] = None,
        agent_goals: Optional[List[str]] = None,
        agent_relationships: Optional[Dict[str, str]] = None,
        agent_private_diary_str: Optional[str] = None,
    ) -> List[Dict[str, str]]:
        if self._rng.random() > 0.6:
            return []
        candidates = [p for p in (active_powers or []) if p != power_name]
        if candidates and self._rng.random() > 0.25:
            return [{
                "message_type": "private",
                "recipient": self._rng.choice(candidates),
                "content": self._rng.choice(_CHAT_OPENERS),
            }]
        return [{
            "message_type": "global",
            "recipient": "GLOBAL",
            "content": self._rng.choice(_CHAT_GLOBALS),
        }]

    # ------------------------------------------------------------------
    # Planning (only used with --planning_phase)
    # ------------------------------------------------------------------
    async def get_planning_reply(self, *args, **kwargs) -> str:
        return "Directive: hold the homeland, take the nearest neutral supply centre, avoid two-front wars."

    def get_plan(self, *args, **kwargs) -> str:
        return "Directive: hold the homeland, take the nearest neutral supply centre, avoid two-front wars."

    async def close(self):
        return None
