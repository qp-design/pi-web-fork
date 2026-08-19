import type { EmbeddingFn } from "./embedder";
import { cosineSimilarity } from "./embedder";
import type { Chunk } from "./chunker";
import type { RagStoreLike } from "./store";

export interface SearchResult {
  chunk: Chunk;
  score: number;
  vectorScore: number | null;
  keywordScore: number;
}

function normalizeVector(scores: number[]): number[] {
  if (scores.length === 0) return [];
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  if (max === min) return scores.map(() => 0.5);
  return scores.map((s) => (s - min) / (max - min));
}

/** Sigmoid squash for BM25 ranks (already "lower is better", so we negate). */
function normalizeKeyword(ranks: number[]): number[] {
  return ranks.map((r) => 1 / (1 + Math.exp(r * 0.5)));
}

function jaccard(a: string, b: string): number {
  const tokensA = new Set(a.split(/\s+/).filter(Boolean));
  const tokensB = new Set(b.split(/\s+/).filter(Boolean));
  if (tokensA.size === 0 && tokensB.size === 0) return 1;
  let inter = 0;
  for (const t of tokensA) if (tokensB.has(t)) inter++;
  const union = tokensA.size + tokensB.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** Maximal Marginal Relevance — pick diverse results, penalising near-duplicates. */
function mmrSelect(candidates: SearchResult[], lambda: number, k: number): SearchResult[] {
  if (candidates.length <= k) return candidates;
  const selected: SearchResult[] = [];
  const remaining = [...candidates];

  while (selected.length < k && remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];
      const redundancy = selected.length === 0 ? 0 : Math.max(...selected.map((s) => jaccard(s.chunk.text, c.chunk.text)));
      const mmr = lambda * c.score - (1 - lambda) * redundancy;
      if (mmr > bestScore) {
        bestScore = mmr;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]);
  }
  return selected;
}

/**
 * Hybrid retrieval: dense vector cosine (if embedFn available) fused with FTS5
 * BM25 keyword rank. With no embedFn, degrades to pure keyword (weight 1.0).
 */
export async function hybridSearch(
  store: RagStoreLike,
  embedFn: EmbeddingFn | null,
  query: string,
  topK = 5
): Promise<SearchResult[]> {
  const pool = topK * 4;
  const all = store.getAllChunks();

  if (all.length === 0) return [];

  const keywordHits = store.keywordSearch(query, pool);
  const keywordScore = new Map<string, number>();
  keywordHits.forEach((h) => keywordScore.set(h.id, h.rank));

  let vectorScore = new Map<string, number>();
  if (embedFn) {
    const qv = (await embedFn([query]))[0];
    if (qv && qv.length > 0) {
      const scored = all.map(({ chunk, embedding }) => ({
        id: chunk.id,
        score: cosineSimilarity(qv, embedding),
      }));
      const normalized = normalizeVector(scored.map((s) => s.score));
      scored.forEach((s, i) => vectorScore.set(s.id, normalized[i]));
    }
  }

  const hasVector = vectorScore.size > 0;
  const wVec = hasVector ? 0.7 : 0;
  const wKw = hasVector ? 0.3 : 1.0;

  // Normalize keyword ranks across candidates (BM25 is "lower is better").
  const kwIds = [...keywordScore.keys()];
  const kwNorm = normalizeKeyword(kwIds.map((id) => keywordScore.get(id) ?? 0));
  const kwNormMap = new Map<string, number>();
  kwIds.forEach((id, i) => kwNormMap.set(id, kwNorm[i]));

  const candidates: SearchResult[] = all
    .map(({ chunk }) => {
      const vs = hasVector ? (vectorScore.get(chunk.id) ?? 0) : null;
      const ks = kwNormMap.get(chunk.id) ?? 0;
      const score = hasVector ? wVec * (vs ?? 0) + wKw * ks : ks;
      return {
        chunk,
        score,
        vectorScore: hasVector ? (vs ?? 0) : null,
        keywordScore: kwNormMap.get(chunk.id) ?? 0,
      };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, pool);

  return mmrSelect(candidates, 0.7, topK);
}
