import { useStore } from "../store";
import { describePhase } from "../format";

export function PhaseBar() {
  const snapshot = useStore((state) => state.snapshot);
  const viewPhase = useStore((state) => state.viewPhase);
  const setViewPhase = useStore((state) => state.setViewPhase);

  const history = snapshot?.history ?? [];
  const live = snapshot?.board ? describePhase(snapshot.board.phase) : null;

  const phases = history.map((entry) => entry.phase);
  const currentIndex = viewPhase ? phases.indexOf(viewPhase) : phases.length;

  const step = (delta: number) => {
    const index = currentIndex + delta;
    if (index >= phases.length) setViewPhase(null);
    else if (index >= 0) setViewPhase(phases[index]);
  };

  return (
    <div className="phasebar">
      {live && (
        <span className="phasebar__title">
          {live.title} <em>· {live.kind || "concluded"}</em>
        </span>
      )}
      <div className="phasebar__spacer" />
      {phases.length > 0 && (
        <>
          <span className="rule-label" style={{ gap: 6 }}>
            Ledger
          </span>
          <button
            className="btn btn--small"
            onClick={() => step(-1)}
            disabled={currentIndex <= 0}
            aria-label="Earlier phase"
          >
            ◂
          </button>
          <select
            className="input"
            style={{ padding: "4px 8px", fontSize: 13 }}
            value={viewPhase ?? "live"}
            onChange={(event) =>
              setViewPhase(event.target.value === "live" ? null : event.target.value)
            }
            aria-label="Review a past phase"
          >
            <option value="live">Live board</option>
            {[...phases].reverse().map((phase) => (
              <option key={phase} value={phase}>
                {describePhase(phase).full}
              </option>
            ))}
          </select>
          <button
            className="btn btn--small"
            onClick={() => step(1)}
            disabled={currentIndex >= phases.length}
            aria-label="Later phase"
          >
            ▸
          </button>
        </>
      )}
    </div>
  );
}
