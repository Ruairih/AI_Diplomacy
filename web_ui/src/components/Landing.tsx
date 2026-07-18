import { useEffect, useState } from "react";
import { useStore } from "../store";
import { fetchRuns, sendNewGame, sendResumeGame } from "../socket";
import { POWERS } from "../types";
import { describePhase, modelLabel, powerBright, powerTitle } from "../format";

const LENGTHS: { label: string; year: number }[] = [
  { label: "Short — to 1905", year: 1905 },
  { label: "Classic — to 1910", year: 1910 },
  { label: "Long — to 1914", year: 1914 },
];

export function Landing() {
  const runs = useStore((state) => state.runs);
  const snapshot = useStore((state) => state.snapshot);

  const [power, setPower] = useState<string>("FRANCE");
  const [models, setModels] = useState("demo:balanced");
  const [rounds, setRounds] = useState(2);
  const [maxYear, setMaxYear] = useState(1910);
  const [runName, setRunName] = useState("");

  useEffect(() => {
    fetchRuns();
  }, [snapshot?.status]);

  const begin = () => {
    sendNewGame({
      power,
      models: models.trim() || "demo:balanced",
      negotiation_rounds: rounds,
      max_year: maxYear,
      run_name: runName.trim() || undefined,
    });
  };

  return (
    <div className="landing">
      <div className="landing__masthead">
        <div className="landing__eyebrow">Europe · 1901 · Seven Powers · One Human</div>
        <h1 className="landing__title">
          AI <em>DIPLOMACY</em>
        </h1>
        <p className="landing__sub">
          Take a seat in the map room. Six rival courts are played by language
          models — negotiate, scheme, and out-order them to eighteen supply
          centres.
        </p>
      </div>

      <div className="landing__grid">
        <section className="panel" aria-label="New campaign">
          <h2 className="rule-label">New campaign</h2>

          <div className="field">
            <label>Play as</label>
            <div className="seals">
              {POWERS.map((name) => (
                <button
                  key={name}
                  className={`seal${power === name ? " seal--on" : ""}`}
                  style={{ ["--seal-color" as string]: powerBright(name) }}
                  onClick={() => setPower(name)}
                  aria-pressed={power === name}
                >
                  <span className="seal__disc" aria-hidden="true" />
                  <span className="seal__name">{powerTitle(name)}</span>
                </button>
              ))}
              <button
                className={`seal seal--observe${power === "" ? " seal--on" : ""}`}
                onClick={() => setPower("")}
                aria-pressed={power === ""}
              >
                <span className="seal__disc" aria-hidden="true" />
                <span className="seal__name">Observe</span>
              </button>
            </div>
          </div>

          <div className="field">
            <label>Opponents</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(
                [
                  ["Demo — instant, scripted", "demo:balanced"],
                  ["Claude Sonnet — smart, no key", "claudecode:sonnet"],
                  ["Claude Opus — deepest, slower", "claudecode:opus"],
                  ["GPT-5.6 — needs API key", "openai-responses:gpt-5.6-luna:low"],
                ] as const
              ).map(([label, value]) => (
                <button
                  key={value}
                  className={`chip${models === value ? " chip--on" : ""}`}
                  style={{ cursor: "pointer" }}
                  onClick={() => setModels(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              className="input mono"
              style={{ fontSize: 13 }}
              value={models}
              onChange={(event) => setModels(event.target.value)}
              spellCheck={false}
            />
            <div className="landing__hint">
              <code>claudecode:*</code> runs through your local Claude Code
              login — real negotiating opponents, no API key, but seasons take
              a minute or two. <code>demo:*</code> is instant and free but
              scripted. <code>openai-responses:…</code> needs{" "}
              <code>OPENAI_API_KEY</code> in <code>.env</code>. Seven
              comma-separated ids assign one model per power.
            </div>
          </div>

          <div className="landing__row">
            <div className="field">
              <label>Negotiation rounds</label>
              <select
                className="input"
                value={rounds}
                onChange={(event) => setRounds(Number(event.target.value))}
              >
                <option value={0}>None — gunboat</option>
                <option value={1}>1 per season</option>
                <option value={2}>2 per season</option>
                <option value={3}>3 per season</option>
              </select>
            </div>
            <div className="field">
              <label>Campaign length</label>
              <select
                className="input"
                value={maxYear}
                onChange={(event) => setMaxYear(Number(event.target.value))}
              >
                {LENGTHS.map((option) => (
                  <option key={option.year} value={option.year}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label>Campaign name (optional)</label>
            <input
              className="input"
              value={runName}
              onChange={(event) => setRunName(event.target.value)}
              placeholder="e.g. first-crack-at-europe"
            />
          </div>

          <button className="btn btn--primary" style={{ padding: "12px", fontSize: 16 }} onClick={begin}>
            {power ? `Begin the campaign as ${powerTitle(power)}` : "Observe the campaign"}
          </button>
        </section>

        <section className="panel" aria-label="Saved campaigns">
          <h2 className="rule-label">Saved campaigns</h2>
          <div className="runlist">
            {runs.length === 0 && (
              <div className="runlist__empty">
                No saved campaigns yet.
                <br />
                Finished or abandoned games appear here, ready to resume.
              </div>
            )}
            {runs.map((run) => (
              <div key={run.run_dir} className="runcard">
                <div className="runcard__top">
                  <span className="runcard__name">{run.run_dir}</span>
                  <button
                    className="btn btn--small"
                    onClick={() => sendResumeGame({ run_dir: run.run_dir })}
                    disabled={Boolean(run.error)}
                  >
                    Resume
                  </button>
                </div>
                <div className="runcard__meta">
                  {run.error ? (
                    <span>{run.error}</span>
                  ) : (
                    <>
                      {run.current_phase && (
                        <span className="chip">{describePhase(run.current_phase).full}</span>
                      )}
                      {run.human_power ? (
                        <span
                          className="chip"
                          style={{ borderColor: powerBright(run.human_power) }}
                        >
                          <span className="dot" style={{ background: powerBright(run.human_power) }} />
                          {powerTitle(run.human_power)}
                        </span>
                      ) : (
                        <span className="chip">AI only</span>
                      )}
                      {run.models && <span className="chip">{modelLabel(run.models)}</span>}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
