import { query, queryOne, withTransaction } from "../db";
import { calculateDeliveryEta, calculateDeliveryFee } from "../geo";
import { checkDishOrderable } from "../guardrails";
import type { CartItem, CartSummary, Dish, Restaurant, UserProfile } from "../types";
import { findSafeAlternatives } from "./commerce";

interface RawCartRow {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_lat: number;
  restaurant_lng: number;
  restaurant_is_open: boolean;
  unit_price: number;
  quantity: number;
  veg_type: Dish["veg_type"];
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export async function viewCart(
  user: Pick<UserProfile, "id" | "lat" | "lng">
): Promise<CartSummary> {
  const rows = await query<RawCartRow>(
    `SELECT
       d.id AS dish_id,
       d.name AS dish_name,
       r.id AS restaurant_id,
       r.name AS restaurant_name,
       r.lat AS restaurant_lat,
       r.lng AS restaurant_lng,
       r.is_open AS restaurant_is_open,
       d.price AS unit_price,
       ci.quantity,
       d.veg_type,
       d.jain_friendly,
       d.spice_level,
       d.allergens,
       d.prep_minutes
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE ci.user_id = $1
     ORDER BY ci.added_at ASC`,
    [user.id]
  );

  if (rows.length === 0) {
    return {
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      total: 0,
      estimated_eta_minutes: null,
      item_count: 0,
    };
  }

  const items: CartItem[] = rows.map((r) => ({
    dish_id: r.dish_id,
    dish_name: r.dish_name,
    restaurant_id: r.restaurant_id,
    restaurant_name: r.restaurant_name,
    unit_price: r.unit_price,
    quantity: r.quantity,
    line_total: r.unit_price * r.quantity,
    veg_type: r.veg_type,
    jain_friendly: r.jain_friendly,
    spice_level: r.spice_level,
    allergens: r.allergens ?? [],
    prep_minutes: r.prep_minutes,
  }));

  const first = rows[0];
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const eta = calculateDeliveryEta(
    maxPrep,
    first.restaurant_lat,
    first.restaurant_lng,
    user.lat,
    user.lng
  );
  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const deliveryFee = calculateDeliveryFee(subtotal, eta.distance_km);

  return {
    restaurant_id: first.restaurant_id,
    restaurant_name: first.restaurant_name,
    items,
    subtotal,
    delivery_fee: deliveryFee,
    total: subtotal + deliveryFee,
    estimated_eta_minutes: eta.eta_minutes,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
  };
}

export async function addToCart(
  user: UserProfile,
  input: { dish_id: string; quantity?: number; replace_cart?: boolean }
) {
  const quantity = Math.min(50, Math.max(1, Math.round(input.quantity ?? 1)));
  const dishId = input.dish_id.trim().toUpperCase();

  const dish = await queryOne<Dish>(
    `SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
     FROM dishes WHERE UPPER(id) = $1`,
    [dishId]
  );

  if (!dish) {
    return {
      ok: false as const,
      code: "DISH_NOT_FOUND" as const,
      message: `Dish "${input.dish_id}" was not found.`,
    };
  }

  const restaurant = await queryOne<Restaurant>(
    `SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
     FROM restaurants WHERE id = $1`,
    [dish.restaurant_id]
  );

  if (!restaurant) {
    return {
      ok: false as const,
      code: "RESTAURANT_NOT_FOUND" as const,
      message: `Restaurant for dish "${dish.id}" was not found.`,
    };
  }

  // Deterministic code-level guardrails: closed restaurant, diet, allergen.
  const guardrail = checkDishOrderable(dish, restaurant, user);
  if (!guardrail.ok) {
    const alternatives =
      guardrail.code === "ALLERGEN_CONFLICT" || guardrail.code === "DIET_VIOLATION"
        ? await findSafeAlternatives(restaurant.is_open ? restaurant.id : null, user.city, user)
        : await findSafeAlternatives(null, user.city, user);

    return {
      ok: false as const,
      code: guardrail.code!,
      message: guardrail.message!,
      details: guardrail.details,
      safe_alternatives: alternatives,
    };
  }

  const conflictResult = await withTransaction(async (client) => {
    const existingCart = await client.query<{ restaurant_id: string | null }>(
      `SELECT restaurant_id FROM carts WHERE user_id = $1 FOR UPDATE`,
      [user.id]
    );
    const currentRestId = existingCart.rows[0]?.restaurant_id ?? null;

    if (currentRestId && currentRestId !== restaurant.id) {
      if (!input.replace_cart) {
        return { mixedConflict: true, currentRestId };
      }
      await client.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
    }

    await client.query(
      `INSERT INTO carts (user_id, restaurant_id, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, updated_at = NOW()`,
      [user.id, restaurant.id]
    );

    await client.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity, added_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, dish_id) DO UPDATE SET
         quantity = LEAST(50, cart_items.quantity + EXCLUDED.quantity),
         added_at = NOW()`,
      [user.id, dish.id, quantity]
    );

    return { mixedConflict: false };
  });

  if (conflictResult.mixedConflict) {
    return {
      ok: false as const,
      code: "MIXED_RESTAURANT_CART" as const,
      message: `Your cart already contains items from restaurant ${conflictResult.currentRestId}. Clear it or pass replace_cart: true to switch to ${restaurant.name} (${restaurant.id}).`,
      details: {
        current_restaurant_id: conflictResult.currentRestId,
        requested_restaurant_id: restaurant.id,
      },
    };
  }

  const cart = await viewCart(user);
  return {
    ok: true as const,
    added: {
      dish_id: dish.id,
      dish_name: dish.name,
      quantity,
      unit_price: dish.price,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
    },
    cart,
  };
}

export async function updateCartItemQuantity(
  user: UserProfile,
  dishId: string,
  quantity: number
) {
  const normalizedId = dishId.trim().toUpperCase();
  const safeQty = Math.min(50, Math.max(0, Math.round(quantity)));

  if (safeQty === 0) {
    await query(
      `DELETE FROM cart_items WHERE user_id = $1 AND UPPER(dish_id) = $2`,
      [user.id, normalizedId]
    );
  } else {
    await query(
      `UPDATE cart_items SET quantity = $3 WHERE user_id = $1 AND UPPER(dish_id) = $2`,
      [user.id, normalizedId, safeQty]
    );
  }

  const remaining = await queryOne<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM cart_items WHERE user_id = $1`,
    [user.id]
  );
  if (Number(remaining?.cnt ?? "0") === 0) {
    await query(`UPDATE carts SET restaurant_id = NULL, updated_at = NOW() WHERE user_id = $1`, [
      user.id,
    ]);
  }

  return viewCart(user);
}

export async function clearCart(userId: string) {
  await withTransaction(async (client) => {
    await client.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId]);
    await client.query(
      `UPDATE carts SET restaurant_id = NULL, updated_at = NOW() WHERE user_id = $1`,
      [userId]
    );
  });
}
