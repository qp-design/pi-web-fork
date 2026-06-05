import { NextResponse } from "next/server";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { homedir } from "os";
import { join, dirname } from "path";

// NOTE: we inline getAgentDir() here instead of importing from
// @earendil-works/pi-coding-agent to avoid module-level import-time
// failures (config.js calls readFileSync(packageJsonPath) at import time,
// which can fail on some server environments with restricted filesystems).
// Falls back gracefully if homedir() is unavailable.
function getAgentDir(): string {
  const envDir = process.env.PI_CODING_AGENT_DIR || process.env.TAU_CODING_AGENT_DIR;
  if (envDir) return envDir.replace(/^~(?=$|\/|\\)/, homedir());
  try {
    return join(homedir(), ".pi", "agent");
  } catch {
    return join(process.cwd(), ".pi", "agent");
  }
}

export const dynamic = "force-dynamic";

function getModelsPath(): string {
  return join(getAgentDir(), "models.json");
}

function readModelsJson(): Record<string, unknown> {
  try {
    const path = getModelsPath();
    if (!existsSync(path)) return { providers: {} };
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return { providers: {} };
  }
}

function writeModelsJson(data: Record<string, unknown>): void {
  const path = getModelsPath();
  const dir = dirname(path);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2), "utf8");
}

export async function GET() {
  try {
    return NextResponse.json(readModelsJson());
  } catch (error) {
    console.error("[models-config] GET error:", error);
    return NextResponse.json(
      { error: `Failed to read models config: ${String(error)}` },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json() as Record<string, unknown>;
    writeModelsJson(body);
    // Model registry refreshes on each /api/models request (no local cache to invalidate)
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
