import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  hashPassword,
  issueApiBearerToken,
  signSessionJwt,
} from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getCityCoords } from "@/lib/geo";
import { normalizeAllergen } from "@/lib/guardrails";
import { signupSchema } from "@/lib/validators";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE email = $1`,
      [email]
    );
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const userId = `usr_${crypto.randomBytes(10).toString("hex")}`;
    const passwordHash = await hashPassword(parsed.data.password);
    const coords = getCityCoords(parsed.data.city);
    const allergens = [...new Set(parsed.data.allergens.map(normalizeAllergen))];

    await query(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval_user)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,FALSE)`,
      [
        userId,
        email,
        passwordHash,
        parsed.data.name.trim(),
        parsed.data.address.trim() || `${parsed.data.city} Central`,
        parsed.data.city,
        coords.lat,
        coords.lng,
        parsed.data.diet,
        allergens,
        parsed.data.budget,
      ]
    );

    const jwt = await signSessionJwt(userId);
    const mcpToken = await issueApiBearerToken(userId, "web-signup");

    const res = NextResponse.json(
      {
        user: {
          id: userId,
          email,
          name: parsed.data.name.trim(),
          address: parsed.data.address.trim() || `${parsed.data.city} Central`,
          city: parsed.data.city,
          lat: coords.lat,
          lng: coords.lng,
          diet: parsed.data.diet,
          allergens,
          budget: parsed.data.budget,
          is_eval_user: false,
        },
        mcp_token: mcpToken,
      },
      { status: 201 }
    );

    res.cookies.set(SESSION_COOKIE_NAME, jwt, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  } catch (err) {
    console.error("Signup error:", err);
    return NextResponse.json(
      { error: "Unable to create account right now." },
      { status: 500 }
    );
  }
}
