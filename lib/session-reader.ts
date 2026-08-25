import { readdirSync, readFileSync, statSync, existsSync } from "fs";
import { join } from "path";
import type { SessionEntry, SessionInfo, SessionContext, SessionTreeNode, AssistantMessage, SessionHeader } from "./types";
import type { SessionEntry as PiSessionEntry } from "@earendil-works/pi-coding-agent";
import { normalizeToolCalls } from "./normalize";
import { getPi } from "./pi";

export { getPi };

export async function getAgentDir(): Promise<string> {
  const mod = await getPi();
  return mod.getAgentDir();
}

export async function getSessionsDir(): Promise<string> {
  const dir = await getAgentDir();
  return `${dir}/sessions`;
}

export async function listAllSessions(cwdParam?: string): Promise<SessionInfo[]> {
  const sessionsDir = await getSessionsDir();
  if (!existsSync(sessionsDir)) return [];

  // sessions 目录下每个子目录对应一个 cwd，目录名编码为 --<cwd 去掉首 / 且 / 替换为 - 的路径>--
  // 空间名会原样出现在目录名里（如 ...-pi-cwd-<空间名>--），据此只遍历当前空间的目录。
  const dirs = readdirSync(sessionsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => !cwdParam || name.endsWith("pi-cwd-" + cwdParam + "--"));

  const cache = getPathCache();
  const result: (SessionInfo & { parentSessionPath?: string })[] = [];
  const pathToId = new Map<string, string>();

  for (const dirName of dirs) {
    let files: string[];
    try {
      files = readdirSync(join(sessionsDir, dirName)).filter((f) => f.endsWith(".jsonl"));
    } catch {
      continue;
    }
    for (const f of files) {
      const filePath = join(sessionsDir, dirName, f);
      const info = readSessionInfo(filePath);
      if (!info) continue;
      pathToId.set(info.path, info.id);
      cache.set(info.id, info.path);
      result.push(info);
    }
  }

  // 统一映射 parentSessionId（fork 树结构依赖它）
  for (const info of result) {
    if (info.parentSessionPath) {
      info.parentSessionId = pathToId.get(info.parentSessionPath);
    }
    delete info.parentSessionPath;
  }

  result.sort((a, b) => (b.modified > a.modified ? 1 : -1));
  return result;
}

// 精确读取 session 信息（messageCount 精确），带 mtime/size 内存缓存：
// 首次读取整个文件计数，之后只要文件未变化（mtime + size 一致）就 O(1) 命中缓存。
interface SessionMetaCacheEntry {
  mtimeMs: number;
  size: number;
  info: SessionInfo & { parentSessionPath?: string };
}
declare global {
  var __piSessionMetaCache: Map<string, SessionMetaCacheEntry> | undefined;
}
function getMetaCache(): Map<string, SessionMetaCacheEntry> {
  if (!globalThis.__piSessionMetaCache) globalThis.__piSessionMetaCache = new Map();
  return globalThis.__piSessionMetaCache;
}

function readSessionInfo(filePath: string): (SessionInfo & { parentSessionPath?: string }) | null {
  try {
    const stat = statSync(filePath);
    const cache = getMetaCache();
    const cached = cache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.info;
    }

    const content = readFileSync(filePath, "utf8");
    const lines = content.split("\n");
    if (lines.length === 0) return null;

    let header: SessionHeader;
    try {
      header = JSON.parse(lines[0]) as SessionHeader;
    } catch {
      return null;
    }
    if (header.type !== "session") return null;

    let name: string | undefined;
    let messageCount = 0;
    let firstMessage = "";
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      let entry: { type?: string; name?: string; message?: { role?: string; content?: unknown } };
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry.type === "session_info") {
        const n = entry.name?.trim();
        if (n) name = n;
      } else if (entry.type === "message") {
        messageCount++;
        if (!firstMessage && entry.message?.role === "user") {
          const c = entry.message.content;
          if (typeof c === "string") firstMessage = c;
          else if (Array.isArray(c)) {
            const t = (c as { type?: string; text?: string }[]).find((b) => b.type === "text");
            if (t?.text) firstMessage = t.text;
          }
        }
      }
    }

    const info = {
      path: filePath,
      id: header.id,
      cwd: header.cwd ?? "",
      name,
      created: header.timestamp,
      modified: stat.mtime.toISOString(),
      messageCount,
      firstMessage: firstMessage || "(no messages)",
      parentSessionPath: header.parentSession,
    };
    cache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, info });
    return info;
  } catch {
    return null;
  }
}

// ============================================================================
// Session path cache: sessionId → absolute file path
// Stored in globalThis for hot-reload safety
// ============================================================================
declare global {
  var __piSessionPathCache: Map<string, string> | undefined;
}

function getPathCache(): Map<string, string> {
  if (!globalThis.__piSessionPathCache) globalThis.__piSessionPathCache = new Map();
  return globalThis.__piSessionPathCache;
}

export async function resolveSessionPath(sessionId: string): Promise<string | null> {
  const cached = getPathCache().get(sessionId);
  if (cached) return cached;

  // Cache miss: scan all sessions to populate cache, then retry
  await listAllSessions();
  return getPathCache().get(sessionId) ?? null;
}

