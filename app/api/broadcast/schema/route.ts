/**
 * POST /api/broadcast/schema — 接收 schema 数据并暂存，供前端拉取后广播
 * GET  /api/broadcast/schema — 获取最新的 schema 数据
 */
import { NextRequest, NextResponse } from "next/server";

// CORS 头 —— 允许任何 origin 跨域请求（开发环境）
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// 内存中暂存最新一条 schema（生产可换 Redis/file）
let latestSchema: {
  name: string;
  schema: Record<string, unknown>;
  timestamp: number;
} | null = null;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, schema } = body;

    if (!name || !schema || typeof schema !== "object") {
      return NextResponse.json({ error: "缺少 name 或 schema 字段" }, { status: 400 });
    }

    latestSchema = {
      name,
      schema,
      timestamp: Date.now(),
    };

    console.log(`[broadcast/schema] 收到 schema: ${name}`);
    return NextResponse.json({ success: true, name }, { headers: corsHeaders });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500, headers: corsHeaders });
  }
}

export async function GET() {
  if (!latestSchema) {
    return NextResponse.json(null, {
      headers: corsHeaders,
    });
  }
  return NextResponse.json(latestSchema, {
    headers: corsHeaders,
  });
}

// 处理 OPTIONS 预检请求（跨域必需）
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders,
  });
}
