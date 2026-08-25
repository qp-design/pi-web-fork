import { NextResponse } from "next/server";
import { listAllSessions } from "@/lib/session-reader";

// GET /api/sessions?cwd=<空间名>
// 只返回当前空间（cwd）下的会话，其他空间的数据不返回。
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const cwdParam = url.searchParams.get("cwd")?.trim();

    const sessions = await listAllSessions();
    // 空间由 URL 的 cwd 参数标识，映射到 ~/agent-config/pi-cwd-<cwd> 目录
    const filtered = cwdParam
      ? sessions.filter((s) => s.cwd.split("/").includes("pi-cwd-" + cwdParam))
      : sessions;

    return NextResponse.json({ sessions: filtered });
  } catch (error) {
    console.error("[sessions] GET error:", error);
    return NextResponse.json(
      { error: String(error) },
      { status: 500 }
    );
  }
}
