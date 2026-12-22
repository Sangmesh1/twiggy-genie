import { z } from "zod";

export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

export const signupSchema = z.object({
  email: z.string().email("Enter a valid email address").max(200),
  password: z.string().min(6, "Password must be at least 6 characters").max(100),
  name: z.string().min(1, "Name is required").max(120),
  address: z.string().max(300).optional().default(""),
  city: z.string().min(2).max(80).optional().default("Bengaluru"),
  diet: dietSchema.optional().default("veg"),
  allergens: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
  budget: z.number().int().min(0).max(50000).optional().default(500),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const profileUpdateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  address: z.string().max(300).optional(),
  city: z.string().min(2).max(80).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: dietSchema.optional(),
  allergens: z.array(z.string().min(1).max(40)).max(20).optional(),
  budget: z.number().int().min(0).max(50000).optional(),
});

/**
 * Exact contract required by India AI Open automated tests:
 * POST /api/eval/token
 * {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 */
export const evalTokenSchema = z.object({
  diet: dietSchema.default("veg"),
  allergens: z.array(z.string().min(1).max(40)).default([]),
  city: z.string().min(2).max(80).default("Bengaluru"),
  budget: z.number().int().min(0).max(50000).default(500),
  address: z.string().max(300).optional(),
  name: z.string().max(120).optional(),
});

export const searchRestaurantsInputSchema = z.object({
  query: z.string().max(150).optional().describe("Free-text search over restaurant name, cuisine, or dish name."),
  city: z.string().max(80).optional().describe("Filter by city (defaults to user's profile city if omitted)."),
  cuisine: z.string().max(80).optional().describe("Filter by cuisine, e.g. South Indian, Chinese, Biryani, Desserts, North Indian, Healthy, Seafood, Street Food."),
  veg_only: z.boolean().optional().describe("If true, only include restaurants with dishes matching veg/jain diet."),
  jain_only: z.boolean().optional().describe("If true, only include restaurants with Jain-friendly dishes."),
  max_price: z.number().positive().optional().describe("Only include restaurants with matching dishes priced at or below this INR amount."),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0 to 5)."),
  max_eta_minutes: z.number().positive().optional().describe("Maximum estimated delivery ETA in minutes (prep time + travel)."),
  min_spice_level: z.number().int().min(0).max(5).optional().describe("Minimum spice level for matching dishes (0-5)."),
  max_spice_level: z.number().int().min(0).max(5).optional().describe("Maximum spice level for matching dishes (0-5)."),
  open_only: z.boolean().optional().default(false).describe("If true, only return currently open restaurants."),
  limit: z.number().int().min(1).max(30).optional().default(10).describe("Maximum number of restaurants to return (1-30)."),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).max(20).describe("Restaurant ID, e.g. R001."),
  query: z.string().max(150).optional().describe("Optional dish name search."),
  respect_profile: z.boolean().optional().default(true).describe("If true, filters out dishes that violate the user's diet or allergen profile."),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR."),
  min_spice_level: z.number().int().min(0).max(5).optional(),
  max_spice_level: z.number().int().min(0).max(5).optional(),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().min(1).max(20).describe("Dish ID, e.g. D0001."),
  quantity: z.number().int().min(1).max(50).optional().default(1).describe("Quantity to add (1-50)."),
  replace_cart: z.boolean().optional().default(false).describe("If true and cart has items from another restaurant, clears it first."),
});

export const updateCartItemSchema = z.object({
  dish_id: z.string().min(1).max(20),
  quantity: z.number().int().min(0).max(50),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .min(1, "confirmation_id from preview_order is required")
    .describe("Valid, unexpired confirmation_id returned by preview_order."),
  confirm_high_value: z
    .boolean()
    .optional()
    .default(false)
    .describe("Must be true when order total exceeds ₹2,000, only after explicit user re-confirmation."),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().min(1).max(40).describe("Order ID returned by place_order."),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().min(1).max(40).describe("Order ID to cancel (only allowed before OUT_FOR_DELIVERY)."),
});
