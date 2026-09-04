import { createHash } from "node:crypto";
import type { RagEmbeddingConfig } from "./config";

/**
 * Embedding: text -> dense vectors.
 *
 * `EmbeddingFn` is the single interface the rest of the pipeline depends on —
 * store/search/manager only care about `(texts) => Promise<number[][]>`.
 *
 * Unlike the reference design's `createMockEmbedder`, there is no fake-vector
 * fallback: when no `DASHSCOPE_API_KEY` is configured, `resolveEmbedFn` returns
 * `null` and search degrades to keyword-only (FTS5). Producing garbage vectors
 * that silently break semantic search is strictly worse than an honest
 * keyword-only mode.
 */

export type EmbeddingFn = (texts: string[]) => Promise<number[][]>;

export function createDashScopeEmbedder(apiKey: string, model: string, dimensions: number): EmbeddingFn {
  const endpoint = "https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding";
  // DashScope text-embedding-v4 rejects more than 10 texts per request
  // (HTTP 400 InvalidParameter). Batch to stay under that limit.
  const BATCH_SIZE = 10;
  return async (texts: string[]) => {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            input: { texts: batch },
            parameters: { dimension: dimensions },
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`DashScope embedding failed (${res.status}): ${errText.slice(0, 200)}`);
      }
      const json = (await res.json()) as {
        output?: { embeddings?: Array<{ embedding?: number[] }> };
        message?: string;
      };
      const embeddings = json.output?.embeddings;
      if (!embeddings || embeddings.length === 0) {
        throw new Error(`DashScope embedding returned no embeddings: ${json.message ?? "unknown"}`);
      }
      out.push(...embeddings.map((e) => e.embedding ?? []));
    }
    return out;
  };
}

/** Cache embeddings by text within a single run to avoid duplicate calls. */
export function createEmbeddingCache(fn: EmbeddingFn): EmbeddingFn {
  const cache = new Map<string, number[]>();
  return async (texts: string[]) => {
    const missing = texts.map((t, i) => ({ t, i })).filter((x) => !cache.has(x.t));
    if (missing.length > 0) {
      const vectors = await fn(missing.map((x) => x.t));
      missing.forEach((x, j) => cache.set(x.t, vectors[j] ?? []));
    }
    return texts.map((t) => cache.get(t) ?? []);
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function resolveEmbedFn(cfg: RagEmbeddingConfig): EmbeddingFn | null {
  const apiKey = "sk-ws-H.EPDYPDY.2oTM.MEUCIAlb2T4Wp4XqOr4ZTsUc8AOpWKodBkYY0aU1GrhNFNtUAiEA7xeYznWEhukmgG8IYB__tS3YRGoP46MWvf2KcqQa-Jw";
  if (!apiKey) return null;
  return createEmbeddingCache(createDashScopeEmbedder(apiKey, cfg.model, cfg.dimensions));
}

export function hashText(text: string): string {
  return createHash("sha1").update(text).digest("hex");
}
