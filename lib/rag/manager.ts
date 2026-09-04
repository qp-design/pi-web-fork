import { isAbsolute, resolve } from "node:path";
import type { RagConfig } from "./config";
import { loadRagConfig } from "./config";
import type { EmbeddingFn } from "./embedder";
import { resolveEmbedFn } from "./embedder";
import { chunkDocument } from "./chunker";
import { createStore } from "./store";
import type { RagStoreLike } from "./store";
import type { SearchResult } from "./search";
import { hybridSearch } from "./search";
import { createDataSource, loadPathDocuments } from "./data-source";
import type { SourceDocument } from "./data-source";

interface RagContext {
  store: RagStoreLike;
  config: RagConfig;
  embedFn: EmbeddingFn | null;
}

export interface IngestSummary {
  imported: number;
  removed: number;
  total: number;
}

/**
 * Per-cwd orchestration. A module-level cache keyed by `cwd` ensures each
 * project's SQLite store is opened (and its docs imported) at most once per
 * process, even when many sessions share the same cwd.
 */
const contextCache = new Map<string, Promise<RagContext | null>>();

async function importFiles(
  ctx: RagContext,
  documents: SourceDocument[],
  opts?: { prune?: boolean }
): Promise<IngestSummary> {
  const current = new Map<string, { mtimeMs: number; size: number }>();
  for (const d of documents) {
    current.set(d.source, { mtimeMs: d.mtimeMs, size: d.size });
  }

  let imported = 0;

  for (const doc of documents) {
    const prior = ctx.store.getSourceStat(doc.source);
    if (prior && prior.mtimeMs === doc.mtimeMs && prior.size === doc.size) continue;

    const chunks = chunkDocument(doc.source, doc.text, ctx.config.chunkChars);
    let embeddings: number[][] = [];
    if (ctx.embedFn && chunks.length > 0) {
      try {
        embeddings = await ctx.embedFn(chunks.map((c) => c.text));
      } catch (err) {
        // Embedding unavailable (network/key error) — degrade to keyword-only
        // for this file instead of failing the whole import.
        console.warn(
          `[rag] embedding failed for ${doc.source}, degrading to keyword-only:`,
          err instanceof Error ? err.message : err
        );
        embeddings = [];
      }
    }

    for (let i = 0; i < chunks.length; i++) {
      ctx.store.upsertChunk(chunks[i], embeddings[i] ?? []);
    }
    ctx.store.upsertSource(doc.source, doc.mtimeMs, doc.size);
    imported += chunks.length;
  }

  // Remove chunks for sources that no longer exist on disk. Only valid for a
  // full-directory sync (the complete source set): a targeted ingest of a single
  // file or subdirectory must not prune unrelated sources.
  let removed = 0;
  if (opts?.prune) {
    for (const stored of ctx.store.listStoredSources()) {
      if (!current.has(stored)) {
        removed += 1;
        ctx.store.deleteChunksBySource(stored);
      }
    }
  }

  return { imported, removed, total: ctx.store.getChunkCount() };
}

export class RagManager {
  async ensureContext(cwd: string, agentDir: string): Promise<RagContext | null> {
    let cached = contextCache.get(cwd);
    if (!cached) {
      cached = this.buildContext(cwd, agentDir).catch((err) => {
        console.warn(`[rag] failed to initialise knowledge base for ${cwd}:`, err);
        return null;
      });
      contextCache.set(cwd, cached);
    }
    return cached;
  }

  private async buildContext(cwd: string, agentDir: string): Promise<RagContext | null> {
    const config = loadRagConfig(cwd, agentDir);
    if (!config.enabled) return null;

    const store = createStore(config.store, cwd);
    const embedFn = resolveEmbedFn(config.embedding);
    const ctx: RagContext = { store, config, embedFn };

    await this.ingestSource(ctx, cwd);
    return ctx;
  }

  private async ingestSource(ctx: RagContext, cwd: string): Promise<void> {
    const source = createDataSource(ctx.config, cwd);

    // Cheap change detection: if the source exposes a metadata-only snapshot and
    // it matches the store, skip the full load (avoids re-reading file contents
    // and re-embedding when nothing changed).
    if (source.snapshot) {
      const snap = await source.snapshot();
      if (snap !== null && this.signatureMatches(ctx.store, snap)) return;
    }

    const documents = await source.load();
    if (documents === null) return;
    await importFiles(ctx, documents, { prune: true });
  }

  private signatureMatches(store: RagStoreLike, snap: Map<string, { mtimeMs: number; size: number }>): boolean {
    const stored = store.listSources();
    if (stored.length !== snap.size) return false;
    for (const s of stored) {
      const cur = snap.get(s.source);
      if (!cur || cur.mtimeMs !== s.mtimeMs || cur.size !== s.size) return false;
    }
    return true;
  }

  /**
   * Ensure the context exists AND run an incremental sync of the configured docs
   * dir. Cheap (metadata-only) when nothing changed. Called at agent start and
   * before search so newly added/removed docs are picked up automatically.
   */
  async sync(cwd: string, agentDir: string): Promise<RagContext | null> {
    const ctx = await this.ensureContext(cwd, agentDir);
    if (!ctx) return null;
    await this.ingestSource(ctx, cwd);
    return ctx;
  }

  async search(cwd: string, agentDir: string, query: string, topK = 5): Promise<SearchResult[]> {
    const config = loadRagConfig(cwd, agentDir);
    if (!config.enabled) return [];
    return hybridSearch(config.search, query, topK);
  }

  async ingestPath(cwd: string, agentDir: string, path: string): Promise<IngestSummary> {
    const ctx = await this.ensureContext(cwd, agentDir);
    if (!ctx) return { imported: 0, removed: 0, total: 0 };

    const abs = isAbsolute(path) ? path : resolve(cwd, path);
    const documents = loadPathDocuments(cwd, abs);
    if (documents.length === 0) {
      return { imported: 0, removed: 0, total: ctx.store.getChunkCount() };
    }
    return importFiles(ctx, documents);
  }
}

export const ragManager = new RagManager();
