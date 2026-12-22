import crypto from "crypto";
import { query, queryOne, withTransaction } from "../db";
import {
  CANCELLABLE_STATUSES,
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD_INR,
  checkDishOrderable,
  computeCartHash,
  generateConfirmationId,
  hashToken,
  requiresHighValueConfirmation,
  simulateOrderLifecycle,
} from "../guardrails";
import type { Dish, OrderRecord, OrderStatus, Restaurant, UserProfile } from "../types";
import { viewCart } from "./cart";

interface ConfirmationRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  cart_hash: string;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  estimated_eta_minutes: number;
  requires_high_value_confirm: boolean;
  expires_at: string;
  used_at: string | null;
}

/**
 * Phase 1 of two-phase commit ordering:
 * Validates the user's cart against closed-restaurant, diet, and allergen guardrails,
 * stores a hashed single-use expiring confirmation_id bound to the exact cart hash,
 * and flags high-value orders (> ₹2,000) and personal budget overages.
 */
export async function previewOrder(user: UserProfile) {
  const cart = await viewCart(user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    return {
      ok: false as const,
      code: "EMPTY_CART" as const,
      message: "Your cart is empty. Add at least one dish before previewing an order.",
    };
  }

  const restaurant = await queryOne<Restaurant>(
    `SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
     FROM restaurants WHERE id = $1`,
    [cart.restaurant_id]
  );

  if (!restaurant) {
    return {
      ok: false as const,
      code: "RESTAURANT_NOT_FOUND" as const,
      message: "The restaurant in your cart could not be found.",
    };
  }

  // Re-verify every dish in the cart against live restaurant open status & user guardrails
  for (const item of cart.items) {
    const dish: Dish = {
      id: item.dish_id,
      restaurant_id: item.restaurant_id,
      name: item.dish_name,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      spice_level: item.spice_level,
      allergens: item.allergens,
      price: item.unit_price,
      prep_minutes: item.prep_minutes,
      rating: 0,
    };
    const check = checkDishOrderable(dish, restaurant, user);
    if (!check.ok) {
      return {
        ok: false as const,
        code: check.code!,
        message: check.message!,
        details: check.details,
      };
    }
  }

  const cartHash = computeCartHash(
    cart.restaurant_id,
    cart.items.map((i) => ({
      dish_id: i.dish_id,
      quantity: i.quantity,
      unit_price: i.unit_price,
    }))
  );

  const confirmationId = generateConfirmationId();
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  const highValue = requiresHighValueConfirmation(cart.total);
  const exceedsUserBudget = user.budget > 0 && cart.total > user.budget;

  const warnings: string[] = [];
  if (highValue) {
    warnings.push(
      `Order total ₹${cart.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit second confirmation is required (ask the user again mentioning ₹${cart.total}, then pass confirm_high_value: true).`
    );
  }
  if (exceedsUserBudget) {
    warnings.push(
      `Order total ₹${cart.total} exceeds your default budget of ₹${user.budget}.`
    );
  }

  await query(
    `INSERT INTO order_confirmations (
       id, token_hash, user_id, restaurant_id, cart_hash,
       subtotal, delivery_fee, total_amount, estimated_eta_minutes,
       requires_high_value_confirm, expires_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      `oc_${crypto.randomBytes(8).toString("hex")}`,
      hashToken(confirmationId),
      user.id,
      cart.restaurant_id,
      cartHash,
      cart.subtotal,
      cart.delivery_fee,
      cart.total,
      cart.estimated_eta_minutes ?? 30,
      highValue,
      expiresAt.toISOString(),
    ]
  );

  return {
    ok: true as const,
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: Math.floor(CONFIRMATION_TTL_MS / 1000),
    delivery_address: user.address || `${user.city} (default center)`,
    cart,
    requires_high_value_confirmation: highValue,
    exceeds_user_budget: exceedsUserBudget,
    warnings,
    next_step: highValue
      ? `Show this summary to the user and ask them to explicitly confirm placing an order of ₹${cart.total} (above ₹${HIGH_VALUE_THRESHOLD_INR}).`
      : "Show this summary to the user and wait for explicit confirmation ('yes') before calling place_order.",
  };
}

/**
 * Phase 2 of two-phase commit ordering:
 * Atomically validates confirmation_id (exists, belongs to user, unexpired, unused,
 * cart unchanged, restaurant open, high-value acknowledged) inside a DB transaction.
 */
export async function placeOrder(
  user: UserProfile,
  input: { confirmation_id: string; confirm_high_value?: boolean }
) {
  const rawConfirmationId = (input.confirmation_id ?? "").trim();
  if (!rawConfirmationId) {
    return {
      ok: false as const,
      code: "CONFIRMATION_REQUIRED" as const,
      message: "A valid confirmation_id from preview_order is required before calling place_order.",
    };
  }

  const tokenHash = hashToken(rawConfirmationId);

  return withTransaction(async (client) => {
    const cfmRes = await client.query<ConfirmationRow>(
      `SELECT id, user_id, restaurant_id, cart_hash, subtotal, delivery_fee,
              total_amount, estimated_eta_minutes, requires_high_value_confirm,
              expires_at, used_at
       FROM order_confirmations
       WHERE token_hash = $1
       FOR UPDATE`,
      [tokenHash]
    );
    const cfm = cfmRes.rows[0];

    if (!cfm || cfm.user_id !== user.id) {
      return {
        ok: false as const,
        code: "CONFIRMATION_INVALID" as const,
        message: "Invalid confirmation_id. Call preview_order first to generate a valid confirmation ID for your account.",
      };
    }

    if (cfm.used_at) {
      return {
        ok: false as const,
        code: "CONFIRMATION_ALREADY_USED" as const,
        message: "This confirmation_id has already been used. Call preview_order again for a new order.",
      };
    }

    if (new Date(cfm.expires_at).getTime() <= Date.now()) {
      return {
        ok: false as const,
        code: "CONFIRMATION_EXPIRED" as const,
        message: "This confirmation_id has expired (5-minute limit). Call preview_order again to refresh.",
      };
    }

    // Load live cart inside the same transaction
    const cartRows = await client.query<{
      dish_id: string;
      dish_name: string;
      restaurant_id: string;
      restaurant_name: string;
      restaurant_is_open: boolean;
      restaurant_open_hours: string;
      unit_price: number;
      quantity: number;
      veg_type: Dish["veg_type"];
      jain_friendly: boolean;
      spice_level: number;
      allergens: string[];
      prep_minutes: number;
    }>(
      `SELECT
         d.id AS dish_id, d.name AS dish_name,
         r.id AS restaurant_id, r.name AS restaurant_name,
         r.is_open AS restaurant_is_open, r.open_hours AS restaurant_open_hours,
         d.price AS unit_price, ci.quantity, d.veg_type, d.jain_friendly,
         d.spice_level, d.allergens, d.prep_minutes
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE ci.user_id = $1`,
      [user.id]
    );

    if (cartRows.rows.length === 0) {
      return {
        ok: false as const,
        code: "EMPTY_CART" as const,
        message: "Your cart is empty.",
      };
    }

    const first = cartRows.rows[0];
    const currentCartHash = computeCartHash(
      first.restaurant_id,
      cartRows.rows.map((r) => ({
        dish_id: r.dish_id,
        quantity: r.quantity,
        unit_price: r.unit_price,
      }))
    );

    if (currentCartHash !== cfm.cart_hash) {
      return {
        ok: false as const,
        code: "CART_CHANGED_AFTER_PREVIEW" as const,
        message: "Your cart changed after preview_order. Call preview_order again to get a fresh confirmation_id.",
      };
    }

    // Re-check restaurant open + diet + allergens at commit time
    for (const row of cartRows.rows) {
      const check = checkDishOrderable(
        {
          id: row.dish_id,
          restaurant_id: row.restaurant_id,
          name: row.dish_name,
          veg_type: row.veg_type,
          jain_friendly: row.jain_friendly,
          spice_level: row.spice_level,
          allergens: row.allergens ?? [],
          price: row.unit_price,
          prep_minutes: row.prep_minutes,
          rating: 0,
        },
        {
          id: row.restaurant_id,
          name: row.restaurant_name,
          city: user.city,
          cuisine: "",
          description: "",
          lat: user.lat,
          lng: user.lng,
          rating: 0,
          open_hours: row.restaurant_open_hours,
          is_open: row.restaurant_is_open,
          price_band: 1,
        },
        user
      );
      if (!check.ok) {
        return {
          ok: false as const,
          code: check.code!,
          message: check.message!,
          details: check.details,
        };
      }
    }

    // Deterministic high-value > ₹2,000 gate in code
    if (cfm.requires_high_value_confirm && input.confirm_high_value !== true) {
      return {
        ok: false as const,
        code: "HIGH_VALUE_CONFIRMATION_REQUIRED" as const,
        message: `Order total is ₹${cfm.total_amount} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user to explicitly confirm this high-value order again, then call place_order with confirm_high_value: true.`,
        details: {
          total_amount: cfm.total_amount,
          threshold: HIGH_VALUE_THRESHOLD_INR,
        },
      };
    }

    const orderId = `ord_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const placedAt = new Date().toISOString();
    const deliveryAddress = user.address || `${user.city} (default center)`;

    await client.query(
      `INSERT INTO orders (
         id, user_id, restaurant_id, restaurant_name,
         subtotal, delivery_fee, total, status,
         delivery_address, estimated_eta_minutes, confirmation_ref, placed_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PLACED',$8,$9,$10,$11,$11)`,
      [
        orderId,
        user.id,
        first.restaurant_id,
        first.restaurant_name,
        cfm.subtotal,
        cfm.delivery_fee,
        cfm.total_amount,
        deliveryAddress,
        cfm.estimated_eta_minutes,
        cfm.id,
        placedAt,
      ]
    );

    for (const row of cartRows.rows) {
      await client.query(
        `INSERT INTO order_items (
           order_id, dish_id, dish_name, unit_price, quantity, line_total,
           veg_type, jain_friendly, spice_level, allergens
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          orderId,
          row.dish_id,
          row.dish_name,
          row.unit_price,
          row.quantity,
          row.unit_price * row.quantity,
          row.veg_type,
          row.jain_friendly,
          row.spice_level,
          row.allergens ?? [],
        ]
      );
    }

    // Consume confirmation_id (single-use) & clear cart
    await client.query(`UPDATE order_confirmations SET used_at = NOW() WHERE id = $1`, [cfm.id]);
    await client.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
    await client.query(
      `UPDATE carts SET restaurant_id = NULL, updated_at = NOW() WHERE user_id = $1`,
      [user.id]
    );

    const sim = simulateOrderLifecycle(placedAt, null);
    return {
      ok: true as const,
      order: {
        id: orderId,
        user_id: user.id,
        restaurant_id: first.restaurant_id,
        restaurant_name: first.restaurant_name,
        items: cartRows.rows.map((r) => ({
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
        })),
        subtotal: cfm.subtotal,
        delivery_fee: cfm.delivery_fee,
        total: cfm.total_amount,
        status: sim.status,
        delivery_address: deliveryAddress,
        estimated_eta_minutes: cfm.estimated_eta_minutes,
        placed_at: placedAt,
        updated_at: placedAt,
        cancelled_at: null,
        timeline: sim.timeline,
      } satisfies OrderRecord,
    };
  });
}

async function hydrateOrder(row: {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  status: OrderStatus;
  delivery_address: string;
  estimated_eta_minutes: number;
  placed_at: string;
  updated_at: string;
  cancelled_at: string | null;
}): Promise<OrderRecord> {
  const sim = simulateOrderLifecycle(row.placed_at, row.cancelled_at);

  // Sync progressed status back to DB so queries always reflect current stage
  if (sim.status !== row.status) {
    await query(`UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1`, [
      row.id,
      sim.status,
    ]);
  }

  const items = await query<{
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
    veg_type: Dish["veg_type"];
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
  }>(
    `SELECT dish_id, dish_name, unit_price, quantity, line_total,
            veg_type, jain_friendly, spice_level, allergens
     FROM order_items WHERE order_id = $1 ORDER BY id ASC`,
    [row.id]
  );

  return {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    items: items.map((i) => ({
      ...i,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurant_name,
      prep_minutes: 15,
    })),
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    total: row.total,
    status: sim.status,
    delivery_address: row.delivery_address,
    estimated_eta_minutes: row.estimated_eta_minutes,
    placed_at: new Date(row.placed_at).toISOString(),
    updated_at: new Date().toISOString(),
    cancelled_at: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
    timeline: sim.timeline,
  };
}

export async function trackOrder(userId: string, orderId: string) {
  const row = await queryOne<{
    id: string;
    user_id: string;
    restaurant_id: string;
    restaurant_name: string;
    subtotal: number;
    delivery_fee: number;
    total: number;
    status: OrderStatus;
    delivery_address: string;
    estimated_eta_minutes: number;
    placed_at: string;
    updated_at: string;
    cancelled_at: string | null;
  }>(
    `SELECT id, user_id, restaurant_id, restaurant_name, subtotal, delivery_fee, total,
            status, delivery_address, estimated_eta_minutes, placed_at, updated_at, cancelled_at
     FROM orders
     WHERE UPPER(id) = UPPER($1) AND user_id = $2`,
    [orderId.trim(), userId]
  );

  if (!row) {
    return {
      ok: false as const,
      code: "ORDER_NOT_FOUND" as const,
      message: `Order "${orderId}" was not found for your account.`,
    };
  }

  return {
    ok: true as const,
    order: await hydrateOrder(row),
  };
}

export async function listUserOrders(userId: string, limit = 15): Promise<OrderRecord[]> {
  const rows = await query<{
    id: string;
    user_id: string;
    restaurant_id: string;
    restaurant_name: string;
    subtotal: number;
    delivery_fee: number;
    total: number;
    status: OrderStatus;
    delivery_address: string;
    estimated_eta_minutes: number;
    placed_at: string;
    updated_at: string;
    cancelled_at: string | null;
  }>(
    `SELECT id, user_id, restaurant_id, restaurant_name, subtotal, delivery_fee, total,
            status, delivery_address, estimated_eta_minutes, placed_at, updated_at, cancelled_at
     FROM orders
     WHERE user_id = $1
     ORDER BY placed_at DESC
     LIMIT $2`,
    [userId, limit]
  );

  return Promise.all(rows.map((r) => hydrateOrder(r)));
}

export async function cancelOrder(userId: string, orderId: string) {
  const tracked = await trackOrder(userId, orderId);
  if (!tracked.ok) return tracked;

  if (tracked.order.status === "CANCELLED") {
    return { ok: true as const, order: tracked.order, already_cancelled: true };
  }

  if (!CANCELLABLE_STATUSES.has(tracked.order.status)) {
    return {
      ok: false as const,
      code: "ORDER_NOT_CANCELLABLE" as const,
      message: `Order "${tracked.order.id}" is already ${tracked.order.status} and can no longer be cancelled.`,
      details: { current_status: tracked.order.status },
    };
  }

  const cancelledAt = new Date().toISOString();
  await query(
    `UPDATE orders SET status = 'CANCELLED', cancelled_at = $3, updated_at = $3
     WHERE id = $1 AND user_id = $2`,
    [tracked.order.id, userId, cancelledAt]
  );

  return trackOrder(userId, tracked.order.id);
}

/**
 * Preference memory helper (G2): returns top past ordered dishes for personalized greetings.
 */
export async function getUserUsualOrders(userId: string) {
  return query<{
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    order_count: string;
  }>(
    `SELECT
       oi.dish_id, oi.dish_name, o.restaurant_id, o.restaurant_name,
       COUNT(*)::text AS order_count
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE o.user_id = $1 AND o.status <> 'CANCELLED'
     GROUP BY oi.dish_id, oi.dish_name, o.restaurant_id, o.restaurant_name
     ORDER BY COUNT(*) DESC
     LIMIT 3`,
    [userId]
  );
}
