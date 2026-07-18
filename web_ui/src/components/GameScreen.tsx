import { useStore } from "../store";
import { TopBar } from "./TopBar";
import { StandingsRail } from "./StandingsRail";
import { MapBoard } from "./MapBoard";
import { PhaseBar } from "./PhaseBar";
import { OrdersPanel } from "./OrdersPanel";
import { DispatchesPanel } from "./DispatchesPanel";
import { JournalPanel } from "./JournalPanel";
import { GameOver } from "./GameOver";

export function GameScreen() {
  const snapshot = useStore((state) => state.snapshot);
  const dockTab = useStore((state) => state.dockTab);
  const setDockTab = useStore((state) => state.setDockTab);
  const unread = useStore((state) => state.unreadDispatches);

  if (!snapshot?.board) {
    return (
      <div className="app">
        <TopBar />
        <div className="veil">
          <span className="display">Convening the powers…</span>
          <span style={{ fontSize: 13 }}>
            Agents are being briefed. With real LLM opponents this can take a minute.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <TopBar />
      <div className="game">
        <StandingsRail />
        <main className="stage">
          <div className="stage__frame">
            <MapBoard />
          </div>
          <PhaseBar />
        </main>
        <section className="dock" aria-label="Workspace">
          <div className="dock__tabs" role="tablist">
            {(
              [
                ["orders", "Orders"],
                ["dispatches", "Dispatches"],
                ["journal", "Journal"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`dock__tab${dockTab === key ? " dock__tab--active" : ""}`}
                onClick={() => setDockTab(key)}
                role="tab"
                aria-selected={dockTab === key}
              >
                {label}
                {key === "dispatches" && unread > 0 && (
                  <span className="dock__badge">{unread > 99 ? "99+" : unread}</span>
                )}
              </button>
            ))}
          </div>
          <div className="dock__body">
            {dockTab === "orders" && <OrdersPanel />}
            {dockTab === "dispatches" && <DispatchesPanel />}
            {dockTab === "journal" && <JournalPanel />}
          </div>
        </section>
      </div>
      <GameOver />
    </div>
  );
}
