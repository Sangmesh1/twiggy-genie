import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, signSessionJwt, verifyPassword } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { loginSchema } from "@/lib/validators";
import type { UserProfile } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid email and password." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const row = await queryOne<UserProfile & { password_hash: string }>(
      `SELECT id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval_user
       FROM users WHERE email = $1`,
      [email]
    );

    if (!row || !(await verifyPassword(parsed.data.password, row.password_hash))) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const jwt = await signSessionJwt(row.id);
    const { password_hash: _, ...safeUser } = row;
    void _;

    const res = NextResponse.json({ user: safeUser });
    res.cookies.set(SESSION_COOKIE_NAME, jwt, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Unable to sign in right now." },
      { status: 500 }
    );
  }
}
