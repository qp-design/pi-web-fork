import { createHash } from "node:crypto";

/**
 * Chunking: split a document into ~256-token chunks.
 *
 * Strategy (mirrors the reference design):
 *   1. split into paragraphs on blank lines
 *   2. split over-long paragraphs on sentence boundaries
 *   3. hard-cap any remaining over-long piece to `chunkChars`
 *
 * Each chunk carries a deterministic id (hash of source+index+text) so that
 * incremental imports can skip chunks that have not changed.
 */

export interface Chunk {
  id: string;
  source: string;
  index: number;
  text: string;
  tokenEstimate: number;
}

const SENTENCE_BOUNDARY = /(?<=[。！？!?；;.\n])/;

function estimateTokens(text: string): number {
  // Rough heuristic: ~4 characters per token for mixed CJK/ASCII.
  return Math.max(1, Math.ceil(text.length / 4));
}

function hashChunk(source: string, index: number, text: string): string {
  return createHash("sha1")
    .update(source)
    .update("\0")
    .update(String(index))
    .update("\0")
    .update(text)
    .digest("hex")
    .slice(0, 16);
}

export function chunkDocument(source: string, text: string, chunkChars = 1024): Chunk[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const pieces: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= chunkChars) {
      pieces.push(para);
      continue;
    }
    const sentences = para.split(SENTENCE_BOUNDARY);
    let buf = "";
    for (const sentence of sentences) {
      if (buf && buf.length + sentence.length > chunkChars) {
        pieces.push(buf.trim());
        buf = sentence;
      } else {
        buf += sentence;
      }
    }
    if (buf.trim()) pieces.push(buf.trim());
  }

  const chunks: Chunk[] = [];
  let index = 0;
  for (const piece of pieces) {
    let remaining = piece;
    while (remaining.length > 0) {
      const cut = remaining.slice(0, chunkChars);
      chunks.push({
        id: hashChunk(source, index, cut),
        source,
        index,
        text: cut,
        tokenEstimate: estimateTokens(cut),
      });
      index += 1;
      remaining = remaining.slice(chunkChars);
    }
  }

  return chunks;
}
