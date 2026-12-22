import crypto from "crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { NextRequest } from "next/server";
import { query, queryOne } from "./db";
import { hashToken } from "./guardrails";
import type { UserProfile } from "./types";

export const SESSION_COOKIE_NAME = "twiggy_session";
const TOKEN_PREFIX = "twg_";

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET must be set to a strong random string (>= 16 chars).");
    }
    return new TextEncoder().encode("dev-only-twiggy-genie-secret-change-in-prod");
  }
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSessionJwt(userId: string): Promise<string> {
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getJwtSecret());
}

export async function verifySessionJwt(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

/**
 * Generates a high-entropy opaque bearer token for MCP & /api/eval/token.
 * Only the SHA-256 hash is stored in Postgres so leaking DB rows never leaks tokens.
 */
export async function issueApiBearerToken(
  userId: string,
  label: string = "mcp"
): Promise<string> {
  const rawToken = `${TOKEN_PREFIX}${crypto.randomBytes(24).toString("hex")}`;
  const id = `tok_${crypto.randomBytes(10).toString("hex")}`;
  const tokenHash = hashToken(rawToken);
  await query(
    `INSERT INTO api_tokens (id, user_id, token_hash, label)
     VALUES ($1, $2, $3, $4)`,
    [id, userId, tokenHash, label]
  );
  return rawToken;
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const row = await queryOne<UserProfile>(
    `SELECT id, email, name, address, city, lat, lng, diet, allergens, budget, is_eval_user
     FROM users WHERE id = $1`,
    [userId]
  );
  return row;
}

export async function resolveUserFromBearerToken(
  rawToken: string
): Promise<UserProfile | null> {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  // 1. Check opaque hashed API/eval tokens first
  const tokenHash = hashToken(trimmed);
  const tokenRow = await queryOne<{ user_id: string }>(
    `SELECT user_id FROM api_tokens
     WHERE token_hash = $1 AND (expires_at IS NULL OR expires_at > NOW())`,
    [tokenHash]
  );
  if (tokenRow) {
    return getUserById(tokenRow.user_id);
  }

  // 2. Fallback: support signed session JWT passed as Bearer token
  const jwtUserId = await verifySessionJwt(trimmed);
  if (jwtUserId) {
    return getUserById(jwtUserId);
  }

  return null;
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Unified request authenticator: checks Authorization Bearer first, then session cookie.
 */
export async function getAuthenticatedUser(
  req: NextRequest | Request
): Promise<UserProfile | null> {
  const bearer = extractBearerToken(req.headers.get("authorization"));
  if (bearer) {
    return resolveUserFromBearerToken(bearer);
  }

  if ("cookies" in req && typeof req.cookies?.get === "function") {
    const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (cookieVal) {
      const userId = await verifySessionJwt(cookieVal);
      if (userId) return getUserById(userId);
    }
  } else {
    const cookieHeader = req.headers.get("cookie") ?? "";
    const parts = cookieHeader.split(";").map((c) => c.trim());
    for (const part of parts) {
      if (part.startsWith(`${SESSION_COOKIE_NAME}=`)) {
        const val = decodeURIComponent(part.slice(SESSION_COOKIE_NAME.length + 1));
        const userId = await verifySessionJwt(val);
        if (userId) return getUserById(userId);
      }
    }
  }

  return null;
}
