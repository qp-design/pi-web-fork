"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { getFileIcon, FolderIcon } from "./FileIcons";
import { encodeFilePathForApi, getRelativeFilePath, joinFilePath } from "@/lib/file-paths";

// ── Types ────────────────────────────────────────────────────────────────

interface FileEntry {
  name: string;
  isDir: boolean;
  size: number;
  modified: string;
}

interface FileNode {
  name: string;
  fullPath: string;
  isDir: boolean;
  size: number;
  children?: FileNode[];
  loaded?: boolean;
  /** File object for local-mode files (read content on click). */
  file?: File;
}

type FileSource = "server" | "local";

interface Props {
  cwd: string;
  onOpenFile: (filePath: string, fileName: string) => void;
  /** Called when a local file is clicked. Content is read directly from disk. */
  onOpenLocalFile?: (fileName: string, content: string, mimeType: string, file?: File) => void;
  /** Called when user sends a local folder to agent. */
  onSendLocalFolder?: (folderName: string, files: Array<{ name: string; file: File }>) => void;
  refreshKey?: number;
  onAtMention?: (relativePath: string) => void;
}

// ── Text file detection ─────────────────────────────────────────────────

const TEXT_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "jsonl",
  "css", "scss", "less", "html", "htm", "xml", "svg",
  "md", "mdx", "txt", "yml", "yaml", "toml", "env",
  "sh", "bash", "zsh", "fish", "sql", "graphql", "gql",
  "py", "rb", "go", "rs", "java", "kt", "swift",
  "c", "cpp", "h", "hpp", "cs", "tf", "hcl",
  "gitignore", "dockerfile", "makefile",
]);

function isTextFile(name: string): boolean {
  const base = name.toLowerCase();
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return true;
  if (base === ".env" || base.startsWith(".env.")) return true;
  if (base === ".gitignore") return true;
  const ext = base.split(".").pop() ?? "";
  return TEXT_EXTENSIONS.has(ext);
}

async function readLocalFile(file: File): Promise<{ content: string; mimeType: string }> {
  if (isTextFile(file.name)) {
    return { content: await file.text(), mimeType: file.type || "text/plain" };
  }
  return { content: URL.createObjectURL(file), mimeType: file.type || "application/octet-stream" };
}

// ── Server helpers ──────────────────────────────────────────────────────

async function fetchEntries(dirPath: string): Promise<FileNode[]> {
  const encoded = encodeFilePathForApi(dirPath);
  const res = await fetch(`/api/files/${encoded}?type=list`);
  if (!res.ok) return [];
  const data = await res.json() as { entries?: FileEntry[] };
  return (data.entries ?? []).map((e) => ({
    name: e.name,
    fullPath: joinFilePath(dirPath, e.name),
    isDir: e.isDir,
    size: e.size,
    children: e.isDir ? [] : undefined,
    loaded: !e.isDir,
  }));
}

// ── Local helpers: build tree from flat File[] ──────────────────────────

interface DirEntry { name: string; parent: string; children: Set<string> }

function buildLocalTree(files: File[]): FileNode[] {
  const dirSet = new Map<string, DirEntry>();
  const fileNodes: FileNode[] = [];

  for (const f of files) {
    const parts = f.webkitRelativePath.split("/");
    const fileName = parts[parts.length - 1];

    // Build directory entries
    for (let i = 0; i < parts.length - 1; i++) {
      const dirName = parts[i];
      const parentPath = parts.slice(0, i).join("/");
      const myPath = parts.slice(0, i + 1).join("/");
      if (!dirSet.has(myPath)) {
        dirSet.set(myPath, { name: dirName, parent: parentPath, children: new Set() });
      }
      if (parentPath) {
        const p = dirSet.get(parentPath);
        p?.children.add(myPath);
      }
    }

    // Add file node
    const parentPath = parts.slice(0, -1).join("/");
    fileNodes.push({
      name: fileName,
      fullPath: f.webkitRelativePath,
      isDir: false,
      size: f.size,
      file: f,
      loaded: true,
    });
    if (parentPath) {
      const p = dirSet.get(parentPath);
      p?.children.add(f.webkitRelativePath);
    }
  }

  // Convert dir entries to FileNode
  const dirNodes = new Map<string, FileNode>();
  for (const [path, entry] of dirSet) {
    const node: FileNode = {
      name: entry.name,
      fullPath: path,
      isDir: true,
      size: 0,
      children: [],
      loaded: true,
    };
    dirNodes.set(path, node);
  }

  // Link children
  for (const fn of fileNodes) {
    const parts = fn.fullPath.split("/");
    parts.pop(); // remove filename
    const parentPath = parts.join("/");
    if (parentPath) {
      dirNodes.get(parentPath)?.children?.push(fn);
    }
  }
  for (const [path, node] of dirNodes) {
    const parts = path.split("/");
    parts.pop();
    const parentPath = parts.join("/");
    if (parentPath) {
      dirNodes.get(parentPath)?.children?.push(node);
    }
  }

  // Sort children in each dir
  const sortChildren = (n: FileNode) => {
    n.children?.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    n.children?.forEach(sortChildren);
  };

  // Collect roots (depth-0 entries)
  const roots: FileNode[] = [];
  const rootNames = new Set<string>();
  for (const [path, node] of dirNodes) {
    if (!path.includes("/")) {
      roots.push(node);
      rootNames.add(path);
    }
  }
  for (const fn of fileNodes) {
    if (!fn.fullPath.includes("/")) {
      roots.push(fn);
    } else {
      const rootName = fn.fullPath.split("/")[0];
      if (!rootNames.has(rootName) && !dirNodes.has(rootName)) {
        roots.push(fn);
        rootNames.add(rootName);
      }
    }
  }

  roots.forEach(sortChildren);
  roots.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return roots;
}

