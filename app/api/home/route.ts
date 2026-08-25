import { NextResponse } from "next/server";
import { homedir } from "os";
import { join } from "path";

export async function GET() {
  return NextResponse.json({ home: join(homedir(), "agent-config") });
}
