import { NextResponse } from "next/server";
import { mkdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// POST /api/default-cwd
// - 如果请求体包含 `cwd` 参数，则在用户主目录下创建以该值命名的文件夹
// - 否则沿用默认行为：创建 ~/pi-cwd-<YYYYMMDD>
export async function POST(req: Request) {
  try {
    let body: { cwd?: string } = {};
    try {
      body = await req.json();
    } catch {
      // 请求体为空或非 JSON，使用默认行为
    }

    const cwdParam = body.cwd?.trim();
    let dir: string;

    if (cwdParam) {
      // 使用 URL 参数传入的 CWD 值作为文件夹名
      dir = join(homedir(), cwdParam);
    } else {
      // 默认行为：按日期创建
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      dir = join(homedir(), `pi-cwd-${date}`);
    }

    mkdirSync(dir, { recursive: true });
    return NextResponse.json({ cwd: dir });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
