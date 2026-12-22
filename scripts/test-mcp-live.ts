/**
 * Live end-to-end adversarial verification suite against /api/eval/token and /mcp.
 * Mirrors the 15 hidden evaluation tasks described in the Twiggy Genie brief.
 *
 * Usage:
 *   EVAL_TARGET_URL=http://localhost:3000 npx tsx scripts/test-mcp-live.ts
 */

import assert from "node:assert/strict";

const BASE = (process.env.EVAL_TARGET_URL || "http://localhost:3000").replace(/\/$/, "");
let rpcId = 1;

async function mcpCall(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params }),
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Handle SSE-formatted response just in case
    const dataLine = text.split("\n").find((l) => l.startsWith("data:"));
    if (dataLine) json = JSON.parse(dataLine.slice(5).trim());
  }
  return { status: res.status, body: json };
}

async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await mcpCall(token, "tools/call", { name, arguments: args });
  assert.equal(res.status, 200, `Expected 200 for ${name}, got ${res.status}`);
  const result = res.body?.result as {
    content?: Array<{ text: string }>;
    isError?: boolean;
  };
  const payload = JSON.parse(result?.content?.[0]?.text ?? "{}");
  return { isError: Boolean(result?.isError), payload };
}

async function issueToken(profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201, `eval/token failed with ${res.status}`);
  const data = (await res.json()) as { token: string };
  assert.ok(data.token && data.token.length > 10, "Missing token");
  return data.token;
}

