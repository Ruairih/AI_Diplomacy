# AI Diplomacy — Handoff for the Next AI

## Purpose and current status

This repository runs the board game **Diplomacy** with seven language-model
players.  It can now also put one human in control of a power through the
terminal **or through a live browser interface** ("The Map Room", see
*Live web UI* below), which was the immediate product goal.  Completed
AI-vs-AI games can be watched in the animation viewer or reviewed in the web
UI's phase ledger.

The project is viable as a playable experiment.  It is **not** yet a rigorous
benchmark of Diplomacy skill: models sometimes issue illegal orders, produce an
empty response after spending their output budget on hidden reasoning, or fail
to follow an agreed plan.  The engine safely validates orders and supplies
legal fallbacks, so those problems do not crash a game.

## Important repository layout

| Location | Responsibility |
| --- | --- |
| `lm_game.py` | CLI entry point and main asynchronous phase loop. |
| `ai_diplomacy/agent.py` | Per-power agent state: goals, relationships, and private diary. |
| `ai_diplomacy/clients.py` | LLM provider clients and response parsing. `OpenAIResponsesClient` is the current OpenAI path. |
| `ai_diplomacy/prompt_constructor.py` | Builds order and negotiation prompts from board state, history, and diaries. |
| `ai_diplomacy/negotiations.py` | Runs LLM-to-LLM diplomatic messaging. |
| `ai_diplomacy/game_logic.py` | Game initialization, save/load/resume, and agent serialization. |
| `ai_diplomacy/human_controller.py` | Terminal controller for one human power. Added in this work. |
| `ai_diplomacy/webui/` | aiohttp web service: session manager, WebSocket protocol, `WebHumanController`, board/message serializers, map metadata API. |
| `ai_diplomacy/demo_client.py` | Offline `demo:` opponents (no API key, instant) — registered in `clients.py`. |
| `ai_diplomacy/claude_code_client.py` | `claudecode:` opponents that shell out to the local `claude -p` CLI (subscription auth, no API key). Suffix passes to `--model` (sonnet/opus/haiku). |
| `ai_diplomacy/events.py` | `emit_event` sink protocol used by `run_game`/negotiations to notify observers. |
| `web_ui/` | React/Vite/TypeScript frontend ("The Map Room"). `npm run build` outputs `web_ui/dist`, served by the web service. |
| `play_web.py` | Entry point: serves the built frontend + API, opens the browser. Also the PyInstaller entry (`play_web.spec`). |
| `scripts/smoke_ws.py` | Scripted client that plays a full demo game against a running server; used by CI. |
| `ai_diplomacy/prompts_simple/` | Default prompt set (`--simple_prompts` defaults to true). |
| `ai_animation/` | Vite/Three.js browser replay viewer for completed saved games. |
| `diplomacy/web/` | Older React browser client for the generic Diplomacy server; it is not wired to the custom LLM runner. |
| `results/` | Saved games, logs, and raw model response CSVs. Usually ignored by Git. |

The underlying `diplomacy/` directory supplies the adjudication engine.  Do
not replace it with an LLM: it is the source of truth for legal moves and turn
resolution.

## Main game flow

`lm_game.py` loops through Diplomacy phases.  For a movement phase it:

1. Lets each active power negotiate (when negotiation rounds are enabled).
2. Builds a prompt containing that power's board view, permissible orders,
   relationships, diary, and relevant messages.
3. Gets model orders, validates them against `diplomacy.Game`, and fills any
   missing/invalid orders with legal fallbacks.
4. Resolves the phase through the deterministic Diplomacy engine.
5. Generates private diary updates and updates goals/relationships.
6. Saves a resumable `lmvsgame.json` after every phase.

Retreat and adjustment phases use the same validation path.  The model does
not directly mutate game state.

## How models are selected

The command-line model syntax supports an explicit provider prefix.  The
baseline used here is:

```bash
openai-responses:gpt-5.6-luna:low
```

That means the OpenAI Responses API, model `gpt-5.6-luna`, and low reasoning
effort.  One model ID assigns that model to every AI power.  A seven-item list
assigns them in this fixed order:

`AUSTRIA, ENGLAND, FRANCE, GERMANY, ITALY, RUSSIA, TURKEY`.

The required secret is `OPENAI_API_KEY`, normally loaded from `.env`.  Never
put a real key in source, a model identifier, a log, or a handoff file.

## Work completed in this branch

### 1. Human-vs-AI terminal mode

