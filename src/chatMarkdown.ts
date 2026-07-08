/**
 * chatMarkdown.ts - Minimal markdown renderer for chat panel answers (Phase 16).
 *
 * Standalone module (zero src imports). Uses an ISOLATED `marked.Marked()` instance,
 * NOT the shared singleton mutated by `rendering.ts`'s `configureMarked()`. So the
 * custom link/image renderer overrides do NOT apply - chat answers render with the
 * default renderer (no `data-doc-link` attrs, no path-relative rewrites). A pre-escape
 * step prevents raw HTML echoed by the LLM from executing as live markup. See TR.md §3.
 */

/**
 * Escapes `<`, `>`, `&` before parsing. `&` MUST be replaced FIRST to avoid
 * double-escaping existing entities. Markdown syntax uses no angle brackets.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Isolated marked instance - default renderer only, no configureMarked() overrides. */
const chatMarked = new marked.Marked();

/** Converts an LLM answer string to safe rendered HTML for assignment to innerHTML. */
export function parseChatMarkdown(raw: string): string {
  if (!raw) return '';
  return chatMarked.parse(escapeHtml(raw)) as string;
}
