import { NextResponse } from "next/server";
import { listAllSessions } from "@/lib/session-reader";

// GET /api/sessions?cwd=<空间名>
// 只返回当前空间（cwd）下的会话，其他空间的数据不返回。
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const cwdParam = url.searchParams.get("cwd")?.trim();

    // 按空间预过滤 + 只读 header，避免完整读取所有 session 文件
    const sessions = await listAllSessions(cwdParam);

    return NextResponse.json({ sessions });
  } catch (error) {
    console.error("[sessions] GET error:", error);
    return NextResponse.json(
      { error: String(error) },
      { status: 500 }
    );
  }
}
