import { useStore } from "../store";
import { sendStopGame } from "../socket";
import { describePhase, powerBright, powerTitle } from "../format";

export function TopBar() {
  const snapshot = useStore((state) => state.snapshot);
  const connected = useStore((state) => state.connected);

  const board = snapshot?.board;
  const phase = describePhase(board?.phase);
  const humanPower = snapshot?.human_power ?? null;

  const activity = deriveActivity();

  function deriveActivity(): string {
    if (!snapshot) return "";
    if (snapshot.status === "starting") return "Convening the powers…";
    if (snapshot.pending?.kind === "orders") return "Your orders are awaited.";
    if (snapshot.pending?.kind === "messages") return "The wire is open — compose your dispatches.";
    if (snapshot.activity) return snapshot.activity + "…";
    const thinking = Object.entries(snapshot.ai_status ?? {}).filter(([, s]) => s === "thinking");
    if (thinking.length > 0) {
      return thinking.length === 1
        ? `${powerTitle(thinking[0][0])} is writing orders…`
        : `${thinking.length} powers are writing orders…`;
    }
    if (snapshot.status === "finished") return "Campaign complete.";
    return "";
  }

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <span className="topbar__title">AI DIPLOMACY</span>
        {snapshot?.run_dir && <span className="topbar__run">{snapshot.run_dir}</span>}
      </div>
      <div className="topbar__center">
        {board && (
          <span className="topbar__phase">
            {phase.title} <em>· {phase.kind || "—"}</em>
          </span>
        )}
        {activity && <span className="topbar__activity">{activity}</span>}
      </div>
      <div className="topbar__right">
        {humanPower ? (
          <span className="chip" style={{ borderColor: powerBright(humanPower) }}>
            <span className="dot" style={{ background: powerBright(humanPower) }} />
            {powerTitle(humanPower)}
          </span>
        ) : (
          snapshot?.board && <span className="chip">Observing</span>
        )}
        <span
          className={`lamp${connected ? "" : " lamp--off"}`}
          title={connected ? "Connected" : "Reconnecting…"}
          role="status"
          aria-label={connected ? "Connected" : "Reconnecting"}
        />
        <button
          className="btn btn--ghost btn--small"
          onClick={() => {
            if (window.confirm("Leave this campaign? The game is saved and can be resumed from the start screen.")) {
              sendStopGame();
            }
          }}
        >
          Leave campaign
        </button>
      </div>
    </header>
  );
}
