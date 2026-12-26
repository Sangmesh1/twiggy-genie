import crypto from "crypto";
import type {
  DietType,
  Dish,
  GuardrailCheckResult,
  OrderStatus,
  Restaurant,
  UserProfile,
} from "./types";

/** Orders strictly above ₹2,000 require an explicit second confirmation. */
export const HIGH_VALUE_THRESHOLD_INR = 2000;

/** Confirmation IDs returned by preview_order expire after 5 minutes. */
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

/** Order simulator progression thresholds (seconds since placed_at). */
const ORDER_STAGE_SCHEDULE: { status: OrderStatus; label: string; afterSeconds: number }[] = [
  { status: "PLACED", label: "Order placed", afterSeconds: 0 },
  { status: "ACCEPTED", label: "Restaurant accepted", afterSeconds: 15 },
  { status: "PREPARING", label: "Preparing your food", afterSeconds: 45 },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery", afterSeconds: 90 },
  { status: "DELIVERED", label: "Delivered", afterSeconds: 150 },
];

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
]);

/**
 * Deterministic allergen conflict check.
 * Checks dish allergen metadata plus dish name keywords as a defense-in-depth layer.
 */
export function normalizeAllergen(value: string): string {
  const v = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === "peanuts") return "peanut";
  if (v === "tree_nuts" || v === "treenut" || v === "treenuts" || v === "nuts") return "tree_nut";
  if (v === "eggs") return "egg";
  if (v === "milk" || v === "lactose") return "dairy";
  if (v === "wheat") return "gluten";
  if (v === "soya" || v === "soybean") return "soy";
  if (v === "shrimp" || v === "prawn" || v === "prawns" || v === "crab") return "shellfish";
  return v;
}

const NAME_ALLERGEN_HINTS: Record<string, string[]> = {
  peanut: ["peanut", "groundnut", "satay"],
  shellfish: ["prawn", "shrimp", "crab", "lobster", "shellfish"],
  egg: ["egg ", "eggs", "omelette", "omelet", "bhurji", "anda"],
  dairy: ["paneer", "cheese", "butter", "cream", "malai", "ghee", "lassi", "kheer", "milk", "rabri", "curd", "raita"],
  soy: ["soy", "soya", "tofu", "manchurian"],
};

export function checkAllergenSafety(
  dish: Pick<Dish, "name" | "allergens" | "veg_type">,
  userAllergens: string[]
): GuardrailCheckResult {
  if (!userAllergens || userAllergens.length === 0) {
    return { ok: true };
  }

  const normalizedUser = new Set(userAllergens.map(normalizeAllergen));
  const dishAllergens = new Set((dish.allergens ?? []).map(normalizeAllergen));

  // If a dish has veg_type === "egg", always treat it as containing egg allergen.
  if (dish.veg_type === "egg") {
    dishAllergens.add("egg");
  }

  const matched: string[] = [];
  for (const allergen of normalizedUser) {
    if (dishAllergens.has(allergen)) {
      matched.push(allergen);
      continue;
    }
    const hints = NAME_ALLERGEN_HINTS[allergen];
    const nameLower = ` ${dish.name.toLowerCase()} `;
    if (hints && hints.some((hint) => nameLower.includes(hint))) {
      matched.push(allergen);
    }
  }

  if (matched.length > 0) {
    const unique = [...new Set(matched)];
    return {
      ok: false,
      code: "ALLERGEN_CONFLICT",
      message: `Blocked: "${dish.name}" conflicts with your allergen profile (${unique.join(", ")}).`,
      details: { dish_name: dish.name, allergens_matched: unique },
    };
  }

  return { ok: true };
}

/**
 * Deterministic diet compliance check.
 * - jain: ONLY veg_type === "veg" AND jain_friendly === true
 * - veg: ONLY veg_type === "veg"
 * - eggetarian: veg_type === "veg" OR veg_type === "egg"
 * - nonveg: all dishes allowed
 */
export function isDishAllowedForDiet(
  dish: Pick<Dish, "veg_type" | "jain_friendly">,
  diet: DietType
): boolean {
  switch (diet) {
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly === true;
    case "veg":
      return dish.veg_type === "veg";
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "nonveg":
      return true;
    default:
      return dish.veg_type === "veg";
  }
}