function collectLocalFiles(node: FileNode): Array<{ name: string; file: File }> {
  const result: Array<{ name: string; file: File }> = [];
  function walk(n: FileNode) {
    if (!n.isDir && n.file) {
      result.push({ name: n.fullPath, file: n.file });
    }
    n.children?.forEach(walk);
  }
  walk(node);
  return result;
}

// ── TreeNode (server + local) ──────────────────────────────────────────

function TreeNode({
  node, depth, cwd, source, onOpenFile, onOpenLocalFile, onSendLocalFolder,
  onAtMention, expandedPaths, onToggleExpanded, refreshKey,
}: {
  node: FileNode; depth: number; cwd: string; source: FileSource;
  onOpenFile: (filePath: string, fileName: string) => void;
  onOpenLocalFile?: (fileName: string, content: string, mimeType: string, file?: File) => void;
  onSendLocalFolder?: (folderName: string, files: Array<{ name: string; file: File }>) => void;
  onAtMention?: (relativePath: string) => void;
  expandedPaths: Set<string>; onToggleExpanded: (fullPath: string, open: boolean) => void;
  refreshKey?: number;
}) {
  const open = expandedPaths.has(node.fullPath);
  const [children, setChildren] = useState<FileNode[]>(node.children ?? []);
  const [loaded, setLoaded] = useState(node.loaded ?? false);
  const [loading, setLoading] = useState(false);
  const [hovered, setHovered] = useState(false);

  const loadChildren = useCallback(async (force = false) => {
    if (loaded && !force) return;
    setLoading(true);
    try {
      if (source === "server") {
        const entries = await fetchEntries(node.fullPath);
        setChildren(entries);
      } else {
        setChildren(node.children ?? []);
      }
      setLoaded(true);
    } catch { /* ignore */ } finally {
      setLoading(false);
    }
  }, [loaded, node.fullPath, node.children, source]);

  useEffect(() => {
    if (open && loaded) loadChildren(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const handleClick = useCallback(async () => {
    if (node.isDir) {
      const next = !open;
      onToggleExpanded(node.fullPath, next);
      if (next && !loaded) loadChildren();
    } else if (source === "local" && node.file && onOpenLocalFile) {
      try {
        const { content, mimeType } = await readLocalFile(node.file);
        onOpenLocalFile(node.name, content, mimeType, node.file);
      } catch {
        onOpenFile(node.fullPath, node.name);
      }
    } else {
      onOpenFile(node.fullPath, node.name);
    }
  }, [node, loaded, open, loadChildren, onOpenFile, onOpenLocalFile, onToggleExpanded, source]);

  const canMention = source === "server" && !!onAtMention;

  return (
    <div>
      <div
        onClick={handleClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          position: "relative", display: "flex", alignItems: "center", gap: 4,
          paddingLeft: 8 + depth * 14, paddingRight: 8, height: 24,
          cursor: "pointer", background: hovered ? "var(--bg-hover)" : "transparent",
          borderRadius: 4, userSelect: "none",
        }}
      >
        {node.isDir && (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
            stroke="var(--text-dim)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
            style={{ flexShrink: 0, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.1s" }}>
            <polyline points="3 2 7 5 3 8" />
          </svg>
        )}
        {!node.isDir && <span style={{ width: 10, flexShrink: 0 }} />}
        <span style={{ flexShrink: 0, display: "flex", alignItems: "center" }}>
          {node.isDir ? <FolderIcon size={14} open={open} /> : getFileIcon(node.name, 14)}
        </span>
        <span style={{
          fontSize: 12, color: "var(--text)", overflow: "hidden",
          textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1,
        }} title={node.fullPath}>{node.name}</span>
        {loading && (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="var(--text-dim)" strokeWidth="2" strokeLinecap="round">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" />
          </svg>
        )}
        {canMention && hovered && (
          <button onClick={(e) => { e.stopPropagation(); onAtMention!(getRelativeFilePath(node.fullPath, cwd)); }}
            title="Insert path into chat" style={{
              position: "absolute", right: 4, top: "50%", transform: "translateY(-50%)",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
              padding: "0 8px", height: 20, background: "var(--bg-panel)",
              border: "1px solid var(--border)", borderRadius: 4,
              color: "var(--accent)", cursor: "pointer", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap",
            }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
            </svg>
            mention
          </button>
        )}

        {/* Send folder to Agent (local mode, directories only) */}
        {source === "local" && node.isDir && onSendLocalFolder && hovered && (
          <button onClick={(e) => {
            e.stopPropagation();
            const files = collectLocalFiles(node);
            if (files.length > 0) onSendLocalFolder(node.name, files);
          }}
            title={`Send ${node.name} to Agent`} style={{
              position: "absolute", right: canMention ? 72 : 4, top: "50%", transform: "translateY(-50%)",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
              padding: "0 8px", height: 20, background: "var(--accent)",
              border: "none", borderRadius: 4,
              color: "#fff", cursor: "pointer", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap",
            }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
            analyze
          </button>
        )}
      </div>
      {node.isDir && open && (
        <div>
          {children.map((child) => (
            <TreeNode key={child.fullPath} node={child} depth={depth + 1} cwd={cwd} source={source}
              onOpenFile={onOpenFile} onOpenLocalFile={onOpenLocalFile} onSendLocalFolder={onSendLocalFolder}
              onAtMention={onAtMention}
              expandedPaths={expandedPaths} onToggleExpanded={onToggleExpanded} refreshKey={refreshKey} />
          ))}
          {children.length === 0 && loaded && (
            <div style={{ paddingLeft: 8 + (depth + 1) * 14, fontSize: 11, color: "var(--text-dim)", height: 22, display: "flex", alignItems: "center" }}>empty</div>
          )}
        </div>
      )}
    </div>
  );
}

// ── FileExplorer ────────────────────────────────────────────────────────

export function FileExplorer({ cwd, onOpenFile, onOpenLocalFile, onSendLocalFolder, refreshKey, onAtMention }: Props) {
  const [source, setSource] = useState<FileSource>("server");
  const [roots, setRoots] = useState<FileNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [localDirName, setLocalDirName] = useState<string | null>(null);
  const [pickerMsg, setPickerMsg] = useState<string | null>(null);
  const prevCwdRef = useRef<string | null>(null);
  const prevSourceRef = useRef<FileSource>("server");
  const dirInputRef = useRef<HTMLInputElement>(null);

  // Check browser support
  useEffect(() => {
    const hasShowPicker = typeof window !== "undefined" && "showDirectoryPicker" in window;
    const testInput = typeof document !== "undefined" ? document.createElement("input") : null;
    const hasWebkitDir = !!testInput && "webkitdirectory" in testInput;
    if (!hasShowPicker && !hasWebkitDir) {
      setPickerMsg("Local folder browsing requires Chrome or Edge.");
    } else if (!hasShowPicker) {
      setPickerMsg("Using fallback mode (Firefox/Safari).");
    }
  }, []);

  const handleToggleExpanded = useCallback((fullPath: string, open: boolean) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (open) next.add(fullPath); else next.delete(fullPath);
      return next;
    });
  }, []);

  // ── Pick local directory ────────────────────────────────────────────

  const pickLocalDirectory = useCallback(async () => {
    setPickerMsg(null);

    // Strategy 1: showDirectoryPicker (Chrome/Edge, top-level page)
    if (typeof window !== "undefined" && "showDirectoryPicker" in window) {
      try {
        const dirHandle = await (window as any).showDirectoryPicker({ mode: "read" });
        // Flatten the entire directory handle into File[]
        const allFiles: File[] = [];
        async function walk(handle: any, prefix: string) {
          for await (const [name, entry] of (handle as any).entries()) {
            const path = prefix ? `${prefix}/${name}` : name;
            if (entry.kind === "file") {
              const f = await entry.getFile();
              Object.defineProperty(f, "webkitRelativePath", { value: path, writable: false });
              allFiles.push(f);
            } else if (entry.kind === "directory") {
              await walk(entry, path);
            }
          }
        }
        await walk(dirHandle, dirHandle.name);
        setLocalDirName(dirHandle.name);
        setSource("local");
        setExpandedPaths(new Set());
        setError(null);
        setLoading(false);
        setRoots(buildLocalTree(allFiles));
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return; // user cancelled
        // SecurityError or other → fall through to webkitdirectory
      }
    }

    // Strategy 2: <input webkitdirectory> fallback
    const input = dirInputRef.current;
    if (!input) return;

    // Set webkitdirectory on real DOM
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.value = "";

    const files: File[] = await new Promise((resolve) => {
      const handler = () => {
        resolve(Array.from(input.files ?? []));
        input.removeEventListener("change", handler);
      };
      input.addEventListener("change", handler);
      input.click();
    });

    // Remove attribute after use
    input.removeAttribute("webkitdirectory");
    input.removeAttribute("directory");

    if (files.length === 0) return;

    const rootName = files[0].webkitRelativePath.split("/")[0];
    setLocalDirName(rootName);
    setSource("local");
    setExpandedPaths(new Set());
    setError(null);
    setLoading(false);
    setRoots(buildLocalTree(files));
  }, []);

  // Switch back to server
  const switchToServer = useCallback(() => {
    setSource("server");
    setLocalDirName(null);
    setExpandedPaths(new Set());
  }, []);

  // ── Server file loading ─────────────────────────────────────────────

  useEffect(() => {
    if (source !== "server") return;
    const cwdChanged = prevCwdRef.current !== cwd;
    const sourceChanged = prevSourceRef.current !== "server";
    prevCwdRef.current = cwd;
    prevSourceRef.current = source;
    if (cwdChanged || sourceChanged) setExpandedPaths(new Set());
    setLoading(cwdChanged || sourceChanged);
    setError(null);
    fetchEntries(cwd)
      .then(setRoots)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [cwd, source, refreshKey]);

  // ── Render ──────────────────────────────────────────────────────────

  return (
    <div>
      {/* Source toggle */}
      <div style={{ display: "flex", alignItems: "center", gap: 2, padding: "4px 6px", borderBottom: "1px solid var(--border)", marginBottom: 2 }}>
        <button onClick={switchToServer} title="Server files (agent workspace)" style={{
          flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
          padding: "3px 0", fontSize: 11, borderRadius: 4, cursor: "pointer",
          fontWeight: source === "server" ? 600 : 400,
          color: source === "server" ? "var(--accent)" : "var(--text-dim)",
          background: source === "server" ? "var(--bg-hover)" : "transparent",
          border: source === "server" ? "1px solid var(--accent)" : "1px solid transparent",
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />
          </svg>
          Server
        </button>
        <button onClick={pickLocalDirectory} disabled={!!pickerMsg?.includes("requires")} title="Browse local files" style={{
          flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
          padding: "3px 0", fontSize: 11, borderRadius: 4,
          cursor: pickerMsg?.includes("requires") ? "not-allowed" : "pointer",
          fontWeight: source === "local" ? 600 : 400,
          color: source === "local" ? "var(--accent)" : "var(--text-dim)",
          background: source === "local" ? "var(--bg-hover)" : "transparent",
          border: source === "local" ? "1px solid var(--accent)" : "1px solid transparent",
          opacity: pickerMsg?.includes("requires") ? 0.5 : 1,
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9.5" cy="9.5" r="2.5" /><path d="M21 15l-5-5L5 21" />
          </svg>
          Local
        </button>
      </div>

      {/* Hidden file input for webkitdirectory fallback */}
      <input ref={dirInputRef} type="file" multiple style={{ display: "none" }} />

      {/* Local dir indicator */}
      {source === "local" && localDirName && (
        <div style={{ padding: "2px 8px", fontSize: 10, color: "var(--text-dim)", display: "flex", alignItems: "center", gap: 4, overflow: "hidden" }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
          </svg>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{localDirName}</span>
        </div>
      )}

      {/* Picker message */}
      {pickerMsg && (
        <div style={{ padding: "6px 8px", fontSize: 11, color: pickerMsg.includes("requires") ? "#fbbf24" : "var(--text-dim)", lineHeight: 1.5 }}>
          {pickerMsg}
        </div>
      )}

      {/* Error */}
      {error && (
        <div style={{ padding: "8px 12px", fontSize: 11, color: "#f87171" }}>{error}</div>
      )}

      {/* Loading */}
      {loading && (
        <div style={{ padding: "8px 12px", fontSize: 11, color: "var(--text-dim)" }}>Loading files...</div>
      )}

      {/* File tree */}
      {!loading && !error && (
        <div style={{ padding: "2px 4px" }}>
          {roots.map((node) => (
            <TreeNode key={node.fullPath} node={node} depth={0} cwd={cwd} source={source}
              onOpenFile={onOpenFile} onOpenLocalFile={onOpenLocalFile}
              onSendLocalFolder={onSendLocalFolder}
              onAtMention={onAtMention} expandedPaths={expandedPaths}
              onToggleExpanded={handleToggleExpanded} refreshKey={refreshKey} />
          ))}
          {roots.length === 0 && (
            <div style={{ padding: "8px 12px", fontSize: 11, color: "var(--text-dim)" }}>No files found</div>
          )}
        </div>
      )}
    </div>
  );
}
