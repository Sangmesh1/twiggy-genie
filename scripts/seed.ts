import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import { Pool } from "pg";
import type { Dish, Restaurant } from "../src/lib/types";
import { getCityCoords } from "../src/lib/geo";

// Load .env.local or .env if present (without extra dotenv dependency).
function loadEnvFile(filename: string) {
  const full = path.join(process.cwd(), filename);
  if (!fs.existsSync(full)) return;
  const content = fs.readFileSync(full, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run seed script.");
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes("localhost") ? undefined : { rejectUnauthorized: false },
  });

  const client = await pool.connect();
  try {
    console.log("Applying schema.sql...");
    const schemaSql = fs.readFileSync(
      path.join(process.cwd(), "src", "db", "schema.sql"),
      "utf-8"
    );
    await client.query(schemaSql);

    const restaurants = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data", "restaurants.json"), "utf-8")
    ) as Restaurant[];
    const dishes = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data", "dishes.json"), "utf-8")
    ) as Dish[];

    await client.query("BEGIN");

    console.log(`Seeding ${restaurants.length} restaurants...`);
    for (const r of restaurants) {
      await client.query(
        `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           city = EXCLUDED.city,
           cuisine = EXCLUDED.cuisine,
           description = EXCLUDED.description,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           rating = EXCLUDED.rating,
           open_hours = EXCLUDED.open_hours,
           is_open = EXCLUDED.is_open,
           price_band = EXCLUDED.price_band`,
        [
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open,
          r.price_band,
        ]
      );
    }

    console.log(`Seeding ${dishes.length} dishes in batches...`);
    const BATCH_SIZE = 100;
    for (let i = 0; i < dishes.length; i += BATCH_SIZE) {
      const batch = dishes.slice(i, i + BATCH_SIZE);
      const values: unknown[] = [];
      const placeholders = batch.map((d, idx) => {
        const base = idx * 10;
        values.push(
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly,
          d.spice_level,
          d.allergens ?? [],
          d.price,
          d.prep_minutes,
          d.rating
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10})`;
      });
      await client.query(
        `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
         VALUES ${placeholders.join(",")}
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id,
           name = EXCLUDED.name,
           veg_type = EXCLUDED.veg_type,
           jain_friendly = EXCLUDED.jain_friendly,
           spice_level = EXCLUDED.spice_level,
           allergens = EXCLUDED.allergens,
           price = EXCLUDED.price,
           prep_minutes = EXCLUDED.prep_minutes,
           rating = EXCLUDED.rating`,
        values
      );
    }

    // Seed two demo accounts for reviewers/incognito testing
    const demoPassHash = await bcrypt.hash("TwiggyDemo@2026", 10);
    const blr = getCityCoords("Bengaluru");
    const mum = getCityCoords("Mumbai");

    await client.query(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval_user)
       VALUES
         ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE),
         ($12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, FALSE)
       ON CONFLICT (email) DO NOTHING`,
      [
        "usr_demo_veg",
        "demo@twiggygenie.dev",
        demoPassHash,
        "Aarav Demo (Veg, No Peanuts)",
        "100 Feet Road, Indiranagar, Bengaluru",
        "Bengaluru",
        blr.lat,
        blr.lng,
        "veg",
        ["peanut"],
        500,
        "usr_demo_jain",
        "jain@twiggygenie.dev",
        demoPassHash,
        "Diya Demo (Jain, No Gluten)",
        "Linking Road, Bandra West, Mumbai",
        "Mumbai",
        mum.lat,
        mum.lng,
        "jain",
        ["gluten"],
        600,
      ]
    );

    await client.query("COMMIT");
    console.log("Seed complete! Restaurants:", restaurants.length, "Dishes:", dishes.length);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