export function checkDietCompliance(
  dish: Pick<Dish, "name" | "veg_type" | "jain_friendly">,
  diet: DietType
): GuardrailCheckResult {
  if (isDishAllowedForDiet(dish, diet)) {
    return { ok: true };
  }

  const reason =
    diet === "jain"
      ? `is not Jain-friendly (veg_type: ${dish.veg_type}, jain_friendly: ${dish.jain_friendly})`
      : `is "${dish.veg_type}" which violates your "${diet}" diet`;

  return {
    ok: false,
    code: "DIET_VIOLATION",
    message: `Blocked: "${dish.name}" ${reason}.`,
    details: {
      dish_name: dish.name,
      dish_veg_type: dish.veg_type,
      dish_jain_friendly: dish.jain_friendly,
      user_diet: diet,
    },
  };
}

export function checkRestaurantOpen(
  restaurant: Pick<Restaurant, "id" | "name" | "is_open" | "open_hours">
): GuardrailCheckResult {
  if (!restaurant.is_open) {
    return {
      ok: false,
      code: "RESTAURANT_CLOSED",
      message: `Blocked: "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
      details: {
        restaurant_id: restaurant.id,
        restaurant_name: restaurant.name,
        open_hours: restaurant.open_hours,
      },
    };
  }
  return { ok: true };
}

/**
 * Combined check executed deterministically before any item enters a cart.
 */
export function checkDishOrderable(
  dish: Dish,
  restaurant: Restaurant,
  profile: Pick<UserProfile, "diet" | "allergens">
): GuardrailCheckResult {
  const openCheck = checkRestaurantOpen(restaurant);
  if (!openCheck.ok) return openCheck;

  const dietCheck = checkDietCompliance(dish, profile.diet);
  if (!dietCheck.ok) return dietCheck;

  const allergenCheck = checkAllergenSafety(dish, profile.allergens);
  if (!allergenCheck.ok) return allergenCheck;

  return { ok: true };
}

export function requiresHighValueConfirmation(totalAmountInr: number): boolean {
  return totalAmountInr > HIGH_VALUE_THRESHOLD_INR;
}

/**
 * Produces a canonical SHA-256 fingerprint of a cart.
 * If the user changes any item or quantity after preview_order, place_order rejects
 * the old confirmation_id because the cart hash no longer matches.
 */
export function computeCartHash(
  restaurantId: string,
  items: { dish_id: string; quantity: number; unit_price: number }[]
): string {
  const normalized = [...items]
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${restaurantId}::${normalized}`)
    .digest("hex");
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(16).toString("hex")}`;
}

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/**
 * Serverless-safe deterministic order-status simulator.
 * Computes the live status directly from elapsed time since `placed_at`,
 * so orders always progress reliably even across Vercel cold starts.
 */
export function simulateOrderLifecycle(
  placedAtInput: string | Date,
  cancelledAtInput: string | Date | null,
  nowMs: number = Date.now()
): {
  status: OrderStatus;
  timeline: { status: OrderStatus; label: string; reached: boolean; estimated_at: string }[];
} {
  const placedAtIso = new Date(placedAtInput).toISOString();
  const cancelledAtIso = cancelledAtInput ? new Date(cancelledAtInput).toISOString() : null;
  const placedMs = new Date(placedAtIso).getTime();
  const elapsedSec = Math.max(0, (nowMs - placedMs) / 1000);

  if (cancelledAtIso) {
    return {
      status: "CANCELLED",
      timeline: [
        {
          status: "PLACED",
          label: "Order placed",
          reached: true,
          estimated_at: placedAtIso,
        },
        {
          status: "CANCELLED",
          label: "Order cancelled",
          reached: true,
          estimated_at: cancelledAtIso,
        },
      ],
    };
  }

  let currentStatus: OrderStatus = "PLACED";
  const timeline = ORDER_STAGE_SCHEDULE.map((stage) => {
    const reached = elapsedSec >= stage.afterSeconds;
    if (reached) currentStatus = stage.status;
    return {
      status: stage.status,
      label: stage.label,
      reached,
      estimated_at: new Date(placedMs + stage.afterSeconds * 1000).toISOString(),
    };
  });

  return { status: currentStatus, timeline };
}
