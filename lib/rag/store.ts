import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Chunk } from "./chunker";
import type { RagStoreConfig } from "./config";

/**
 * Persistent chunk store backed by SQLite + FTS5.
 *
 * This replaces the reference design's in-memory VectorStore (缺陷 #2): chunks,
 * their vectors, and per-source metadata survive process restarts, and the
 * FTS5 `bm25()` rank doubles as the keyword-retrieval path (no hand-rolled
 * TF-IDF). `trigram` tokenization matches CJK substrings well; where the build
 * of SQLite lacks it, we fall back to `unicode61`.
 */

export interface SourceStat {
  source: string;
  mtimeMs: number;
  size: number;
}

export interface KeywordHit {
  id: string;
  source: string;
  index: number;
  text: string;
  tokenEstimate: number;
  rank: number;
}

/**
 * Storage backend contract. The rest of the pipeline (manager, search,
 * extension) depends only on this interface, so the backing store is swappable
 * via config: SQLite today, a third-party vector DB later (OpenSearch, Milvus,
 * Pinecone, ...).
 */
export interface RagStoreLike {
  upsertChunk(chunk: Chunk, embedding: number[]): void;
  deleteChunksBySource(source: string): void;
  getChunkCount(): number;
  listSources(): SourceStat[];
  listStoredSources(): string[];
  getSourceStat(source: string): SourceStat | undefined;
  upsertSource(source: string, mtimeMs: number, size: number): void;
  getAllChunks(): Array<{ chunk: Chunk; embedding: number[] }>;
  keywordSearch(query: string, k: number): KeywordHit[];
  close(): void;
}

