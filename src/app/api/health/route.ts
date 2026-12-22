import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";

export async function GET() {
  try {
    const rest = await queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM restaurants`);
    const dish = await queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM dishes`);
    return NextResponse.json({
      status: "ok",
      service: "twiggy-genie",
      restaurants: Number(rest?.cnt ?? 0),
      dishes: Number(dish?.cnt ?? 0),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Healthcheck error:", err);
    return NextResponse.json(
      {
        status: "degraded",
        service: "twiggy-genie",
        error: "Database not connected",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
