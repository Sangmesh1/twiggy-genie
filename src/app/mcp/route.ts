import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { extractBearerToken, resolveUserFromBearerToken } from "@/lib/auth";
import { createTwiggyMcpServer } from "@/lib/mcp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, mcp-session-id, mcp-protocol-version, last-event-id",
  "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function unauthorizedResponse(message: string): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message,
      },
      id: null,
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": 'Bearer realm="twiggy-genie-mcp"',
        ...CORS_HEADERS,
      },
    }
  );
}

async function handleMcp(req: Request): Promise<Response> {
  const rawToken = extractBearerToken(req.headers.get("authorization"));
  if (!rawToken) {
    return unauthorizedResponse(
      "Missing Authorization: Bearer <token>. Obtain a test token via POST /api/eval/token or from your Profile page."
    );
  }

  let user;
  try {
    user = await resolveUserFromBearerToken(rawToken);
  } catch (err) {
    console.error("MCP auth DB error:", err);
    return withCors(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Authentication service unavailable" },
          id: null,
        }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      )
    );
  }

  if (!user) {
    return unauthorizedResponse("Invalid or expired Bearer token.");
  }

  // Stateless Streamable HTTP transport — ideal for serverless Vercel deployment.
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  const server = createTwiggyMcpServer(user);
  await server.connect(transport);

  try {
    const response = await transport.handleRequest(req);
    return withCors(response);
  } catch (err) {
    console.error("MCP request error:", err);
    return withCors(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error" },
          id: null,
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      )
    );
  } finally {
    await server.close().catch(() => {});
    await transport.close().catch(() => {});
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  return handleMcp(req);
}

export async function GET(req: Request) {
  return handleMcp(req);
}

export async function DELETE(req: Request) {
  return handleMcp(req);
}
