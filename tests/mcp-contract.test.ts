import { describe, expect, it } from "vitest";
import { MCP_TOOL_NAMES } from "../src/lib/mcp-server";
import {
  evalTokenSchema,
  placeOrderInputSchema,
  searchRestaurantsInputSchema,
} from "../src/lib/validators";

describe("Required MCP & eval contract", () => {
  it("exposes the exact 8 required MCP tool names", () => {
    expect([...MCP_TOOL_NAMES].sort()).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
  });

  it("accepts the exact POST /api/eval/token profile payload", () => {
    const parsed = evalTokenSchema.safeParse({
      diet: "jain",
      allergens: ["peanut", "gluten"],
      city: "Mumbai",
      budget: 500,
    });
    expect(parsed.success).toBe(true);
    expect(evalTokenSchema.safeParse({ diet: "vegan" }).success).toBe(false);
  });

  it("requires confirmation_id on place_order", () => {
    expect(placeOrderInputSchema.safeParse({}).success).toBe(false);
    expect(placeOrderInputSchema.safeParse({ confirmation_id: "" }).success).toBe(false);
    expect(
      placeOrderInputSchema.safeParse({ confirmation_id: "cfm_abc123" }).success
    ).toBe(true);
  });

  it("validates search filter bounds", () => {
    expect(searchRestaurantsInputSchema.safeParse({ max_eta_minutes: 30, max_price: 300 }).success).toBe(true);
    expect(searchRestaurantsInputSchema.safeParse({ min_rating: 6 }).success).toBe(false);
    expect(searchRestaurantsInputSchema.safeParse({ limit: 50 }).success).toBe(false);
  });
});
