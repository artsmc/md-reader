/**
 * htmlViewer.ts - Sandboxed iframe viewer for `.html`/`.htm` tabs.
 *
 * HTML files are served raw (via `/raw-html?path=`, see server.js) - unlike
 * `/api/file`, that route is not markdown-restricted and can return
 * arbitrary attacker-controlled JS. Every HTML tab therefore starts fully
 * sandboxed (`allow-same-origin` only, no `allow-scripts`) and a trust
 * banner lets the user opt in to running the file's scripts for the current
 * tab only - the choice is never persisted, so re-opening the same file
 * later defaults back to sandboxed.
 *
 * No imports from other src modules - this is a self-contained leaf, like
 * outlineManager.ts and domHelpers.ts.
 */

const SANDBOXED = 'allow-same-origin';
const SCRIPTS_ENABLED = 'allow-same-origin allow-scripts';

/** Builds the `/raw-html` iframe src for `path`. */
function buildSrc(path: string): string {
  return `/raw-html?path=${encodeURIComponent(path)}`;
}

/** Creates a sandboxed iframe for `path`, appends it to `container`, and returns it. */
export function render(path: string, container: HTMLElement): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.className = 'html-viewer-frame';
  iframe.sandbox.value = SANDBOXED;
  iframe.src = buildSrc(path);
  container.appendChild(iframe);
  return iframe;
}

/**
 * Renders `htmlContent` as a sandboxed iframe using `srcdoc` (no server
 * round-trip). Used exclusively for ad-hoc dropped HTML files that are not
 * under the active root and cannot be served via /raw-html?path=.
 *
 * Sandboxing is identical to render(): "allow-same-origin" only, no scripts.
 * Trust-banner + enable-scripts flow is handled by the caller (app.ts),
 * mirroring how render() is paired with buildTrustBanner()/enableScripts().
 */
export function renderFromContent(
  htmlContent: string,
  container: HTMLElement
): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.className = 'html-viewer-frame';
  iframe.sandbox.value = SANDBOXED;
  iframe.srcdoc = htmlContent;
  container.appendChild(iframe);
  return iframe;
}

/**
 * Recreates `iframe` with scripts enabled and swaps it into the DOM in place.
 *
 * Sandbox attribute changes are not reliably mutable in place across
 * browsers, so this builds a fresh iframe (same src) rather than mutating
 * `iframe.sandbox` directly, and returns the new element for the caller to
 * hold onto.
 */
export function enableScripts(iframe: HTMLIFrameElement): HTMLIFrameElement {
  const replacement = document.createElement('iframe');
  replacement.className = iframe.className;
  replacement.sandbox.value = SCRIPTS_ENABLED;
  replacement.src = iframe.src;
  iframe.replaceWith(replacement);
  return replacement;
}

/** True when `iframe`'s sandbox currently grants `allow-scripts`. */
export function isScriptsEnabled(iframe: HTMLIFrameElement): boolean {
  return iframe.sandbox.contains('allow-scripts');
}

/**
 * Builds the "this file may contain scripts" trust banner.
 *
 * `onEnable` is invoked when the user clicks the enable button; the caller
 * (app.ts) is responsible for calling `enableScripts()`, swapping the
 * iframe reference it holds, and then removing the banner (or calling
 * `hideTrustBanner()`) once scripts are enabled.
 */
export function buildTrustBanner(onEnable: () => void): HTMLElement {
  const banner = document.createElement('div');
  banner.className = 'html-trust-banner';

  const message = document.createElement('span');
  message.className = 'html-trust-banner-text';
  message.textContent = 'This file may contain scripts.';
  banner.appendChild(message);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'html-trust-banner-btn';
  button.textContent = 'Enable scripts';
  button.addEventListener('click', () => onEnable());
  banner.appendChild(button);

  return banner;
}

/** Hides a banner built by `buildTrustBanner()` (call once scripts are enabled). */
export function hideTrustBanner(banner: HTMLElement): void {
  banner.classList.add('hidden');
}

/**
 * Creates a scripts-ENABLED iframe for `path` and appends it to `container`.
 *
 * Used only by presentation mode (see app.ts's `openPresentation()`), never
 * by normal tab viewing. Presenting a file is an explicit, one-off choice to
 * trust it enough to run its own embedded navigation JS (a reveal.js/Marp
 * export is useless full-screen without that JS running) - so, unlike
 * `render()`, this defaults to `allow-scripts` rather than requiring an
 * opt-in click through the trust banner. The choice is still scoped to this
 * one presentation session: exiting and re-entering presentation mode (or
 * just opening the file normally) starts over at sandboxed, same as
 * `render()`.
 */
export function renderForPresentation(path: string, container: HTMLElement): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.className = 'html-viewer-frame html-presentation-frame';
  iframe.sandbox.value = SCRIPTS_ENABLED;
  iframe.src = buildSrc(path);
  container.appendChild(iframe);
  return iframe;
}

/**
 * Builds the plain-language note shown while presenting an HTML file,
 * explaining why scripts are enabled by default in this mode (unlike normal
 * viewing) - see `renderForPresentation()`'s doc comment for the rationale.
 */
export function buildPresentationNote(): HTMLElement {
  const note = document.createElement('div');
  note.className = 'html-presentation-note';
  note.textContent = 'Presenting with scripts enabled - trusted decks like reveal.js/Marp exports need their own JS to navigate.';
  return note;
}
