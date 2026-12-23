import type { BimSection } from "./bim.js";
import type { BimSuggestion } from "./bim-suggestions.js";

export const BIM_AI_MAX_CHARS = 24_000;
export type BimEngine = "project" | "codex" | "claude";
export interface BimAiRequest { provider: BimEngine; sections: BimSection[]; confirmation?: string }
export interface BimAiJob {
  type: "nni-bep/1"; provider: "codex" | "claude"; sections: BimSection[]; id: string; expiresAt: number;
}
export type BimAiResponse =
  | { state: "preview"; sections: BimSection[]; engine: string; external: boolean; desktop: boolean; confirmation: string }
  | { state: "job"; job: BimAiJob }
  | { state: "result"; suggestions: BimSuggestion[] };
export interface BimImport { sections: BimSection[]; warnings: string[] }
