/**
 * suggestPresets.ts - Preset instruction data for the AI action menu.
 * Pure data, zero imports (leaf module, like state.ts). Split out of
 * suggestMenu.ts when the Copy Markdown row moved into the menu, to keep
 * that module focused on DOM/positioning (~150-line SRP guidance).
 */

/** Whether a suggestion replaces the selection in place, or is inserted after it (Phase 22). */
export type SuggestMode = "replace" | "continue";

/** Preset instructions + insertion mode, keyed by each button's data-action (TR.md §5, Phase 22 TR.md §3.1). */
export const PRESETS: Record<string, { instruction: string; mode: SuggestMode }> = {
  continue: {
    instruction:
      "Continue writing from where this text ends. Write 1–3 more sentences in the same voice, tone, and style, picking up naturally where the selection leaves off. Output ONLY the new continuation — do not repeat or rephrase any part of the original text.",
    mode: "continue",
  },
  rewrite: { instruction: "Rewrite this for clarity and flow.", mode: "replace" },
  grammar: {
    instruction:
      "Fix grammar, spelling, and punctuation only. Do not change meaning, tone, or structure — make the minimum changes needed.",
    mode: "replace",
  },
  shorter: { instruction: "Condense this text. Preserve all key meaning but use fewer words.", mode: "replace" },
  descriptive: {
    instruction: "Make this more vivid and specific. Add concrete sensory or contextual detail.",
    mode: "replace",
  },
  detailed: { instruction: "Expand this with more thorough explanation and supporting context.", mode: "replace" },
  friendly: { instruction: "Rewrite in a casual, warm, and approachable tone.", mode: "replace" },
  professional: { instruction: "Rewrite in a formal, polished, and professional tone.", mode: "replace" },
};

/** Ordered menu sections as [actionKey, label] pairs; null label = ungrouped. */
export const SECTIONS: { label: string | null; items: [string, string][] }[] = [
  {
    label: null,
    items: [
      ["continue", "Continue writing"],
      ["rewrite", "Rewrite"],
      ["grammar", "Check grammar"],
    ],
  },
  {
    label: "MAKE IT",
    items: [
      ["shorter", "Shorter"],
      ["descriptive", "Descriptive"],
      ["detailed", "Detailed"],
    ],
  },
  {
    label: "CHANGE TONE TO",
    items: [
      ["friendly", "Friendly"],
      ["professional", "Professional"],
    ],
  },
];
