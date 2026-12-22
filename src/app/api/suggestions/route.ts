import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getUserUsualOrders } from "@/lib/services/orders";

/**
 * Bonus (Time-of-day IST suggestions) + G2 (Preference memory from past orders).
 */
export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);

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
    prompts,
    usuals,
  });
}