export function cacheSessionPath(sessionId: string, filePath: string): void {
  getPathCache().set(sessionId, filePath);
}

export function invalidateSessionPathCache(sessionId: string): void {
  getPathCache().delete(sessionId);
}

export async function getSessionEntries(filePath: string): Promise<SessionEntry[]> {
  const { SessionManager } = await getPi();
  const entries = SessionManager.open(filePath).getEntries();
  return entries as unknown as SessionEntry[];
}

export function buildTree(entries: SessionEntry[]): SessionTreeNode[] {
  const nodeMap = new Map<string, SessionTreeNode>();
  const labelsById = new Map<string, string>();

  for (const entry of entries) {
    if (entry.type === "label") {
      const l = entry as { type: "label"; targetId: string; label?: string };
      if (l.label) labelsById.set(l.targetId, l.label);
      else labelsById.delete(l.targetId);
    }
  }

  const roots: SessionTreeNode[] = [];
  for (const entry of entries) {
    nodeMap.set(entry.id, { entry, children: [], label: labelsById.get(entry.id) });
  }
  for (const entry of entries) {
    const node = nodeMap.get(entry.id)!;
    if (!entry.parentId) {
      roots.push(node);
    } else {
      const parent = nodeMap.get(entry.parentId);
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
  }

  const stack = [...roots];
  while (stack.length > 0) {
    const node = stack.pop()!;
    node.children.sort((a, b) => new Date(a.entry.timestamp).getTime() - new Date(b.entry.timestamp).getTime());
    stack.push(...node.children);
  }
  return roots;
}

export async function buildSessionContext(entries: SessionEntry[], leafId?: string | null): Promise<SessionContext> {
  const byId = new Map<string, SessionEntry>();
  for (const e of entries) byId.set(e.id, e);

  const { buildSessionContext: piBuildSessionContext } = await getPi();
  const piEntries = entries as unknown as PiSessionEntry[];
  const piCtx = piBuildSessionContext(piEntries, leafId, byId as unknown as Map<string, PiSessionEntry>);

  // Build entryIds: parallel array to messages[], mapping each message back to its entry id.
  // Needed for fork and navigate_tree calls from the UI.
  let targetLeaf: SessionEntry | undefined;
  if (leafId === null) {
    return { messages: [], entryIds: [], thinkingLevel: piCtx.thinkingLevel, model: piCtx.model };
  }
  if (leafId) targetLeaf = byId.get(leafId);
  if (!targetLeaf) targetLeaf = entries[entries.length - 1];
  if (!targetLeaf) {
    return { messages: [], entryIds: [], thinkingLevel: piCtx.thinkingLevel, model: piCtx.model };
  }

  // Walk path from target leaf to root
  const path: SessionEntry[] = [];
  let cur: SessionEntry | undefined = targetLeaf;
  while (cur) {
    path.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }

  // Find the last compaction on path (mirrors pi's buildSessionContext logic)
  let compactionId: string | undefined;
  let firstKeptEntryId: string | undefined;
  for (const e of path) {
    if (e.type === "compaction") {
      compactionId = e.id;
      firstKeptEntryId = (e as { firstKeptEntryId: string }).firstKeptEntryId;
    }
  }

  const entryIds: string[] = [];
  if (compactionId) {
    // The first message in piCtx.messages is the synthetic compaction summary — map to compaction entry id
    entryIds.push(compactionId);
    const compactionIdx = path.findIndex((e) => e.id === compactionId);
    const firstKeptIdx = firstKeptEntryId
      ? path.findIndex((e, i) => i < compactionIdx && e.id === firstKeptEntryId)
      : -1;
    const startIdx = firstKeptIdx >= 0 ? firstKeptIdx : compactionIdx;
    for (let i = startIdx; i < compactionIdx; i++) {
      if (path[i].type === "message") entryIds.push(path[i].id);
    }
    for (let i = compactionIdx + 1; i < path.length; i++) {
      if (path[i].type === "message") entryIds.push(path[i].id);
    }
  } else {
    for (const e of path) {
      if (e.type === "message") entryIds.push(e.id);
    }
  }

  // pi injects compaction summary as {role:"compactionSummary", summary, tokensBefore}.
  // Convert to {role:"user"} so MessageView can render it the same as before.
  const messages = (piCtx.messages as AssistantMessage[]).map((msg) => {
    const raw = msg as unknown as Record<string, unknown>;
    if (raw.role === "compactionSummary") {
      return {
        role: "user" as const,
        content: `*The conversation history before this point was compacted into the following summary:*\n\n${raw.summary ?? ""}`,
        timestamp: raw.timestamp as number | undefined,
      };
    }
    return normalizeToolCalls(msg);
  });

  return {
    messages,
    entryIds,
    thinkingLevel: piCtx.thinkingLevel,
    model: piCtx.model,
  };
}

export function getLeafId(entries: SessionEntry[]): string | null {
  if (entries.length === 0) return null;
  return entries[entries.length - 1].id;
}



