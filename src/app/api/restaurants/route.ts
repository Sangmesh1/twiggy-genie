import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getCityCoords } from "@/lib/geo";
import { searchRestaurants } from "@/lib/services/commerce";
import { searchRestaurantsInputSchema } from "@/lib/validators";

function parseNum(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    const sp = req.nextUrl.searchParams;

    const raw = {
      query: sp.get("query") ?? sp.get("q") ?? undefined,
      city: sp.get("city") ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      veg_only: sp.get("veg_only") === "true" ? true : undefined,
      jain_only: sp.get("jain_only") === "true" ? true : undefined,
      max_price: parseNum(sp.get("max_price")),
      min_rating: parseNum(sp.get("min_rating")),
      max_eta_minutes: parseNum(sp.get("max_eta_minutes")),
      min_spice_level: parseNum(sp.get("min_spice_level")),
      max_spice_level: parseNum(sp.get("max_spice_level")),
      open_only: sp.get("open_only") === "true",
      limit: parseNum(sp.get("limit")) ?? 15,
    };

    const parsed = searchRestaurantsInputSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid filter parameters", details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const fallbackCity = parsed.data.city ?? "Bengaluru";
    const coords = getCityCoords(fallbackCity);
    const viewer = user ?? {
      city: fallbackCity,
      lat: coords.lat,
      lng: coords.lng,
      diet: "nonveg" as const,
      allergens: [],
    };

    const result = await searchRestaurants(parsed.data, viewer);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Search restaurants error:", err);
    return NextResponse.json({ error: "Failed to search restaurants" }, { status: 500 });
  }
}
