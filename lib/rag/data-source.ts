import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { RagConfig, RagSourceConfig } from "./config";
import { resolveDocsDir } from "./config";

/**
 * Data-source abstraction: where the knowledge *content* comes from.
 *
 * Parallels the store abstraction (store.ts) — the ingestion layer depends only
 * on the `DataSource` interface, so the source can be swapped via config: local
 * files today ("file"), an external database or HTTP API later ("mysql" /
 * "rest" / ...).
 */

const DOC_EXTENSIONS = new Set([".md", ".mdx", ".txt"]);

/** A single source document, ready to be chunked and indexed. */
export interface SourceDocument {
  source: string;   // stable key, e.g. "docs/foo.md"
  mtimeMs: number;  // change-detection (file mtime; sources without mtime use -1)
  size: number;     // change-detection (byte size, or text length)
  text: string;     // raw content
}

/** Where knowledge content comes from. */
export interface DataSource {
  /**
   * Load all documents.
   * `null` = source unavailable (skip sync entirely);
   * `[]`  = source present but empty (prune stale chunks).
   */
  load(): Promise<SourceDocument[] | null>;
  /**
   * Optional cheap change-detection snapshot: file metadata only, no content.
   * `null` = "no cheap snapshot" (caller should fall back to `load()`).
   * Keys are store `source` keys; values are mtime+size.
   */
  snapshot?(): Promise<Map<string, { mtimeMs: number; size: number }> | null>;
}

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i).toLowerCase();
}

function sourceKey(cwd: string, filePath: string): string {
  const rel = relative(cwd, filePath);
  return rel && !rel.startsWith("..") ? rel : filePath;
}

function walkFiles(dir: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile() && DOC_EXTENSIONS.has(extOf(entry.name))) {
      out.push(full);
    }
  }
}

/** Collect the doc files under a file or directory path (recursive, filtered). */
function collectFiles(path: string): string[] {
  const files: string[] = [];
  if (existsSync(path)) {
    const st = statSync(path);
    if (st.isDirectory()) {
      walkFiles(path, files);
    } else if (DOC_EXTENSIONS.has(extOf(path))) {
      files.push(path);
    }
  }
  return files;
}

/**
 * Walk a file or directory path and load matching documents (skipping
 * unreadable files). Returns `[]` when the path is missing or matches nothing.
 */
export function loadPathDocuments(cwd: string, path: string): SourceDocument[] {
  const out: SourceDocument[] = [];
  for (const f of collectFiles(path)) {
    try {
      const st = statSync(f);
      out.push({
        source: sourceKey(cwd, f),
        mtimeMs: st.mtimeMs,
        size: st.size,
        text: readFileSync(f, "utf8"),
      });
    } catch {
      // skip unreadable file
    }
  }
  return out;
}

/**
 * Cheap change-detection signature: file metadata only (no content reads).
 * Keys are the same `source` keys used in the store; values are mtime+size.
 */
export function loadPathSignature(cwd: string, path: string): Map<string, { mtimeMs: number; size: number }> {
  const sig = new Map<string, { mtimeMs: number; size: number }>();
  for (const f of collectFiles(path)) {
    try {
      const st = statSync(f);
      sig.set(sourceKey(cwd, f), { mtimeMs: st.mtimeMs, size: st.size });
    } catch {
      // skip unreadable file
    }
  }
  return sig;
}

/** Local-files data source: a docs directory scanned for .md/.mdx/.txt. */
export function createFileDataSource(docsDir: string, cwd: string): DataSource {
  return {
    async load() {
      if (!existsSync(docsDir)) return null;
      return loadPathDocuments(cwd, docsDir);
    },
    async snapshot() {
      if (!existsSync(docsDir)) return null;
      return loadPathSignature(cwd, docsDir);
    },
  };
}

/** REST data source: GETs a JSON array of documents from `url`. */
export function createRestDataSource(config: RagSourceConfig): DataSource {
  return {
    async load() {
      if (!config.url) return null;
      let res: Response;
      try {
        res = await fetch(config.url, { headers: config.headers });
      } catch {
        return null; // network failure — keep the existing index
      }
      if (!res.ok) return null;
      let payload: unknown;
      try {
        payload = await res.json();
      } catch {
        return null;
      }
      return extractDocs(payload, config.field)
        .map((item, i) => toSourceDocument(item, i))
        .filter((d) => d.text.length > 0);
    },
  };
}

/**
 * Pull the document array out of the payload. Without `field` the payload must
 * already be an array; with `field` it is `payload[field]` (e.g. `{ docs: [...] }`).
 * A bare object is treated as a single document.
 */
function extractDocs(payload: unknown, field?: string): unknown[] {
  let target = payload;
  if (field) target = (payload as Record<string, unknown> | null)?.[field];
  if (Array.isArray(target)) return target;
  if (target && typeof target === "object") return [target];
  return [];
}

/**
 * Normalize one API item into a SourceDocument. Accepts:
 *   { id/source/title, text/content, updatedAt/mtimeMs, size }  or a plain string.
 * Missing timestamps become -1 → always re-ingested (safe, always fresh).
 */
function toSourceDocument(item: unknown, index: number): SourceDocument {
  if (typeof item === "string") {
    return { source: `rest:${index}`, mtimeMs: -1, size: item.length, text: item };
  }
  const o = (item ?? {}) as Record<string, unknown>;
  const text = String(o.text ?? o.content ?? "");
  const source = String(o.source ?? o.id ?? o.title ?? `rest:${index}`);
  return {
    source,
    mtimeMs: parseMtime(o.mtimeMs ?? o.updatedAt),
    size: typeof o.size === "number" ? o.size : text.length,
    text,
  };
}

function parseMtime(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return -1;
}

/**
 * Build the configured data source. `provider` selects the implementation;
 * "file" (the default) and "rest" exist today — add another `case` here to
 * plug in a MySQL/Postgres/etc. source without touching the rest of the pipeline.
 */
export function createDataSource(config: RagConfig, cwd: string): DataSource {
  switch (config.source.provider) {
    case "file":
      return createFileDataSource(resolveDocsDir(cwd, config.docsDir), cwd);
    case "rest":
      return createRestDataSource(config.source);
    default:
      throw new Error(`Unsupported RAG data source provider: ${config.source.provider}`);
  }
}
