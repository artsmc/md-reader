/**
 * Chunker, batch embedder, and in-memory cosine-similarity store for
 * Ask-Your-Docs (TR.md §5).
 */
import fs from 'node:fs';
import path from 'node:path';

import { embeddingModel } from './inference.js';
import type { Chunk } from './types.js';

/**
 * Directories never descended into. Mirrors server.js's `SKIP_DIRS` exactly
 * (see server.js near the top of the file) so ai-service indexes the same
 * corpus the file tree shows.
 */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.venv', 'venv',
  '__pycache__', '.turbo', '.cache', 'coverage',
]);

const MAX_SECTION_WORDS = 500;
const MIN_CHUNK_WORDS = 20;
const DEFAULT_TOP_K = 5;
const SCORE_THRESHOLD = 0.3;

/** In-memory vector store. Replaced wholesale on each `indexRoot()` call. */
let store: Chunk[] = [];

/**
 * Recursively collects absolute paths of `.md` files under `dirAbs`.
 * Mirrors server.js's `collectMdFiles()`: skips dotfiles/dirs (except
 * `.claude`) and anything in `SKIP_DIRS`.
 */
function collectMdFiles(dirAbs: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.claude') continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectMdFiles(path.join(dirAbs, entry.name), out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(path.join(dirAbs, entry.name));
    }
  }
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/**
 * Splits an oversized section body into parts at blank-line boundaries,
 * greedily packing paragraphs so each part stays under `MAX_SECTION_WORDS`
 * words where possible.
 */
function splitLongSection(body: string): string[] {
  const paragraphs = body.split(/\n\s*\n/);
  const parts: string[] = [];
  let current: string[] = [];
  let currentWords = 0;

  for (const para of paragraphs) {
    const paraWords = wordCount(para);
    if (currentWords > 0 && currentWords + paraWords > MAX_SECTION_WORDS) {
      parts.push(current.join('\n\n'));
      current = [];
      currentWords = 0;
    }
    current.push(para);
    currentWords += paraWords;
  }
  if (current.length) parts.push(current.join('\n\n'));
  return parts;
}

interface RawChunk {
  path: string;
  heading: string;
  text: string;
}

/**
 * Splits markdown `content` on H2/H3 boundaries (`\n## `, `\n### `), further
 * splitting sections over `MAX_SECTION_WORDS` words at blank-line boundaries,
 * prepends `[path] heading:` to each chunk's text, and discards chunks whose
 * body is under `MIN_CHUNK_WORDS` words (TR.md §5). `relPath` is the path
 * recorded on each chunk and used in the prepended label.
 */
export function chunkMarkdown(relPath: string, content: string): RawChunk[] {
  // Split right before any line starting with exactly "## " or "### "
  // (not "#" or "#### "+), keeping the heading line attached to its section.
  const sections = content.split(/\n(?=##[#]? )/);
  const chunks: RawChunk[] = [];

  for (const section of sections) {
    const lines = section.split('\n');
    const headerLine = lines[0];
    const isHeader = /^##[#]? /.test(headerLine);
    const heading = isHeader ? headerLine.replace(/^##[#]?\s*/, '').trim() : '';
    const body = isHeader ? lines.slice(1).join('\n') : section;

    const parts = wordCount(body) > MAX_SECTION_WORDS ? splitLongSection(body) : [body];

    for (const part of parts) {
      const trimmedPart = part.trim();
      if (wordCount(trimmedPart) < MIN_CHUNK_WORDS) continue;
      chunks.push({
        path: relPath,
        heading,
        text: `[${relPath}] ${heading}:\n${trimmedPart}`,
      });
    }
  }

  return chunks;
}

/**
 * Batch-embeds `texts` in a single call and returns one 1024-dim unit
 * vector per input, in the same order (TR.md §5).
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const { embeddings } = await embeddingModel().doEmbed({ values: texts });
  return embeddings;
}

/** Embeds a single query string; convenience wrapper around `embedTexts()`. */
export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text]);
  return vector;
}

/**
 * Recursively indexes all `.md` files under `root`: chunks each file, batch
 * embeds all chunk texts in one call, and replaces the in-memory store.
 * Resolves to nothing; use `chunkCount()` to inspect the resulting corpus
 * size (e.g. to detect an empty corpus per FRD AC-5).
 */
export async function indexRoot(root: string): Promise<void> {
  const files: string[] = [];
  collectMdFiles(root, files);

  const rawChunks: RawChunk[] = [];
  for (const fileAbs of files) {
    let content: string;
    try {
      content = fs.readFileSync(fileAbs, 'utf8');
    } catch {
      continue;
    }
    const relPath = path.relative(root, fileAbs);
    rawChunks.push(...chunkMarkdown(relPath, content));
  }

  if (rawChunks.length === 0) {
    store = [];
    return;
  }

  const vectors = await embedTexts(rawChunks.map((c) => c.text));
  store = rawChunks.map((c, i) => ({ ...c, vector: vectors[i] }));
}

/** Number of chunks currently held in the in-memory store. */
export function chunkCount(): number {
  return store.length;
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/**
 * Returns up to `k` chunks most similar to `queryVector`, sorted descending
 * by score, keeping only scores above `SCORE_THRESHOLD` (TR.md §5). Vectors
 * are unit vectors, so dot product equals cosine similarity.
 */
export function searchChunks(queryVector: number[], k: number = DEFAULT_TOP_K): Chunk[] {
  return store
    .map((chunk) => ({ chunk, score: dot(chunk.vector, queryVector) }))
    .filter((scored) => scored.score > SCORE_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((scored) => scored.chunk);
}
