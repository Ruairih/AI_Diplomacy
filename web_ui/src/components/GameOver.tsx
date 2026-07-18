import { useEffect, useState } from "react";
import { useStore } from "../store";
import { sendStopGame } from "../socket";
import { POWERS } from "../types";
import { powerBright, powerTitle } from "../format";

export function GameOver() {
  const snapshot = useStore((state) => state.snapshot);
  const [dismissed, setDismissed] = useState(false);

  const gameOver = snapshot?.game_over ?? null;

  useEffect(() => {
    setDismissed(false);
  }, [gameOver?.reason, gameOver?.winner]);

  if (!gameOver || snapshot?.status !== "finished" || dismissed) return null;

  const standings = POWERS.map((power) => ({
    power,
    centers: gameOver.centers[power]?.length ?? 0,
  })).sort((a, b) => b.centers - a.centers);

  const reasonLine =
    gameOver.reason === "victory"
      ? "Eighteen supply centres — Europe has a master."
      : gameOver.reason === "max_year"
        ? "The agreed final year has passed; the guns fall silent."
        : "The campaign has concluded.";

  return (
    <div className="gameover" role="dialog" aria-modal="true" aria-label="Campaign result">
      <div className="panel gameover__card">
        <h2 className="gameover__title">
          {gameOver.winner ? `${powerTitle(gameOver.winner)} rules Europe` : "The campaign concludes"}
        </h2>
        <p className="gameover__sub">{reasonLine}</p>
        <div className="gameover__table">
          {standings.map(({ power, centers }) => (
            <div key={power} className="gameover__rowline">
              <span className="dot" style={{ background: powerBright(power) }} />
              <span>{powerTitle(power)}</span>
              <span className="mono">{centers} SC</span>
            </div>
          ))}
        </div>
        <div className="gameover__actions">
          <button className="btn" onClick={() => setDismissed(true)}>
            Review the board
          </button>
          <button className="btn btn--primary" onClick={() => sendStopGame()}>
            New campaign
          </button>
        </div>
      </div>
    </div>
  );
}