`--human_power` now makes one power human-controlled.  The selected power:

- sees its own visible messages and the public board;
- sends private or global messages during negotiation;
- chooses only from engine-provided legal orders; and
- is not sent to an LLM or charged as an LLM call.

Example smoke test:

```bash
./.venv/bin/python lm_game.py \
  --human_power FRANCE \
  --models 'openai-responses:gpt-5.6-luna:low' \
  --max_tokens 900 \
  --num_negotiation_rounds 1 \
  --max_year 1901 \
  --run_dir results/human_vs_ai_france
```

To resume a human game, pass the same `--human_power` and `--run_dir`.

The terminal UI is intentionally narrow: `HumanController` is a good backend
contract for a future web UI because it already limits users to legal orders.

### 2. OpenAI Responses API hardening

`OpenAIResponsesClient` was corrected and strengthened:

- Uses `instructions` for the system prompt and `input` for the turn prompt.
- Does not assume an assistant message lives at `output[1]`; Responses may
  contain one or more reasoning items before the message.
- Supports an effort suffix such as `:low` for Responses reasoning models.
- Does not send unsupported temperature settings to GPT-5/o-series reasoning
  models.
- Uses a 75-second request timeout so a single stalled power does not hold the
  entire `asyncio.gather()` phase forever.
- For GPT-5.6, requests `text: {"verbosity": "low"}` and explicitly asks for
  only the requested final format.
- Logs API-reported input, cached-input, output, and reasoning token usage.

The retry wrapper retries network, timeout, rate-limit, and empty-output
failures.  It does **not** waste five calls retrying permanent 4xx failures.

### 3. Compact, machine-readable order prompts

The default simple movement, retreat, and adjustment prompts now ask for only:

```json
{"orders": ["A PAR H"]}
```

Previously they required long visible reasoning followed by a `PARSABLE
OUTPUT` section.  With a reasoning model and a small token limit, the JSON was
frequently cut off.  The existing order parser already accepts bare JSON, so
the prompt change reduces failures without changing game semantics.

This improves reliability but does not make failure impossible: some GPT-5.6
calls spend all output tokens on hidden reasoning and return no `output_text`.
Those calls are retried; an order-generation failure eventually results in a
safe legal fallback.

## Verified all-AI baseline

The completed baseline run is saved at:

```text
results/full_ai_gpt56_luna_1910/
```

Important artifacts:

- `lmvsgame.json` — complete replayable game state.
- `general_game.log` — execution log and Responses API usage lines.
- `llm_responses.csv` — prompts and raw model responses; this is useful for
  research but can be large and may contain sensitive game content.

Run settings:

```bash
./.venv/bin/python lm_game.py \
  --models 'openai-responses:gpt-5.6-luna:low' \
  --max_tokens 900 \
  --num_negotiation_rounds 1 \
  --max_year 1910 \
  --run_dir results/full_ai_gpt56_luna_1910
```

The opening was started at a 600-token limit, stopped safely when an old client
request stalled, then resumed from the saved Fall 1902 state after the above
fixes.  The game completed through Winter 1910 (47 saved phase snapshots) and
ended by the year cap, not an 18-centre win.

Final centre counts:

| Power | Centres |
| --- | ---: |
| Germany | 9 |
| Austria | 6 |
| Italy | 6 |
| France | 5 |
| Turkey | 5 |
| England | 3 |
| Russia | 0 (eliminated) |

The resumed, instrumented portion recorded 606 API calls, 1,863,450 input
tokens, 269,262 output tokens, and zero cached-input tokens.  At the then-used
standard `gpt-5.6-luna` pricing this was about $3.48.  The early opening
predated usage logging, so the whole game is estimated at roughly $3.8–$4.0.
Do not present that estimate as exact billing; use the provider dashboard for
an account-level total.

## Existing browser interfaces

There are two separate browser projects:

1. **`ai_animation/` is the best current viewer.** It is a Three.js/Vite replay
   experience with animated movement, phase playback, messages, and standings.
   Run `npm install` and `npm run dev` in that directory, then load a completed
   `lmvsgame.json`.  It is a replay UI, not a live order-entry UI.
2. **`diplomacy/web/` is a generic React client.** It supports graphical orders,
   messages, and loaded games when used with `python -m diplomacy.server.run`.
   Its interface is functional but dated, and it is not connected to
   `lm_game.py` or to the AI agents in this project.

