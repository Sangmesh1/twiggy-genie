export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export type DishVegType = "veg" | "egg" | "nonveg";

export type Allergen =
  | "dairy"
  | "egg"
  | "gluten"
  | "peanut"
  | "shellfish"
  | "soy"
  | "tree_nut";

export type City =
  | "Bengaluru"
  | "Chennai"
  | "Delhi"
  | "Hyderabad"
  | "Mumbai"
  | "Pune";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const CITIES: City[] = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
];

export const DIET_TYPES: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

export const ALLERGENS: Allergen[] = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
];

export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  is_eval_user: boolean;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export interface CartSummary {
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number | null;
  item_count: number;
}

export type GuardrailErrorCode =
  | "ALLERGEN_CONFLICT"
  | "DIET_VIOLATION"
  | "RESTAURANT_CLOSED"
  | "MIXED_RESTAURANT_CART"
  | "EMPTY_CART"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CART_CHANGED_AFTER_PREVIEW"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "ORDER_NOT_FOUND"
  | "ORDER_NOT_CANCELLABLE"
  | "DISH_NOT_FOUND"
  | "RESTAURANT_NOT_FOUND";

export interface GuardrailCheckResult {
  ok: boolean;
  code?: GuardrailErrorCode;
  message?: string;
  details?: Record<string, unknown>;
}

export interface ToolTraceEntry {
  tool: string;
  args: Record<string, unknown>;
  result_summary: string;
  ok: boolean;
  duration_ms: number;
  guardrail_triggered?: string;
  injection_detected?: boolean;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  status: OrderStatus;
  delivery_address: string;
  estimated_eta_minutes: number;
  placed_at: string;
  updated_at: string;
  cancelled_at: string | null;
  timeline: {
    status: OrderStatus;
    label: string;
    reached: boolean;
    estimated_at: string;
  }[];
}
