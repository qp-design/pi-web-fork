import { existsSync, readFileSync } from "node:fs";
import { join, isAbsolute, resolve } from "node:path";

/**
 * Knowledge-base configuration.
 *
 * Loaded from three sources, merged in increasing precedence:
 *   1. `~/.pi/agent/rag.json` (global defaults)
 *   2. `<cwd>/.pi/rag.json`   (project overrides)
 *   3. environment variables  (`RAG_ENABLED` / `RAG_DOCS_DIR` / `RAG_TOP_K` / `RAG_CHUNK_CHARS`)
 *
 * This fixes the "dead config" issue from the reference design: `enabled` and
 * `docsDir` were defined but never read.
 */

export interface RagEmbeddingConfig {
  provider: string;
  model: string;
  dimensions: number;
}

/** Backend selection for the chunk store. Add fields here as backends land. */
export interface RagStoreConfig {
  provider: string;
}

/** Where knowledge content comes from. Add fields here as sources land. */
export interface RagSourceConfig {
  provider: string;
  /** rest: GET endpoint returning a JSON array of documents. */
  url?: string;
  /** rest: optional request headers (e.g. Authorization). */
  headers?: Record<string, string>;
  /** rest: optional key into a wrapped object, e.g. "docs" for { docs: [...] }. */
  field?: string;
}

export interface RagConfig {
  enabled: boolean;
  docsDir: string;
  topK: number;
  chunkChars: number;
  embedding: RagEmbeddingConfig;
  store: RagStoreConfig;
  source: RagSourceConfig;
}

const DEFAULTS: RagConfig = {
  enabled: true,
  docsDir: "docs",
  topK: 5,
  chunkChars: 1024,
  embedding: {
    provider: "dashscope",
    model: "qwen3.7-text-embedding",
    dimensions: 1024,
  },
  store: {
    provider: "sqlite",
  },
  source: {
    provider: "file",
  },
};

function readJson(path: string): Record<string, unknown> | null {
  try {
    if (!existsSync(path)) return null;
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toBool(v: unknown): boolean | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase();
  if (["1", "true", "yes", "on"].includes(s)) return true;
  if (["0", "false", "no", "off"].includes(s)) return false;
  return undefined;
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function loadRagConfig(cwd: string, agentDir: string): RagConfig {
  const global = readJson(join(agentDir, "rag.json"));
  const project = readJson(join(cwd, ".pi", "rag.json"));

  const cfg: RagConfig = {
    ...DEFAULTS,
    embedding: { ...DEFAULTS.embedding },
    store: { ...DEFAULTS.store },
    source: { ...DEFAULTS.source },
  };

  for (const layer of [global, project]) {
    if (!layer) continue;
    const enabled = toBool(layer.enabled);
    if (enabled !== undefined) cfg.enabled = enabled;
    if (typeof layer.docsDir === "string" && layer.docsDir) cfg.docsDir = layer.docsDir;
    const topK = toNumber(layer.topK);
    if (topK !== undefined) cfg.topK = topK;
    const chunkChars = toNumber(layer.chunkChars);
    if (chunkChars !== undefined) cfg.chunkChars = chunkChars;
    if (layer.embedding && typeof layer.embedding === "object") {
      const e = layer.embedding as Record<string, unknown>;
      if (typeof e.provider === "string" && e.provider) cfg.embedding.provider = e.provider;
      if (typeof e.model === "string" && e.model) cfg.embedding.model = e.model;
      const dimensions = toNumber(e.dimensions);
      if (dimensions !== undefined) cfg.embedding.dimensions = dimensions;
    }
    if (layer.store && typeof layer.store === "object") {
      const s = layer.store as Record<string, unknown>;
      if (typeof s.provider === "string" && s.provider) cfg.store.provider = s.provider;
    }
    if (layer.source && typeof layer.source === "object") {
      const s = layer.source as Record<string, unknown>;
      if (typeof s.provider === "string" && s.provider) cfg.source.provider = s.provider;
      if (typeof s.url === "string" && s.url) cfg.source.url = s.url;
      if (typeof s.field === "string" && s.field) cfg.source.field = s.field;
      if (s.headers && typeof s.headers === "object") cfg.source.headers = s.headers as Record<string, string>;
    }
  }

  const envEnabled = toBool(process.env.RAG_ENABLED);
  if (envEnabled !== undefined) cfg.enabled = envEnabled;
  if (process.env.RAG_DOCS_DIR) cfg.docsDir = process.env.RAG_DOCS_DIR;
  const envTopK = toNumber(process.env.RAG_TOP_K);
  if (envTopK !== undefined) cfg.topK = envTopK;
  const envChunkChars = toNumber(process.env.RAG_CHUNK_CHARS);
  if (envChunkChars !== undefined) cfg.chunkChars = envChunkChars;

  return cfg;
}

export function resolveDocsDir(cwd: string, docsDir: string): string {
  return isAbsolute(docsDir) ? docsDir : resolve(cwd, docsDir);
}
