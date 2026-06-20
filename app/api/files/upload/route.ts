import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import os from "os";

const UPLOAD_DIR = path.join(os.tmpdir(), "pi-web-uploads");

// Ensure upload directory exists
function ensureUploadDir(): string {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
  return UPLOAD_DIR;
}

// POST /api/files/upload  body: { name: string; data: string; mimeType: string }
// Saves a base64-encoded file to a temp directory and returns the absolute path.
export async function POST(req: Request) {
  try {
    const body = await req.json() as { name?: string; data?: string; mimeType?: string };
    const { name, data, mimeType } = body;

    if (!name || typeof name !== "string") {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }
    if (!data || typeof data !== "string") {
      return NextResponse.json({ error: "data is required" }, { status: 400 });
    }

    // Sanitize filename — keep extension, replace path separators
    const safeName = path.basename(name).replace(/[<>:"|?*\\]/g, "_");
    if (!safeName || safeName === "." || safeName === "..") {
      return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
    }

    const dir = ensureUploadDir();

    // Prevent overwrites with a timestamp suffix
    const ext = path.extname(safeName);
    const base = path.basename(safeName, ext);
    const timestamp = Date.now();
    const destName = `${base}_${timestamp}${ext}`;
    const destPath = path.join(dir, destName);

    // Decode base64 → binary
    const buffer = Buffer.from(data, "base64");

    // Size guard: 50MB max
    const MAX_SIZE = 50 * 1024 * 1024;
    if (buffer.length > MAX_SIZE) {
      return NextResponse.json({ error: `File too large (max ${MAX_SIZE / 1024 / 1024}MB)` }, { status: 413 });
    }

    fs.writeFileSync(destPath, buffer);

    return NextResponse.json({ success: true, path: destPath, name: safeName, size: buffer.length });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
