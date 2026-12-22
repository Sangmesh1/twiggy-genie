import crypto from "crypto";
import { NextResponse } from "next/server";
import { hashPassword, issueApiBearerToken } from "@/lib/auth";
import { query } from "@/lib/db";
import { getCityCoords } from "@/lib/geo";
import { normalizeAllergen } from "@/lib/guardrails";
import { evalTokenSchema } from "@/lib/validators";

/**
 * REQUIRED CONTRACT for India AI Open automated tests:
 * POST /api/eval/token
 * Body: {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Returns: {"token": "..."} usable as the MCP Bearer token at /mcp
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid profile payload",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const userId = `eval_${crypto.randomBytes(10).toString("hex")}`;
    const email = `${userId}@eval.twiggygenie.local`;
    const randomPasswordHash = await hashPassword(
      crypto.randomBytes(24).toString("hex")
    );
    const coords = getCityCoords(parsed.data.city);
    const allergens = [...new Set(parsed.data.allergens.map(normalizeAllergen))];
    const address =
      parsed.data.address?.trim() || `${parsed.data.city} Central (Eval User)`;

    await query(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval_user)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE)`,
      [
        userId,
        email,
        randomPasswordHash,
        parsed.data.name?.trim() || `Eval User (${parsed.data.diet})`,
        address,
        parsed.data.city,
        coords.lat,
        coords.lng,
        parsed.data.diet,
        allergens,
        parsed.data.budget,
      ]
    );

    const token = await issueApiBearerToken(userId, "eval-token");

    return NextResponse.json(
      {
        token,
        user_id: userId,
        profile: {
          diet: parsed.data.diet,
          allergens,
          city: parsed.data.city,
          budget: parsed.data.budget,
          address,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Eval token error:", err);
    return NextResponse.json(
      { error: "Unable to issue eval token." },
      { status: 500 }
    );
  }
}
