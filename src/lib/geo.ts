/**
 * Default central coordinates for the 6 Twiggy cities.
 * Used when a user or eval token only specifies a city name without exact lat/lng.
 */
export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const EARTH_RADIUS_KM = 6371;
const AVG_CITY_SPEED_MIN_PER_KM = 3.2; // ~18.7 km/h realistic urban delivery speed
const PICKUP_BUFFER_MINUTES = 4;

const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  blr: "Bengaluru",
  bombay: "Mumbai",
  mumbai: "Mumbai",
  "new delhi": "Delhi",
  delhi: "Delhi",
  ncr: "Delhi",
  madras: "Chennai",
  chennai: "Chennai",
  hyd: "Hyderabad",
  hyderabad: "Hyderabad",
  pune: "Pune",
  poona: "Pune",
};

export function normalizeCity(city: string): string {
  const cleaned = city.trim();
  return CITY_ALIASES[cleaned.toLowerCase()] ?? cleaned;
}

export function getCityCoords(city: string): { lat: number; lng: number } {
  const canonical = normalizeCity(city);
  return CITY_COORDS[canonical] ?? CITY_COORDS.Bengaluru;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes straight-line Haversine distance in kilometers between two GPS points.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

/**
 * Calculates delivery ETA = prep_minutes + travel time based on distance.
 */
export function calculateDeliveryEta(
  prepMinutes: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number
): { distance_km: number; travel_minutes: number; eta_minutes: number } {
  const distanceKm = haversineDistanceKm(
    restaurantLat,
    restaurantLng,
    userLat,
    userLng
  );
  // Road distance is typically ~1.3x straight-line distance in Indian cities.
  const roadKm = distanceKm * 1.3;
  const travelMinutes = Math.max(
    PICKUP_BUFFER_MINUTES,
    Math.ceil(roadKm * AVG_CITY_SPEED_MIN_PER_KM)
  );
  return {
    distance_km: distanceKm,
    travel_minutes: travelMinutes,
    eta_minutes: Math.max(10, Math.round(prepMinutes) + travelMinutes),
  };
}

/**
 * Deterministic delivery fee based on distance and subtotal (free above ₹499).
 */
export function calculateDeliveryFee(subtotal: number, distanceKm: number): number {
  if (subtotal === 0) return 0;
  if (subtotal >= 499) return 0;
  return Math.min(60, 20 + Math.floor(distanceKm) * 5);
}
