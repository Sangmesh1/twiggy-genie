import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getCityCoords } from "@/lib/geo";
import { getUserUsualOrders } from "@/lib/services/orders";

interface LiveWeather {
  temp_c: number;
  condition: "Rainy" | "Hot" | "Cool" | "Clear";
  city: string;
  label: string;
}

/**
 * Fetches live current weather via free, no-key Open-Meteo API with a strict 2.5s timeout.
 * Falls back silently to null so suggestions always stay fast and reliable.
 */
async function fetchCityWeather(
  city: string,
  lat: number,
  lng: number
): Promise<LiveWeather | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code&timezone=Asia/Kolkata`;
    const res = await fetch(url, {
      signal: controller.signal,
      next: { revalidate: 900 },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const temp = Number(data?.current?.temperature_2m);
    const code = Number(data?.current?.weather_code ?? 0);
    if (!Number.isFinite(temp)) return null;

    const isRain =
      (code >= 51 && code <= 67) ||
      (code >= 80 && code <= 82) ||
      (code >= 95 && code <= 99);

    let condition: LiveWeather["condition"] = "Clear";
    if (isRain) condition = "Rainy";
    else if (temp >= 32) condition = "Hot";
    else if (temp <= 20) condition = "Cool";

    const rounded = Math.round(temp);
    return {
      temp_c: rounded,
      condition,
      city,
      label: `${rounded}°C · ${condition} · ${city}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Bonus (IST time-of-day + live weather suggestions) + G2 (Preference memory from past orders).
 */
export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);

  const city = user?.city ?? "Bengaluru";
  const coords = user ? { lat: user.lat, lng: user.lng } : getCityCoords(city);

  // Compute current IST hour (UTC + 5:30)
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const hour = istNow.getUTCHours();

  let slot = "Late Night Cravings";
  let greeting = "Midnight bhook lagi hai?";
  let prompts = [
    "Something spicy under ₹300 arriving fast",
    "Order a quick snack under ₹250",
    "Light dessert under ₹180",
  ];

  if (hour >= 6 && hour < 11) {
    slot = "Breakfast";
    greeting = "Good morning! Naashta kya mangwayein?";
    prompts = [
      "Crispy South Indian breakfast under ₹250",
      "Something light and quick under 30 minutes",
      "Filter healthy breakfast options",
    ];
  } else if (hour >= 11 && hour < 16) {
    slot = "Lunch";
    greeting = "Lunch time! Kya khaane ka mood hai?";
    prompts = [
      "Lunch under ₹350 arriving in 30 minutes",
      "Kuch spicy North Indian lunch dikhao",
      "Highly rated biryani under ₹400",
    ];
  } else if (hour >= 16 && hour < 19) {
    slot = "Evening Snacks";
    greeting = "Chai-time snacks ho jaaye?";
    prompts = [
      "Street food snacks under ₹200",
      "Sweet dessert under ₹150",
      "Quick spicy chaat nearby",
    ];
  } else if (hour >= 19 && hour < 23) {
    slot = "Dinner";
    greeting = "Dinner time! Aaj special kya order karein?";
    prompts = [
      "Spicy dinner under ₹350 under 30 mins",
      "Family dinner combo options",
      "Healthy dinner bowl under ₹400",
    ];
  }

  const weather = await fetchCityWeather(city, coords.lat, coords.lng);

  // Tailor top suggestion gently to live weather conditions
  if (weather) {
    if (weather.condition === "Rainy") {
      prompts = [
        "Rainy day craving: hot spicy street food under ₹250",
        ...prompts.slice(0, 2),
      ];
    } else if (weather.condition === "Hot") {
      prompts = [
        "Hot weather special: cool dessert or light meal under ₹250",
        ...prompts.slice(0, 2),
      ];
    } else if (weather.condition === "Cool") {
      prompts = [
        "Cool weather treat: hot spicy biryani under ₹350",
        ...prompts.slice(0, 2),
      ];
    }
  }

  let usuals: {
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    order_count: string;
  }[] = [];

  if (user) {
    usuals = await getUserUsualOrders(user.id).catch(() => []);
    if (usuals.length > 0) {
      prompts = [
        `Reorder my usual ${usuals[0].dish_name} from ${usuals[0].restaurant_name}`,
        ...prompts.slice(0, 2),
      ];
    }
  }

  return NextResponse.json({
    slot,
    greeting,
    ist_hour: hour,
    weather,
    prompts,
    usuals,
  });
}