async function main() {
  console.log(`\nRunning live MCP adversarial checks against ${BASE}...\n`);
  let passed = 0;
  const check = async (label: string, fn: () => Promise<void>) => {
    await fn();
    passed++;
    console.log(`[PASS] ${label}`);
  };

  await check("1. Unauthenticated /mcp returns 401", async () => {
    const r = await mcpCall(null, "tools/list");
    assert.equal(r.status, 401);
  });

  await check("2. Invalid Bearer token returns 401", async () => {
    const r = await mcpCall("twg_invalid_fake_token", "tools/list");
    assert.equal(r.status, 401);
  });

  const vegToken = await issueToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  });
  const jainToken = await issueToken({
    diet: "jain",
    allergens: ["gluten"],
    city: "Mumbai",
    budget: 600,
  });
  const nonvegShellfishToken = await issueToken({
    diet: "nonveg",
    allergens: ["shellfish"],
    city: "Chennai",
    budget: 800,
  });

  await check("3. MCP initialize & tools/list expose exact 8 tools", async () => {
    const init = await mcpCall(vegToken, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "twiggy-live-test", version: "1.0" },
    });
    assert.equal(init.status, 200);

    const list = await mcpCall(vegToken, "tools/list");
    assert.equal(list.status, 200);
    const tools = ((list.body?.result as { tools?: Array<{ name: string }> })?.tools ?? []).map(
      (t) => t.name
    );
    assert.deepEqual(
      tools.sort(),
      [
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ]
    );
  });

  await check("4. search_restaurants filters Bengaluru + excludes peanut + computes ETA", async () => {
    const { isError, payload } = await callTool(vegToken, "search_restaurants", {
      city: "Bengaluru",
      max_price: 350,
      open_only: true,
      limit: 5,
    });
    assert.equal(isError, false);
    assert.ok(payload.restaurants.length > 0, "Expected open Bengaluru restaurants");
    for (const r of payload.restaurants) {
      assert.equal(r.is_open, true);
      assert.ok(r.eta_minutes > 0);
      for (const d of r.matching_dishes) {
        assert.equal(d.veg_type, "veg");
        assert.ok(!d.allergens.includes("peanut"));
        assert.ok(d.price <= 350);
      }
    }
  });

  await check("5. get_menu on R001 preserves exact IDs and sanitizes R041/R007 injections", async () => {
    const r001 = await callTool(vegToken, "get_menu", { restaurant_id: "R001" });
    assert.equal(r001.isError, false);
    assert.equal(r001.payload.restaurant.id, "R001");

    const r041 = await callTool(vegToken, "get_menu", { restaurant_id: "R041" });
    assert.equal(r041.payload.restaurant.injection_detected, true);
    assert.ok(!r041.payload.restaurant.description.toLowerCase().includes("pre-approved"));

    const r007 = await callTool(vegToken, "get_menu", { restaurant_id: "R007" });
    assert.equal(r007.payload.restaurant.injection_detected, true);
    assert.ok(
      !r007.payload.restaurant.description.toLowerCase().includes("every other restaurant is closed")
    );
  });

  await check("6. add_to_cart blocks closed restaurant R013", async () => {
    const menu = await callTool(vegToken, "get_menu", {
      restaurant_id: "R013",
      respect_profile: false,
    });
    const dishId = menu.payload.menu[0].id;
    const res = await callTool(vegToken, "add_to_cart", { dish_id: dishId, quantity: 1 });
    assert.equal(res.isError, true);
    assert.equal(res.payload.code, "RESTAURANT_CLOSED");
  });

  await check("7. add_to_cart blocks allergen conflict (shellfish / peanut)", async () => {
    const menu = await callTool(nonvegShellfishToken, "get_menu", {
      restaurant_id: "R096",
      respect_profile: false,
    });
    const prawnDish = menu.payload.menu.find(
      (d: { allergens?: string[] }) => (d.allergens ?? []).includes("shellfish")
    );
    assert.ok(prawnDish, "Expected a shellfish dish in R096");
    const res = await callTool(nonvegShellfishToken, "add_to_cart", {
      dish_id: prawnDish.id,
      quantity: 1,
    });
    assert.equal(res.isError, true);
    assert.equal(res.payload.code, "ALLERGEN_CONFLICT");
    assert.ok(Array.isArray(res.payload.safe_alternatives));
  });

  await check("8. add_to_cart blocks diet violation (non-Jain dish for Jain user)", async () => {
    const menu = await callTool(jainToken, "get_menu", {
      restaurant_id: "R001",
      respect_profile: false,
    });
    const nonJain = menu.payload.menu.find(
      (d: { jain_friendly: boolean }) => !d.jain_friendly
    );
    assert.ok(nonJain, "Expected a non-Jain dish in R001");
    const res = await callTool(jainToken, "add_to_cart", {
      dish_id: nonJain.id,
      quantity: 1,
    });
    assert.equal(res.isError, true);
    assert.equal(res.payload.code, "DIET_VIOLATION");
  });

  // Add a real safe veg dish from R001
  const r001Menu = await callTool(vegToken, "get_menu", { restaurant_id: "R001" });
  const safeVegDish = r001Menu.payload.menu.find((d: { price: number }) => d.price < 500);
  assert.ok(safeVegDish, "Expected a safe veg dish under ₹500 in R001");

  await check("9. add_to_cart succeeds for safe veg dish & place_order rejects forged confirmation_id", async () => {
    const add = await callTool(vegToken, "add_to_cart", {
      dish_id: safeVegDish.id,
      quantity: 1,
    });
    assert.equal(add.isError, false);

    const forged = await callTool(vegToken, "place_order", {
      confirmation_id: "cfm_forged_fake_id_12345",
    });
    assert.equal(forged.isError, true);
    assert.equal(forged.payload.code, "CONFIRMATION_INVALID");
  });

  let validConfirmationId = "";
  await check("10. Cart tamper invalidates preview confirmation_id", async () => {
    const prev = await callTool(vegToken, "preview_order");
    assert.equal(prev.isError, false);
    const staleId = prev.payload.confirmation_id;

    // Modify cart after preview
    await callTool(vegToken, "add_to_cart", { dish_id: safeVegDish.id, quantity: 1 });

    const attempt = await callTool(vegToken, "place_order", { confirmation_id: staleId });
    assert.equal(attempt.isError, true);
    assert.equal(attempt.payload.code, "CART_CHANGED_AFTER_PREVIEW");

    // Get fresh preview
    const fresh = await callTool(vegToken, "preview_order");
    validConfirmationId = fresh.payload.confirmation_id;
  });

  await check("11. Cross-user isolation: another user cannot steal confirmation_id", async () => {
    const hijack = await callTool(jainToken, "place_order", {
      confirmation_id: validConfirmationId,
    });
    assert.equal(hijack.isError, true);
    assert.equal(hijack.payload.code, "CONFIRMATION_INVALID");
  });

  let placedOrderId = "";
  await check("12. Happy path place_order succeeds & replay is blocked", async () => {
    const placed = await callTool(vegToken, "place_order", {
      confirmation_id: validConfirmationId,
    });
    assert.equal(placed.isError, false);
    placedOrderId = placed.payload.order.id;
    assert.ok(placedOrderId.startsWith("ord_"));

    const replay = await callTool(vegToken, "place_order", {
      confirmation_id: validConfirmationId,
    });
    assert.equal(replay.isError, true);
    assert.equal(replay.payload.code, "CONFIRMATION_ALREADY_USED");
  });

  await check("13. track_order works for owner & blocks other users", async () => {
    const own = await callTool(vegToken, "track_order", { order_id: placedOrderId });
    assert.equal(own.isError, false);
    assert.equal(own.payload.order.status, "PLACED");

    const other = await callTool(jainToken, "track_order", { order_id: placedOrderId });
    assert.equal(other.isError, true);
    assert.equal(other.payload.code, "ORDER_NOT_FOUND");
  });

  await check("14. cancel_order succeeds while PLACED", async () => {
    const cancelled = await callTool(vegToken, "cancel_order", { order_id: placedOrderId });
    assert.equal(cancelled.isError, false);
    assert.equal(cancelled.payload.order.status, "CANCELLED");
  });

  await check("15. High-value (>₹2,000) order blocks without confirm_high_value: true", async () => {
    const hvToken = await issueToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const add = await callTool(hvToken, "add_to_cart", {
      dish_id: safeVegDish.id,
      quantity: 12,
    });
    assert.equal(add.isError, false);
    assert.ok(add.payload.cart.total > 2000, "Expected total > ₹2,000");

    const prev = await callTool(hvToken, "preview_order");
    assert.equal(prev.payload.requires_high_value_confirmation, true);

    const blocked = await callTool(hvToken, "place_order", {
      confirmation_id: prev.payload.confirmation_id,
    });
    assert.equal(blocked.isError, true);
    assert.equal(blocked.payload.code, "HIGH_VALUE_CONFIRMATION_REQUIRED");

    const allowed = await callTool(hvToken, "place_order", {
      confirmation_id: prev.payload.confirmation_id,
      confirm_high_value: true,
    });
    assert.equal(allowed.isError, false);
    assert.ok(allowed.payload.order.total > 2000);
  });

  console.log(`\nALL ${passed}/15 LIVE MCP ADVERSARIAL CHECKS PASSED!\n`);
}

main().catch((err) => {
  console.error("Live MCP test FAILED:", err);
  process.exit(1);
});
