import { useStore } from "../store";
import { POWERS } from "../types";
import { modelLabel, powerBright, powerTitle } from "../format";

export function StandingsRail() {
  const snapshot = useStore((state) => state.snapshot);
  const mapMeta = useStore((state) => state.mapMeta);
  if (!snapshot?.board) return <aside className="standings" />;

  const { board, human_power, power_model_map, ai_status } = snapshot;
  const victory = mapMeta?.victory_centers ?? 18;

  return (
    <aside className="standings" aria-label="Standings">
      <h2 className="rule-label">The Powers</h2>
      {POWERS.map((power) => {
        const centers = board.sc_counts[power] ?? 0;
        const units = board.unit_counts[power] ?? 0;
        const eliminated = board.eliminated.includes(power);
        const you = human_power === power;
        const status = ai_status[power];
        return (
          <div
            key={power}
            className={`plaque${you ? " plaque--you" : ""}${eliminated ? " plaque--dead" : ""}`}
            style={{ ["--plaque-color" as string]: powerBright(power) }}
          >
            <div className="plaque__head">
              <span className="plaque__name">{powerTitle(power)}</span>
              <span className="plaque__sc" title={`${centers} supply centres`}>
                {centers}
              </span>
            </div>
            <div className="plaque__meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (centers / victory) * 100)}%` }} />
            </div>
            <div className="plaque__model">
              {you ? "You" : modelLabel(power_model_map[power])}
              {" · "}
              {units} unit{units === 1 ? "" : "s"}
            </div>
            <div className="plaque__status">
              {eliminated ? (
                <span>Eliminated</span>
              ) : status === "thinking" ? (
                <>
                  <span className="thinking" aria-hidden="true" />
                  <span>writing orders…</span>
                </>
              ) : status === "done" ? (
                <span>orders in</span>
              ) : null}
            </div>
          </div>
        );
      })}
      <div className="standings__foot">
        First to {victory} supply centres rules Europe.
      </div>
    </aside>
  );
}