3. **`web_ui/` + `ai_diplomacy/webui/` is the live "human versus six LLMs"
   interface.**  Built in this work; see the next section.

## Live web UI (built in this work)

Architecture as implemented (aiohttp was chosen over FastAPI because it was
already a dependency; zero new Python packages):

```text
Browser (React/Vite/TS)  <-WS/JSON->  aiohttp service (ai_diplomacy/webui)
                                          |  WebGameSession owns one run_game task
                                          +-> WebHumanController (same contract
                                              as the terminal HumanController)
                                          +-> event sink -> live UI updates
```

Key mechanics:

- `lm_game.run_game(args, human_controller, event_sink)` is the single shared
  game loop for terminal and web (extracted from `main()`).  The web session
  sets `args.concurrent_ai_orders = True` so AI powers think while the human
  enters orders.
- `WebHumanController.collect_orders/collect_messages` await futures resolved
  by WebSocket `submit_orders` / `submit_messages` requests.  Orders are
  validated server-side against the engine's legal list before acceptance.
- The UI is rules-free: it renders the stock `standard.svg`, and all
  interactivity (click targets, popover choices, arrows) is derived from
  parsing the engine's own legal-order strings.
- Private AI-to-AI press is filtered server-side and never sent to a
  player's browser (spectators with no power see everything).
- Product surface: interactive map with click-to-order + legal-move
  highlighting, orders tray with per-unit menus and one **Submit orders**
  action, telegraph-style dispatch inbox/composer (private + broadcast),
  animated adjudication with bounce/dislodge marks, a phase ledger for
  reviewing any past turn, standings rail with model IDs and thinking
  status, save/resume from the start screen, and offline `demo:` opponents
  so no API key is required to play.

Run it: `cd web_ui && npm install && npm run build && cd .. &&
./.venv/bin/python play_web.py` (see README).  Protocol regression tests:
`tests/test_webui.py`; scripted full-game client: `scripts/smoke_ws.py`.

## Windows build

`play_web.spec` (PyInstaller, one-dir) bundles the engine map data,
`diplomacy/README_RULES.txt` (required by `Game.add_rule` at runtime — its
absence is the classic frozen-build failure), prompt files, and
`web_ui/dist`.  The GitHub Actions workflow
`.github/workflows/windows-build.yml` builds the frontend and the exe on
`windows-latest`, plays a complete demo game against the frozen binary via
`scripts/smoke_ws.py` as a gate, and uploads `AI-Diplomacy-Windows.zip`.
The same spec was validated locally on Linux end-to-end.  Saves are written
to `results/` next to the executable.

## Suggested engineering follow-ups

1. **Structured order output.** Add a JSON Schema / Structured Outputs path
   for the three order response types.  Keep the legal-order validator as a
   second line of defense.  This should reduce fallback holds further.
2. **Prompt caching.** The completed run had zero cached input.  Separate
   stable instructions/map material from changing phase data and investigate a
   supported cache key or stable prefix.  Measure, do not assume savings.
3. **UI session API.** Extract the human-input points in `lm_game.py` behind an
   awaitable session interface so the terminal and a WebSocket controller can
   share the same game loop.
4. **Evaluation harness.** Run several games with fixed parameters and record
   centre trajectory, invalid-order rate, response failures, cost, and game
   length.  One dramatic game is not enough to assess a model.
5. **Reduce noisy logs.** Debug-level prompt dumps make long games hard to
   inspect.  Preserve raw responses in the CSV, but make normal console output
   phase-focused.

## Tests and validation status

The focused test command succeeds:

```bash
./.venv/bin/python -m pytest -q tests
```

Result at handoff: **18 passed** (human controller, Responses client, demo
client, and two web-service end-to-end tests that play a full demo game over
the real WebSocket protocol).

Running `pytest` at repository root currently fails during collection in
unrelated archived/experimental paths (`diplomacy/tests/ai/test_lm_clients.py`,
`experiments/test_lie_detection.py`, and `experiments/test_svg_optimizer.py`).
Do not mistake those collection failures for a regression in the current game
path.  Fix or isolate them separately if a clean full-suite command is needed.

## Repository state

All of the above work is committed on the `web-ui` branch (also the fork's
`main`), published to `Ruairih/AI_Diplomacy`, with the Windows build attached
to tagged releases.  Saved game artifacts under `results/` are generated
output, intentionally git-ignored, and expected to be large.  No API keys or
private data are committed; secrets load only from an untracked `.env`.
