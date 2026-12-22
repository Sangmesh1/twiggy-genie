import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { updateCartItemQuantity } from "@/lib/services/cart";
import { updateCartItemSchema } from "@/lib/validators";

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = updateCartItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const cart = await updateCartItemQuantity(user, parsed.data.dish_id, parsed.data.quantity);
  return NextResponse.json({ ok: true, cart });
}
