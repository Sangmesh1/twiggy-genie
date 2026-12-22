import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getCityCoords } from "@/lib/geo";
import { normalizeAllergen } from "@/lib/guardrails";
import { profileUpdateSchema } from "@/lib/validators";
import type { UserProfile } from "@/lib/types";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ profile: user });
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile update", details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const nextCity = parsed.data.city ?? user.city;
    const cityChanged = parsed.data.city && parsed.data.city !== user.city;
    const defaultCoords = getCityCoords(nextCity);

    const nextLat = parsed.data.lat ?? (cityChanged ? defaultCoords.lat : user.lat);
    const nextLng = parsed.data.lng ?? (cityChanged ? defaultCoords.lng : user.lng);
    const nextAllergens = parsed.data.allergens
      ? [...new Set(parsed.data.allergens.map(normalizeAllergen))]
      : user.allergens;

    await query(
      `UPDATE users
       SET name = $2, address = $3, city = $4, lat = $5, lng = $6,
           diet = $7, allergens = $8, budget = $9, updated_at = NOW()
       WHERE id = $1`,
      [
        user.id,
        parsed.data.name?.trim() ?? user.name,
        parsed.data.address?.trim() ?? user.address,
        nextCity,
        nextLat,
        nextLng,
        parsed.data.diet ?? user.diet,
        nextAllergens,
        parsed.data.budget ?? user.budget,
      ]
    );

    const updated = await queryOne<UserProfile>(
      `SELECT id, email, name, address, city, lat, lng, diet, allergens, budget, is_eval_user
       FROM users WHERE id = $1`,
      [user.id]
    );

    return NextResponse.json({ profile: updated });
  } catch (err) {
    console.error("Profile update error:", err);
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
