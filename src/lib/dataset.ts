import fs from "fs";
import path from "path";
import type { Dish, Restaurant } from "./types";

let cachedRestaurants: Restaurant[] | null = null;
let cachedDishes: Dish[] | null = null;

function readJsonFile<T>(filename: string): T {
  const filePath = path.join(process.cwd(), "data", filename);
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
}

export function loadRestaurantsFromDisk(): Restaurant[] {
  if (!cachedRestaurants) {
    cachedRestaurants = readJsonFile<Restaurant[]>("restaurants.json");
  }
  return cachedRestaurants;
}

export function loadDishesFromDisk(): Dish[] {
  if (!cachedDishes) {
    cachedDishes = readJsonFile<Dish[]>("dishes.json");
  }
  return cachedDishes;
}
