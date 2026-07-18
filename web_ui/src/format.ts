// Naming, colors, and copy shared across the interface.

import type { PowerName } from "./types";

export const POWER_DEEP: Record<PowerName, string> = {
  AUSTRIA: "#B03A48",
  ENGLAND: "#333F8F",
  FRANCE: "#3C7FC0",
  GERMANY: "#5C4A38",
  ITALY: "#3F9159",
  RUSSIA: "#8A4E8E",
  TURKEY: "#A87B22",
};

export const POWER_BRIGHT: Record<PowerName, string> = {
  AUSTRIA: "#D4737E",
  ENGLAND: "#5F6BD6",
  FRANCE: "#3FA6E8",
  GERMANY: "#C29464",
  ITALY: "#3E9E60",
  RUSSIA: "#B577B8",
  TURKEY: "#C89A3C",
};

export const POWER_TITLE: Record<PowerName, string> = {
  AUSTRIA: "Austria-Hungary",
  ENGLAND: "England",
  FRANCE: "France",
  GERMANY: "Germany",
  ITALY: "Italy",
  RUSSIA: "Russia",
  TURKEY: "Turkey",
};

export const POWER_CAPITAL: Record<PowerName, string> = {
  AUSTRIA: "VIENNA",
  ENGLAND: "LONDON",
  FRANCE: "PARIS",
  GERMANY: "BERLIN",
  ITALY: "ROME",
  RUSSIA: "PETROGRAD",
  TURKEY: "CONSTANTINOPLE",
};

export function isPower(name: string | null | undefined): name is PowerName {
  return !!name && name in POWER_TITLE;
}

export function powerDeep(name: string): string {
  return isPower(name) ? POWER_DEEP[name] : "#8B8574";
}

export function powerBright(name: string): string {
  return isPower(name) ? POWER_BRIGHT[name] : "#B5AE97";
}

export function powerTitle(name: string): string {
  return isPower(name) ? POWER_TITLE[name] : name;
}

export function capitalOf(name: string): string {
  return isPower(name) ? POWER_CAPITAL[name] : name;
}

const SEASONS: Record<string, string> = { S: "Spring", F: "Fall", W: "Winter" };
const PHASE_KINDS: Record<string, string> = {
  M: "Orders",
  R: "Retreats",
  A: "Builds",
};

/** "S1901M" -> { season: "Spring", year: 1901, kind: "Orders", title: "Spring 1901" } */
export function describePhase(phase: string | null | undefined): {
  season: string;
  year: string;
  kind: string;
  title: string;
  full: string;
} {
  if (!phase || phase.length < 6) {
    const label = phase === "COMPLETED" ? "Campaign complete" : (phase ?? "—");
    return { season: "", year: "", kind: "", title: label, full: label };
  }
  const season = SEASONS[phase[0]] ?? phase[0];
  const year = phase.slice(1, 5);
  const kind = PHASE_KINDS[phase[phase.length - 1]] ?? "";
  const title = `${season} ${year}`;
  return { season, year, kind, title, full: kind ? `${title} · ${kind}` : title };
}

export function modelLabel(modelId: string | undefined | null): string {
  if (!modelId) return "—";
  if (modelId === "human") return "You";
  if (modelId.startsWith("demo:")) return `Demo AI (${modelId.split(":")[1] || "balanced"})`;
  const parts = modelId.split(":");
  return parts.length > 1 ? parts.slice(1).join(":") : modelId;
}

export function formatClock(timestamp: number | null): string {
  if (!timestamp) return "";
  const date = new Date(timestamp / 1000); // engine stamps microseconds
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