export class RagStore implements RagStoreLike {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.createSchema();
  }

  private createSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chunks(
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        text TEXT NOT NULL,
        token_estimate INTEGER NOT NULL,
        embedding TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source);
      CREATE TABLE IF NOT EXISTS sources(
        source TEXT PRIMARY KEY,
        mtime_ms INTEGER NOT NULL,
        size INTEGER NOT NULL
      );
    `);
    // FTS5 virtual table — try trigram (best for CJK), fall back to unicode61.
    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
          id UNINDEXED, text, source UNINDEXED, tokenize='trigram'
        );
      `);
    } catch {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
          id UNINDEXED, text, source UNINDEXED, tokenize='unicode61'
        );
      `);
    }
  }

  upsertChunk(chunk: Chunk, embedding: number[]): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO chunks(id, source, chunk_index, text, token_estimate, embedding, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           source=excluded.source,
           chunk_index=excluded.chunk_index,
           text=excluded.text,
           token_estimate=excluded.token_estimate,
           embedding=excluded.embedding,
           updated_at=excluded.updated_at`
      )
      .run(chunk.id, chunk.source, chunk.index, chunk.text, chunk.tokenEstimate, JSON.stringify(embedding), now);
    // FTS5 virtual tables don't support UPSERT/ON CONFLICT — delete then insert.
    this.db.prepare(`DELETE FROM chunks_fts WHERE id = ?`).run(chunk.id);
    this.db.prepare(`INSERT INTO chunks_fts(id, text, source) VALUES(?, ?, ?)`).run(chunk.id, chunk.text, chunk.source);
  }

  deleteChunksBySource(source: string): void {
    const ids = this.db.prepare(`SELECT id FROM chunks WHERE source = ?`).all(source) as Array<{ id: string }>;
    for (const { id } of ids) {
      this.db.prepare(`DELETE FROM chunks_fts WHERE id = ?`).run(id);
    }
    this.db.prepare(`DELETE FROM chunks WHERE source = ?`).run(source);
    this.db.prepare(`DELETE FROM sources WHERE source = ?`).run(source);
  }

  getChunkCount(): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM chunks`).get() as { n: number };
    return row.n;
  }

  listSources(): SourceStat[] {
    return (this.db.prepare(`SELECT source, mtime_ms AS mtimeMs, size FROM sources ORDER BY source`).all() as Array<{
      source: string;
      mtimeMs: number;
      size: number;
    }>).map((r) => ({ source: r.source, mtimeMs: r.mtimeMs, size: r.size }));
  }

  listStoredSources(): string[] {
    return (
      this.db.prepare(`SELECT DISTINCT source FROM chunks ORDER BY source`).all() as Array<{ source: string }>
    ).map((r) => r.source);
  }

  getSourceStat(source: string): SourceStat | undefined {
    const row = this.db.prepare(`SELECT source, mtime_ms AS mtimeMs, size FROM sources WHERE source = ?`).get(source) as
      | { source: string; mtimeMs: number; size: number }
      | undefined;
    return row ? { source: row.source, mtimeMs: row.mtimeMs, size: row.size } : undefined;
  }

  upsertSource(source: string, mtimeMs: number, size: number): void {
    this.db
      .prepare(`INSERT INTO sources(source, mtime_ms, size) VALUES(?, ?, ?) ON CONFLICT(source) DO UPDATE SET mtime_ms=excluded.mtime_ms, size=excluded.size`)
      .run(source, mtimeMs, size);
  }

  getAllChunks(): Array<{ chunk: Chunk; embedding: number[] }> {
    const rows = this.db.prepare(`SELECT id, source, chunk_index, text, token_estimate, embedding FROM chunks`).all() as Array<{
      id: string;
      source: string;
      chunk_index: number;
      text: string;
      token_estimate: number;
      embedding: string;
    }>;
    return rows.map((r) => {
      let embedding: number[] = [];
      try {
        const parsed = JSON.parse(r.embedding);
        if (Array.isArray(parsed)) embedding = parsed;
      } catch {
        // keep []
      }
      return {
        chunk: {
          id: r.id,
          source: r.source,
          index: r.chunk_index,
          text: r.text,
          tokenEstimate: r.token_estimate,
        },
        embedding,
      };
    });
  }

  keywordSearch(query: string, k: number): KeywordHit[] {
    const q = query.trim();
    if (!q) return [];

    // FTS5 trigram requires >=3 chars; shorter queries fall back to LIKE.
    if (q.length < 3) {
      const like = `%${q}%`;
      return (
        this.db
          .prepare(
            `SELECT id, source, chunk_index AS "index", text, token_estimate AS tokenEstimate, 0.0 AS rank
             FROM chunks WHERE text LIKE ? ORDER BY length(text) LIMIT ?`
          )
          .all(like, k) as unknown as KeywordHit[]
      ).map((r) => ({ ...r, rank: r.rank as number }));
    }

    const escaped = q.replace(/"/g, '""');
    try {
      return this.db
        .prepare(
          `SELECT c.id, c.source, c.chunk_index AS "index", c.text, c.token_estimate AS tokenEstimate,
                  bm25(chunks_fts) AS rank
           FROM chunks_fts
           JOIN chunks c ON c.id = chunks_fts.id
           WHERE chunks_fts MATCH ?
           ORDER BY rank
           LIMIT ?`
        )
        .all(`"${escaped}"`, k) as unknown as KeywordHit[];
    } catch {
      // MATCH parse failure (e.g. malformed query) — degrade to LIKE.
      const like = `%${q}%`;
      return (
        this.db
          .prepare(
            `SELECT id, source, chunk_index AS "index", text, token_estimate AS tokenEstimate, 0.0 AS rank
             FROM chunks WHERE text LIKE ? ORDER BY length(text) LIMIT ?`
          )
          .all(like, k) as unknown as KeywordHit[]
      );
    }
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Build the configured store backend. `provider` selects the implementation;
 * "sqlite" (the default) is the only one today — add another `case` here to
 * plug in a third-party backend without touching the rest of the pipeline.
 */
export function createStore(config: RagStoreConfig, cwd: string): RagStoreLike {
  switch (config.provider) {
    case "sqlite":
      return new RagStore(join(cwd, ".pi", "rag.db"));
    default:
      throw new Error(`Unsupported RAG store provider: ${config.provider}`);
  }
}
