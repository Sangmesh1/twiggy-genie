import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getCityCoords } from "@/lib/geo";
import { getRestaurantMenu } from "@/lib/services/commerce";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await getAuthenticatedUser(req);
    const sp = req.nextUrl.searchParams;
    const coords = getCityCoords(user?.city ?? "Bengaluru");

    const result = await getRestaurantMenu(
      {
        restaurant_id: id,
        query: sp.get("query") ?? undefined,
        respect_profile: sp.get("respect_profile") !== "false",
        max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
        min_spice_level: sp.get("min_spice_level") ? Number(sp.get("min_spice_level")) : undefined,
        max_spice_level: sp.get("max_spice_level") ? Number(sp.get("max_spice_level")) : undefined,
      },
      user ?? { lat: coords.lat, lng: coords.lng, diet: "nonveg", allergens: [] }
    );

    if (!result.ok) {
      return NextResponse.json(result, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("Get menu error:", err);
    return NextResponse.json({ error: "Failed to fetch menu" }, { status: 500 });
  }
}
