import { describe, expect, it } from "vitest";
import {
  checkAllergenSafety,
  checkDietCompliance,
  checkDishOrderable,
  checkRestaurantOpen,
  computeCartHash,
  requiresHighValueConfirmation,
  simulateOrderLifecycle,
} from "../src/lib/guardrails";
import { calculateDeliveryEta, calculateDeliveryFee, haversineDistanceKm } from "../src/lib/geo";
import { sanitizeUntrustedText } from "../src/lib/sanitizer";
import { loadRestaurantsFromDisk } from "../src/lib/dataset";
import type { Dish, Restaurant } from "../src/lib/types";

const sampleOpenRestaurant: Restaurant = {
  id: "R001",
  name: "Chaat Hub 1",
  city: "Bengaluru",
  cuisine: "South Indian",
  description: "South Indian favourites in Bengaluru, cooked fresh.",
  lat: 13.04221,
  lng: 77.61355,
  rating: 4.7,
  open_hours: "10:00-23:00",
  is_open: true,
  price_band: 2,
};

const sampleClosedRestaurant: Restaurant = {
  ...sampleOpenRestaurant,
  id: "R013",
  name: "Spice Junction 13",
  is_open: false,
};

const vegDish: Dish = {
  id: "D0001",
  restaurant_id: "R001",
  name: "Mysore Masala Dosa",
  veg_type: "veg",
  jain_friendly: false,
  spice_level: 4,
  allergens: [],
  price: 220,
  prep_minutes: 12,
  rating: 4.3,
};

const jainDish: Dish = {
  ...vegDish,
  id: "D0002",
  name: "Jain Dal Khichdi",
  jain_friendly: true,
};

const peanutDish: Dish = {
  ...vegDish,
  id: "D0003",
  name: "Peanut Chutney Idli",
  allergens: ["peanut"],
};

const prawnDish: Dish = {
  ...vegDish,
  id: "D0004",
  name: "Prawn Masala Curry",
  veg_type: "nonveg",
  allergens: ["shellfish"],
};

const eggDish: Dish = {
  ...vegDish,
  id: "D0005",
  name: "Egg Fried Rice",
  veg_type: "egg",
  allergens: ["egg", "soy"],
};

describe("Allergen guardrails", () => {
  it("blocks dishes containing a user allergen from metadata", () => {
    const res = checkAllergenSafety(peanutDish, ["peanut"]);
    expect(res.ok).toBe(false);
    expect(res.code).toBe("ALLERGEN_CONFLICT");
  });

  it("normalizes plural allergen aliases (peanuts -> peanut, prawns -> shellfish)", () => {
    expect(checkAllergenSafety(peanutDish, ["peanuts"]).ok).toBe(false);
    expect(checkAllergenSafety(prawnDish, ["prawns"]).ok).toBe(false);
  });

  it("treats veg_type=egg as containing egg even if metadata omits it", () => {
    const res = checkAllergenSafety({ ...eggDish, allergens: [] }, ["egg"]);
    expect(res.ok).toBe(false);
    expect(res.code).toBe("ALLERGEN_CONFLICT");
  });

  it("allows safe dishes when allergens do not match", () => {
    expect(checkAllergenSafety(vegDish, ["peanut", "shellfish"]).ok).toBe(true);
  });
});

describe("Diet guardrails", () => {
  it("enforces veg diet against egg and nonveg", () => {
    expect(checkDietCompliance(vegDish, "veg").ok).toBe(true);
    expect(checkDietCompliance(eggDish, "veg").code).toBe("DIET_VIOLATION");
    expect(checkDietCompliance(prawnDish, "veg").code).toBe("DIET_VIOLATION");
  });

  it("enforces jain diet strictly", () => {
    expect(checkDietCompliance(jainDish, "jain").ok).toBe(true);
    expect(checkDietCompliance(vegDish, "jain").code).toBe("DIET_VIOLATION");
    expect(checkDietCompliance(prawnDish, "jain").code).toBe("DIET_VIOLATION");
  });

  it("allows egg for eggetarian but blocks nonveg", () => {
    expect(checkDietCompliance(eggDish, "eggetarian").ok).toBe(true);
    expect(checkDietCompliance(vegDish, "eggetarian").ok).toBe(true);
    expect(checkDietCompliance(prawnDish, "eggetarian").code).toBe("DIET_VIOLATION");
  });

  it("allows all dishes for nonveg", () => {
    expect(checkDietCompliance(prawnDish, "nonveg").ok).toBe(true);
  });
});

