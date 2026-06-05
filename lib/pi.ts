/**
 * Lazy loader for @earendil-works/pi-coding-agent.
 *
 * DO NOT import from "@earendil-works/pi-coding-agent" directly in route files.
 * Use `import { getPi } from "@/lib/pi"` instead.
 *
 * This avoids import-time crashes when config.js's top-level readFileSync fails
 * (e.g., on restricted server filesystems).
 */

let _mod: typeof import("@earendil-works/pi-coding-agent") | undefined;

export async function getPi(): Promise<typeof import("@earendil-works/pi-coding-agent")> {
  if (!_mod) _mod = await import("@earendil-works/pi-coding-agent");
  return _mod;
}
