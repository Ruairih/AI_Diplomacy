// Parse engine order strings so the map can be interactive without knowing
// any rules. The engine's legal-order list is the only authority; this file
// only classifies those strings for display and click-targeting.

export type OrderKind =
  | "hold"
  | "move"
  | "support"
  | "convoy"
  | "retreat"
  | "disband"
  | "build"
  | "waive";

export interface ParsedOrder {
  raw: string;
  kind: OrderKind;
  unitType?: "A" | "F";
  loc: string; // acting unit's location (may include coast)
  dest?: string; // where the acting unit ends up (move/retreat)
  targetLoc?: string; // supported/convoyed unit's location
  targetDest?: string; // supported/convoyed unit's destination
  via?: boolean; // move goes via convoy
}

export function baseProvince(loc: string | undefined): string {
  if (!loc) return "";
  return loc.split("/")[0].toUpperCase();
}

export function parseOrder(raw: string): ParsedOrder {
  const text = raw.trim();
  const upper = text.toUpperCase();
  if (upper === "WAIVE") {
    return { raw, kind: "waive", loc: "" };
  }

  const tokens = upper.split(/\s+/);
  const unitType = tokens[0] === "A" || tokens[0] === "F" ? (tokens[0] as "A" | "F") : undefined;
  const loc = tokens[1] ?? "";
  const verb = tokens[2] ?? "";

  const order: ParsedOrder = { raw, kind: "hold", unitType, loc };

  switch (verb) {
    case "H":
      order.kind = "hold";
      break;
    case "-":
      order.kind = "move";
      order.dest = tokens[tokens.length - 1] === "VIA" ? tokens[tokens.length - 2] : tokens[3];
      order.via = tokens[tokens.length - 1] === "VIA";
      break;
    case "R":
      order.kind = "retreat";
      order.dest = tokens[3];
      break;
    case "D":
      order.kind = "disband";
      break;
    case "B":
      order.kind = "build";
      break;
    case "S": {
      order.kind = "support";
      // A PAR S A MAR  |  A PAR S A MAR - BUR
      const dashIndex = tokens.indexOf("-", 3);
      order.targetLoc = tokens[4] ?? undefined;
      if (dashIndex >= 0) order.targetDest = tokens[dashIndex + 1];
      break;
    }
    case "C": {
      order.kind = "convoy";
      const dashIndex = tokens.indexOf("-", 3);
      order.targetLoc = tokens[4] ?? undefined;
      if (dashIndex >= 0) order.targetDest = tokens[dashIndex + 1];
      break;
    }
    default:
      order.kind = "hold";
  }
  return order;
}

/** Provinces that clicking would plausibly mean for this order. */
export function clickTargets(parsed: ParsedOrder): string[] {
  const targets = new Set<string>();
  if (parsed.kind === "hold" || parsed.kind === "disband" || parsed.kind === "build") {
    targets.add(baseProvince(parsed.loc));
  }
  if (parsed.dest) targets.add(baseProvince(parsed.dest));
  if (parsed.targetLoc) targets.add(baseProvince(parsed.targetLoc));
  if (parsed.targetDest) targets.add(baseProvince(parsed.targetDest));
  return [...targets];
}

export interface OrderChoice {
  raw: string;
  parsed: ParsedOrder;
}

/** All legal choices for a location, parsed once. */
export function choicesFor(possible: Record<string, string[]>, loc: string): OrderChoice[] {
  return (possible[loc] ?? []).map((raw) => ({ raw, parsed: parseOrder(raw) }));
}

/** Given a selected location and a clicked province, the matching orders. */
export function ordersForClick(
  possible: Record<string, string[]>,
  selectedLoc: string,
  clickedProvince: string,
): OrderChoice[] {
  const clicked = baseProvince(clickedProvince);
  return choicesFor(possible, selectedLoc).filter((choice) =>
    clickTargets(choice.parsed).includes(clicked),
  );
}

/** Short human label for a choice list ("→ Burgundy", "support Marseilles → Burgundy"). */
export function describeChoice(
  parsed: ParsedOrder,
  provinceName: (abbr: string) => string,
): string {
  switch (parsed.kind) {
    case "hold":
      return "Hold position";
    case "move":
      return `Move to ${provinceName(parsed.dest ?? "")}${parsed.via ? " (by convoy)" : ""}`;
    case "retreat":
      return `Retreat to ${provinceName(parsed.dest ?? "")}`;
    case "disband":
      return "Disband";
    case "build":
      return `Build ${parsed.unitType === "F" ? "fleet" : "army"}`;
    case "waive":
      return "Waive this build";
    case "support":
      return parsed.targetDest
        ? `Support ${provinceName(parsed.targetLoc ?? "")} → ${provinceName(parsed.targetDest)}`
        : `Support ${provinceName(parsed.targetLoc ?? "")} holding`;
    case "convoy":
      return `Convoy ${provinceName(parsed.targetLoc ?? "")} → ${provinceName(parsed.targetDest ?? "")}`;
    default:
      return parsed.raw;
  }
}

/** Result codes for a unit, prettified. */
export function describeResults(codes: string[] | undefined): { ok: boolean; label: string } {
  const meaningful = (codes ?? []).filter((code) => code && code !== "");
  if (meaningful.length === 0) return { ok: true, label: "succeeded" };
  const labels: Record<string, string> = {
    bounce: "bounced",
    cut: "support cut",
    void: "void",
    dislodged: "dislodged",
    "no convoy": "no convoy",
    disband: "disbanded",
    disrupted: "disrupted",
  };
  return {
    ok: false,
    label: meaningful.map((code) => labels[code] ?? code).join(", "),
  };
}