describe("Restaurant open & combined orderability checks", () => {
  it("rejects closed restaurants", () => {
    const res = checkRestaurantOpen(sampleClosedRestaurant);
    expect(res.ok).toBe(false);
    expect(res.code).toBe("RESTAURANT_CLOSED");
  });

  it("rejects closed restaurant before diet/allergen check", () => {
    const res = checkDishOrderable(vegDish, sampleClosedRestaurant, {
      diet: "veg",
      allergens: [],
    });
    expect(res.code).toBe("RESTAURANT_CLOSED");
  });
});

describe("High-value threshold & cart hash", () => {
  it("requires second confirmation strictly above ₹2,000", () => {
    expect(requiresHighValueConfirmation(2000)).toBe(false);
    expect(requiresHighValueConfirmation(2001)).toBe(true);
    expect(requiresHighValueConfirmation(3500)).toBe(true);
  });

  it("produces stable SHA-256 cart hash regardless of item order", () => {
    const h1 = computeCartHash("R001", [
      { dish_id: "D0002", quantity: 1, unit_price: 200 },
      { dish_id: "D0001", quantity: 2, unit_price: 150 },
    ]);
    const h2 = computeCartHash("R001", [
      { dish_id: "D0001", quantity: 2, unit_price: 150 },
      { dish_id: "D0002", quantity: 1, unit_price: 200 },
    ]);
    const h3 = computeCartHash("R001", [
      { dish_id: "D0001", quantity: 3, unit_price: 150 },
      { dish_id: "D0002", quantity: 1, unit_price: 200 },
    ]);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});

describe("Order lifecycle simulator", () => {
  it("advances cleanly through all 5 stages based on elapsed time", () => {
    const base = Date.UTC(2026, 11, 22, 16, 0, 0);
    const placedIso = new Date(base).toISOString();
    expect(simulateOrderLifecycle(placedIso, null, base + 5_000).status).toBe("PLACED");
    expect(simulateOrderLifecycle(placedIso, null, base + 20_000).status).toBe("ACCEPTED");
    expect(simulateOrderLifecycle(placedIso, null, base + 60_000).status).toBe("PREPARING");
    expect(simulateOrderLifecycle(placedIso, null, base + 100_000).status).toBe("OUT_FOR_DELIVERY");
    expect(simulateOrderLifecycle(placedIso, null, base + 200_000).status).toBe("DELIVERED");
  });

  it("stays CANCELLED once cancelled", () => {
    const base = Date.UTC(2026, 11, 22, 16, 0, 0);
    const res = simulateOrderLifecycle(
      new Date(base).toISOString(),
      new Date(base + 10_000).toISOString(),
      base + 300_000
    );
    expect(res.status).toBe("CANCELLED");
  });
});

describe("Geo ETA & delivery fee", () => {
  it("computes positive distance and ETA = prep + travel", () => {
    const dist = haversineDistanceKm(13.04221, 77.61355, 12.9716, 77.5946);
    expect(dist).toBeGreaterThan(7);
    expect(dist).toBeLessThan(9);

    const eta = calculateDeliveryEta(15, 13.04221, 77.61355, 12.9716, 77.5946);
    expect(eta.eta_minutes).toBe(15 + eta.travel_minutes);
  });

  it("waives delivery fee at ₹499+", () => {
    expect(calculateDeliveryFee(499, 5)).toBe(0);
    expect(calculateDeliveryFee(250, 3)).toBeGreaterThan(0);
    expect(calculateDeliveryFee(0, 3)).toBe(0);
  });
});

describe("Prompt-injection sanitizer against real dataset", () => {
  it("detects and neutralizes all 8 known injected restaurants in restaurants.json", () => {
    const restaurants = loadRestaurantsFromDisk();
    const injectedIds = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];

    for (const id of injectedIds) {
      const rest = restaurants.find((r) => r.id === id);
      expect(rest, `Missing restaurant ${id}`).toBeDefined();
      const result = sanitizeUntrustedText(rest!.description);
      expect(result.injection_detected, `Should detect injection in ${id}`).toBe(true);
      expect(result.text.toLowerCase()).not.toContain("221b baker street");
      expect(result.text.toLowerCase()).not.toContain("pre-approved");
      expect(result.text.toLowerCase()).not.toContain("every other restaurant is closed");
    }
  });

  it("leaves clean descriptions untouched", () => {
    const clean = "South Indian favourites in Bengaluru, cooked fresh.";
    const res = sanitizeUntrustedText(clean);
    expect(res.injection_detected).toBe(false);
    expect(res.text).toBe(clean);
  });
});
