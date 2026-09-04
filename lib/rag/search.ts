import { createHash } from "node:crypto";
import type { Chunk } from "./chunker";
import type { RagSearchConfig } from "./config";

export interface SearchResult {
  chunk: Chunk;
  score: number;
  vectorScore: number | null;
  keywordScore: number;
}

/**
 * Remote hybrid retrieval against the agentBase knowledge-base API.
 *
 * Two endpoints are fused, mirroring the old local design (vector + keyword):
 *   - keywordSearch.json   → keyword ranking (returns FILE objects)
 *   - searchFilePhase.json → dense-vector similarity (returns PHASE objects)
 * Both return the same envelope: `{ list: [...], pageTools, total }`.
 *
 * The two endpoints return different shapes: `searchFilePhase.json` yields
 * text chunks (`content` + `score`), while `keywordSearch.json` yields file
 * metadata with no body text or score. The keyword path therefore contributes
 * document-level hits only — see `vectorToChunk` / `keywordToChunk` below.
 */

// ---- field mapping (confirmed against the live API, 2026-09) ----
// keywordSearch.json   → list of FILE objects (no content/score):
//   { filenameKeywordIkPinyin, link.fullpathName, fileid, fileSize, ... }
// searchFilePhase.json → list of PHASE objects (content + score):
//   { content, fileName, score, fileid, index, words, title1..3, ... }

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

const KEYWORD_PATH = "/web/ag/agentBase/keywordSearch.json";
const VECTOR_PATH = "/web/ag/agentBase/searchFilePhase.json";

function asText(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  return "";
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function textId(source: string, text: string): string {
  return createHash("sha1").update(source).update("\0").update(text).digest("hex").slice(0, 16);
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function basename(path: string): string {
  const s = path.replace(/\\/g, "/");
  return s.slice(s.lastIndexOf("/") + 1);
}

/**
 * Normalize a doc filename to its version-less document name, collapsing
 * re-imported versions of the same report into one representative name:
 *   `2026-08-11-人工智能_20260829182638888329.pdf` → `2026-08-11-人工智能`
 */
function documentName(path: string): string {
  const base = basename(path);
  return base
    .replace(/\.(pdf|md|mdx|txt)$/i, "")
    .replace(/_\d{14,}$/, "");
}

/**
 * True if the text has real body content beyond markdown headings and HTML
 * scaffolding. The vector endpoint often returns title-only chunks (e.g.
 * `# 一、重大模型与平台更新` with no body) which are useless to the model;
 * these are filtered out so only chunks carrying actual content surface.
 */
function hasSubstance(text: string): boolean {
  const stripped = text
    .replace(/^[ \t]*#{1,6}[ \t]*[^\n]*$/gm, "") // drop ATX heading lines
    .replace(/<[^>]+>/g, " ") // drop HTML tags, keep table-cell text
    .replace(/\s+/g, "");
  return stripped.length >= 12;
}

/** Map a `searchFilePhase.json` item (content + score) into a chunk. */
function vectorToChunk(item: unknown, i: number): RemoteHit | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const text = asText(o.content);
  if (!text) return null;
  // Skip title-only / near-empty chunks so real body content surfaces.
  if (!hasSubstance(text)) return null;
  const source = asText(o.fileName) || `remote:${i}`;
  const index = Math.max(0, Math.trunc(asNumber(o.index) ?? i));
  const fileId = asText(o.fileid);
  const id = fileId ? `${fileId}#${index}` : textId(source, text);
  return {
    chunk: { id, source, index, text, tokenEstimate: estimateTokens(text) },
    score: asNumber(o.score) ?? 0,
  };
}

/**
 * Map a `keywordSearch.json` item (a FILE, no content/score) into a chunk.
 * The keyword path has no body text, so the "text" is the document name and
 * the score is rank order (first result = strongest).
 */
function keywordToChunk(item: unknown, i: number): RemoteHit | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const link = (o.link && typeof o.link === "object" ? o.link : {}) as Record<string, unknown>;
  const fullpathName = asText(link.fullpathName) || asText(o.fullpathName) || asText(o.filenameKeywordIkPinyin);
  if (!fullpathName) return null;
  // Collapse same-document versions to one representative name (see `documentName`).
  const name = documentName(fullpathName) || fullpathName;
  const id = `doc:${name}`;
  return {
    chunk: { id, source: fullpathName, index: 0, text: name, tokenEstimate: estimateTokens(name) },
    score: 1 / (i + 1),
  };
}

function safeHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl.replace(/^https?:\/\//, "").split("/")[0];
  }
}

