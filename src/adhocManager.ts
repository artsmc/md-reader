/**
 * adhocManager.ts - Ad-hoc file drag-and-drop / file-picker ingestion.
 *
 * Standalone leaf module (no src/ imports), mirroring paletteManager.ts /
 * outlineManager.ts: accepts DOM handles + a callback from app.ts instead
 * of reaching into app.ts's dependencies. Owns drag-and-drop wiring, a
 * hidden file-picker <input>, FileReader-based reading of .md/.markdown/
 * .html/.htm files, validation (extension allowlist + size cap), and
 * POSTing to POST /api/adhoc (body { name, fileType, content }; success
 * { id }; error { error }).
 */

const ALLOWED_EXTENSIONS = new Set(['.md', '.markdown', '.html', '.htm']);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ERROR_DISMISS_MS = 3000;

/** File type recognized by the backend's /api/adhoc endpoint. */
type AdhocFileType = 'md' | 'html';

/** Invoked once per file validated, read, and saved successfully. */
export type AdhocFileOpenCallback = (
  id: number,
  filename: string,
  content: string,
  fileType: AdhocFileType,
) => void;

/** A file rejected, oversized, or failed to save, with a human-readable reason. */
interface FailedFile {
  name: string;
  reason: string;
}
interface AdhocSaveResponse {
  id: number;
}
interface AdhocErrorResponse {
  error: string;
}

/** Lowercased extension (including the dot) of `filename`, or '' if none. */
function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot === -1 ? '' : filename.slice(dot).toLowerCase();
}

/** Maps a recognized extension to the fileType the backend expects. */
function fileTypeFor(ext: string): AdhocFileType {
  return ext === '.html' || ext === '.htm' ? 'html' : 'md';
}

/** Reads a File as text; FileReader is event-based, so wrap it in a Promise. */
function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Owns drag-and-drop + file-picker ingestion of ad-hoc .md/.html files. */
export class AdhocManager {
  private readonly fileInput: HTMLInputElement;
  private dragCounter = 0;
  private errorTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly dropTargetEl: HTMLElement,
    private readonly errorEl: HTMLElement,
    private readonly onFileOpen: AdhocFileOpenCallback,
  ) {
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.md,.markdown,.html,.htm';
    this.fileInput.multiple = true;
    this.fileInput.hidden = true;
    this.fileInput.addEventListener('change', () => {
      const { files } = this.fileInput;
      if (files && files.length > 0) void this.processFiles(files);
      this.fileInput.value = '';
    });
    this.wireDragAndDrop();
  }

  /** Calls this.fileInput.click() to open the native file picker. */
  openFilePicker(): void {
    this.fileInput.click();
  }

  /** Returns the hidden <input> so the caller can append it to document.body. */
  getFileInput(): HTMLInputElement {
    return this.fileInput;
  }

  // Drag-enter counter (inc./dec. on dragenter/dragleave, highlight clears
  // only at 0) avoids flicker when the drag passes over a child element.
  private wireDragAndDrop(): void {
    const el = this.dropTargetEl;
    el.addEventListener('dragenter', (e) => {
      e.preventDefault();
      this.dragCounter++;
      el.classList.add('adhoc-drop-zone-active');
    });
    el.addEventListener('dragover', (e) => e.preventDefault()); // required for 'drop' to fire
    el.addEventListener('dragleave', () => {
      this.dragCounter = Math.max(0, this.dragCounter - 1);
      if (this.dragCounter === 0) el.classList.remove('adhoc-drop-zone-active');
    });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragCounter = 0;
      el.classList.remove('adhoc-drop-zone-active');
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) void this.processFiles(files);
    });
  }

  // Rejects unsupported/oversized files client-side; the rest are read via
  // FileReader and POSTed to /api/adhoc. All failures combine into one
  // message shown via errorEl.
  private async processFiles(fileList: FileList): Promise<void> {
    const allowed: File[] = [];
    const failed: FailedFile[] = [];

    for (const file of Array.from(fileList)) {
      const ext = extensionOf(file.name);
      if (!ALLOWED_EXTENSIONS.has(ext)) failed.push({ name: file.name, reason: 'unsupported file type' });
      else if (file.size > MAX_FILE_BYTES) failed.push({ name: file.name, reason: 'file too large (max 10 MB)' });
      else allowed.push(file);
    }

    for (const file of allowed) {
      const fileType = fileTypeFor(extensionOf(file.name));
      try {
        const content = await readFileAsText(file);
        const res = await fetch('/api/adhoc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: file.name, fileType, content }),
        });
        if (res.ok) {
          const data = (await res.json()) as AdhocSaveResponse;
          this.onFileOpen(data.id, file.name, content, fileType);
          continue;
        }
        // Best-effort: fall back to a generic reason if the body isn't JSON.
        const reason = await res.json().then((d: AdhocErrorResponse) => d.error, () => undefined);
        failed.push({ name: file.name, reason: reason ?? 'server error' });
      } catch {
        failed.push({ name: file.name, reason: 'could not read file' });
      }
    }

    if (failed.length > 0) {
      this.showError(failed.map((f) => `${f.name}: ${f.reason}`).join('; '));
    }
  }

  /** Shows a combined error message in errorEl, auto-dismissing after ERROR_DISMISS_MS. */
  private showError(message: string): void {
    if (this.errorTimer) clearTimeout(this.errorTimer);
    this.errorEl.textContent = message;
    this.errorEl.classList.remove('hidden');
    this.errorTimer = setTimeout(() => this.errorEl.classList.add('hidden'), ERROR_DISMISS_MS);
  }
}
