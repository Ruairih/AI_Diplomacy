import asyncio

from diplomacy import Game
from diplomacy.engine.message import GLOBAL

from ai_diplomacy.game_history import GameHistory
from ai_diplomacy.human_controller import HumanController


def _scripted_input(values):
    iterator = iter(values)
    return lambda _prompt: next(iterator)


def test_terminal_player_can_select_legal_orders_by_number():
    game = Game()
    controller = HumanController(
        "france",
        input_fn=_scripted_input(["1", "1", "1"]),
        output_fn=lambda _message: None,
    )

    orders = asyncio.run(controller.collect_orders(game))

    legal_orders = game.get_all_possible_orders()
    orderable_locations = game.get_orderable_locations("FRANCE")
    assert len(orders) == len(orderable_locations)
    assert all(order in legal_orders[location] for location, order in zip(orderable_locations, orders))


def test_terminal_player_can_send_private_and_global_messages():
    game = Game()
    history = GameHistory()
    history.add_phase(game.current_short_phase)
    controller = HumanController(
        "france",
        input_fn=_scripted_input(["england", "Shall we keep the Channel empty?", "all", "Good luck everyone.", ""]),
        output_fn=lambda _message: None,
    )

    messages = asyncio.run(controller.collect_messages(game, history, round_index=0, max_rounds=2))

    assert [(message.recipient, message.content) for message in messages] == [
        ("ENGLAND", "Shall we keep the Channel empty?"),
        (GLOBAL, "Good luck everyone."),
    ]