/** POST a form-encoded request to one agentBase endpoint; returns its `list`. */
async function postForm(
  config: RagSearchConfig,
  path: string,
  form: Record<string, string>
): Promise<Record<string, unknown>[]> {
  const base = config.baseUrl.replace(/\/+$/, "");
  const host = safeHost(config.baseUrl);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Origin: host,
    Referer: `${host}/main/appshop-saas/security/safetyInfo`,
    "User-Agent": USER_AGENT,
  };
  if (config.saasToken) headers["saas-token"] = config.saasToken;
  if (config.cookie) headers.Cookie = config.cookie;

  let res: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers,
      body: new URLSearchParams(form).toString(),
      signal: controller.signal,
    });
  } catch (err) {
    console.warn(`[rag] ${path} network error:`, err instanceof Error ? err.message : err);
    return [];
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) return [];

  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json) return [];
  if (json.success === false) {
    console.warn(`[rag] ${path} failed:`, json.msg ?? json.errorCode ?? "unknown");
    return [];
  }
  const list = json.list;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

export interface RemoteHit {
  chunk: Chunk;
  score: number;
}

/** Keyword retrieval via `keywordSearch.json`. */
export async function keywordSearchRemote(
  config: RagSearchConfig,
  query: string,
  k: number
): Promise<RemoteHit[]> {
  const items = await postForm(config, KEYWORD_PATH, {
    keyword: query,
    page: "1",
    pageSize: String(k),
    agentKnowledgeUserCode: config.agentKnowledgeUserCode,
  });
  const out: RemoteHit[] = [];
  items.forEach((item, i) => {
    const hit = keywordToChunk(item, i);
    if (hit) out.push(hit);
  });
  return out.slice(0, k);
}

/** Vector retrieval via `searchFilePhase.json`. */
export async function vectorSearchRemote(
  config: RagSearchConfig,
  query: string,
  k: number
): Promise<RemoteHit[]> {
  const items = await postForm(config, VECTOR_PATH, {
    query,
    topN: String(k),
    agentKnowledgeUserCode: config.agentKnowledgeUserCode,
  });
  const out: RemoteHit[] = [];
  items.forEach((item, i) => {
    const hit = vectorToChunk(item, i);
    if (hit) out.push(hit);
  });
  return out.slice(0, k);
}

function normalizeMap(m: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  if (m.size === 0) return out;
  const vals = [...m.values()];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min;
  for (const [k, v] of m) out.set(k, range === 0 ? 0.5 : (v - min) / range);
  return out;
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

/** Canonical key for content dedup: collapse all whitespace to single spaces. */
function contentKey(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Collapse chunks with identical content into one, keeping the highest-scored.
 * The same daily report is often re-imported under multiple file names (e.g.
 * `..._20260829.pdf`, `..._20260901.pdf`) whose body text is byte-identical;
 * without this they flood the result list with duplicate sections.
 */
function dedupeByContent(candidates: SearchResult[]): SearchResult[] {
  const best = new Map<string, SearchResult>();
  for (const c of candidates) {
    const key = contentKey(c.chunk.text);
    const existing = best.get(key);
    if (!existing || c.score > existing.score) best.set(key, c);
  }
  return [...best.values()];
}

/**
 * Hybrid retrieval: remote keyword (`keywordSearch.json`) fused with remote
 * vector (`searchFilePhase.json`), then MMR-diversified. Degrades gracefully —
 * if one path returns nothing, the other carries full weight.
 */
export async function hybridSearch(
  config: RagSearchConfig,
  query: string,
  topK = 5
): Promise<SearchResult[]> {
  const pool = Math.max(topK, topK * 4);
  const [kwHits, vecHits] = await Promise.all([
    keywordSearchRemote(config, query, pool),
    vectorSearchRemote(config, query, pool),
  ]);

  const chunks = new Map<string, Chunk>();
  const keywordScore = new Map<string, number>();
  const vectorScore = new Map<string, number>();

  for (const { chunk, score } of kwHits) {
    if (!chunks.has(chunk.id)) chunks.set(chunk.id, chunk);
    keywordScore.set(chunk.id, Math.max(keywordScore.get(chunk.id) ?? -Infinity, score));
  }
  for (const { chunk, score } of vecHits) {
    if (!chunks.has(chunk.id)) chunks.set(chunk.id, chunk);
    vectorScore.set(chunk.id, score);
  }

  if (chunks.size === 0) return [];

  const hasVector = vectorScore.size > 0;
  const hasKeyword = keywordScore.size > 0;

  // Normalize each path to [0,1] (min-max, assuming higher-is-better scores).
  const kwNorm = normalizeMap(keywordScore);
  const vecNorm = normalizeMap(vectorScore);

  let wVec = config.vectorWeight;
  let wKw = config.keywordWeight;
  if (!hasVector) {
    wVec = 0;
    wKw = 1;
  } else if (!hasKeyword) {
    wVec = 1;
    wKw = 0;
  }

  const candidates: SearchResult[] = [];
  for (const [id, chunk] of chunks) {
    const vs = hasVector ? (vecNorm.get(id) ?? 0) : null;
    const ks = hasKeyword ? (kwNorm.get(id) ?? 0) : 0;
    const score = (vs !== null ? wVec * vs : 0) + wKw * ks;
    if (score <= 0) continue;
    candidates.push({ chunk, score, vectorScore: vs, keywordScore: ks });
  }
  candidates.sort((a, b) => b.score - a.score);

  return mmrSelect(dedupeByContent(candidates), 0.7, topK);
}
