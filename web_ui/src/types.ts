// Protocol types mirroring ai_diplomacy/webui (single source of truth: the server).

export type PowerName =
  | "AUSTRIA"
  | "ENGLAND"
  | "FRANCE"
  | "GERMANY"
  | "ITALY"
  | "RUSSIA"
  | "TURKEY";

export const POWERS: PowerName[] = [
  "AUSTRIA",
  "ENGLAND",
  "FRANCE",
  "GERMANY",
  "ITALY",
  "RUSSIA",
  "TURKEY",
];

export interface BoardState {
  phase: string;
  long_phase: string;
  phase_type: "M" | "R" | "A" | string | null;
  year: number | null;
  units: Record<string, string[]>;
  retreats: Record<string, Record<string, string[]>>;
  centers: Record<string, string[]>;
  homes: Record<string, string[]>;
  influence: Record<string, string[]>;
  builds: Record<string, { count: number; homes: string[] }>;
  sc_counts: Record<string, number>;
  unit_counts: Record<string, number>;
  eliminated: string[];
  is_done: boolean;
}

export interface ChatMessage {
  sender: string;
  recipient: string;
  message: string;
  phase: string;
  time_sent: number | null;
  round_index?: number;
}

export interface PhaseResult {
  phase: string;
  orders: Record<string, string[]>;
  submitted_orders: Record<string, string[]>;
  results: Record<string, string[]>;
  board_after: BoardState;
}

export interface HistoryPhase {
  phase: string;
  orders: Record<string, string[]>;
  results: Record<string, string[]>;
  units: Record<string, string[]>;
  centers: Record<string, string[]>;
}

export interface PendingOrders {
  kind: "orders";
  phase: string;
  phase_type: string;
  possible_orders: Record<string, string[]>;
}

export interface PendingMessages {
  kind: "messages";
  phase: string;
  round_index: number;
  max_rounds: number;
  max_messages: number;
}

export type Pending = PendingOrders | PendingMessages | null;

export interface GameOverInfo {
  reason: string;
  winner: string | null;
  centers: Record<string, string[]>;
}

export interface Snapshot {
  status: string;
  human_power: PowerName | null;
  run_dir: string | null;
  settings: { models?: string; negotiation_rounds?: number; max_year?: number };
  power_model_map: Record<string, string>;
  board: BoardState | null;
  messages: ChatMessage[];
  history: HistoryPhase[];
  pending: Pending;
  ai_status: Record<string, string>;
  activity: string | null;
  last_result: PhaseResult | null;
  game_over: GameOverInfo | null;
  error: string | null;
}

export interface SavedRun {
  run_dir: string;
  modified: number;
  phase_count?: number;
  current_phase?: string | null;
  human_power?: string | null;
  models?: string | null;
  max_year?: number;
  num_negotiation_rounds?: number;
  sc_counts?: Record<string, number>;
  error?: string;
}

export interface ProvinceMeta {
  name: string;
  type: string;
  is_supply_center: boolean;
  coords: { unit?: [number, number]; dislodged?: [number, number] };
  adjacent: string[];
}

export interface MapMeta {
  map_name: string;
  viewbox: [number, number, number, number];
  powers: string[];
  victory_centers: number;
  supply_centers: string[];
  home_centers: Record<string, string[]>;
  provinces: Record<string, ProvinceMeta>;
}

export type ServerMessage =
  | { type: "snapshot"; data: Snapshot }
  | { type: "event"; kind: string; data: Record<string, unknown> }
  | { type: "error"; message: string; request_type?: string };

export interface NewGameConfig {
  power: string;
  models: string;
  negotiation_rounds: number;
  max_year: number;
  run_name?: string;
}

export interface ResumeConfig {
  run_dir: string;
  power?: string;
  models?: string;
  negotiation_rounds?: number;
  max_year?: number;
}
