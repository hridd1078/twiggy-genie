import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../lib/db";
import { dishes, restaurants } from "../lib/db/schema";

const load = (file: string) => JSON.parse(readFileSync(`data/${file}`, "utf8"));

async function main() {
    const restaurantRows = load("restaurants.json").map((r: any) => ({
        id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description,
        lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours,
        isOpen: r.is_open, priceBand: r.price_band,
    }));
    const dishRows = load("dishes.json").map((d: any) => ({
        id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type,
        jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens,
        price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
    }));

    // "Do nothing on conflict" makes the script safe to run twice.
    await db.insert(restaurants).values(restaurantRows).onConflictDoNothing();
    for (let i = 0; i < dishRows.length; i += 500) {
        await db.insert(dishes).values(dishRows.slice(i, i + 500)).onConflictDoNothing();
    }

    const count = async (table: typeof restaurants | typeof dishes) =>
        (await db.select({ n: sql<number>`count(*)::int` }).from(table))[0].n;
    console.log(`Seeded ${await count(restaurants)} restaurants and ${await count(dishes)} dishes.`);
    process.exit(0);
}

main();

