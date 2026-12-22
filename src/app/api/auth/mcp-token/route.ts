import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, issueApiBearerToken } from "@/lib/auth";

/**
 * Allows an authenticated web user to generate a fresh MCP Bearer token
 * for Claude Desktop, Cursor, or MCP Inspector.
 */
export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let label = "user-mcp-client";
  try {
    const body = await req.json();
    if (typeof body?.label === "string" && body.label.trim()) {
      label = body.label.trim().slice(0, 60);
    }
  } catch {
    // Empty body allowed
  }

  const token = await issueApiBearerToken(user.id, label);
  return NextResponse.json({ token, label }, { status: 201 });
}
