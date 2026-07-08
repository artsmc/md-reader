import fs from 'node:fs';
import path from 'node:path';

export interface HeadingNode {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  children: HeadingNode[];
}

export interface FileEntry {
  path: string;
  headings: HeadingNode[];
}

export const MAX_OUTLINE_DEPTH = 2;

export const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.venv', 'venv',
  '__pycache__', '.turbo', '.cache', 'coverage',
]);

export function collectMdFiles(dirAbs: string, out: string[]): void {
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

export function parseHeadings(content: string): HeadingNode[] {
  const root: HeadingNode[] = [];
  const stack: HeadingNode[] = [];
  for (const line of content.split('\n')) {
    const m = /^(#{1,6}) (.+)/.exec(line);
    if (!m) continue;
    const level = m[1].length as 1 | 2 | 3 | 4 | 5 | 6;
    const node: HeadingNode = { level, text: m[2].trim(), children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
    (stack.length === 0 ? root : stack[stack.length - 1].children).push(node);
    stack.push(node);
  }
  return root;
}

export function buildTree(root: string): FileEntry[] {
  const files: string[] = [];
  collectMdFiles(root, files);
  return files.map((abs) => {
    let content = '';
    try { content = fs.readFileSync(abs, 'utf8'); } catch { /* unreadable — empty headings */ }
    return { path: path.relative(root, abs), headings: parseHeadings(content) };
  });
}

function renderNodes(nodes: HeadingNode[], maxLevel: number, depth: number, out: string[]): void {
  for (const node of nodes) {
    if (node.level > maxLevel) continue;
    out.push('  '.repeat(depth) + '#'.repeat(node.level) + ' ' + node.text);
    renderNodes(node.children, maxLevel, depth + 1, out);
  }
}

export function renderTreeAsText(entries: FileEntry[], maxLevel = MAX_OUTLINE_DEPTH): string {
  const lines: string[] = [];
  for (const entry of entries) {
    lines.push(entry.path);
    renderNodes(entry.headings, maxLevel, 1, lines);
  }
  return lines.join('\n');
}
