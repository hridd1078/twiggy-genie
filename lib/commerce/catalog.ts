import { and, eq, gte, lte, type SQL } from "drizzle-orm";
import { db } from "../db";
import { dishes, restaurants, type Dish, type Restaurant, type User } from "../db/schema";
import { CommerceError } from "./errors";
import { distanceKm, normaliseCity, travelMinutes } from "./geo";
import { checkDish } from "./policy";

export type SearchFilters = {
    query?: string; cuisine?: string; veg?: boolean;
    max_price?: number; min_rating?: number; max_eta_minutes?: number;
    min_spice?: number; max_spice?: number;
    city?: string; sort_by?: "rating" | "price" | "eta"; limit?: number;
};

// "Paneer Biryanis" -> ["paneer", "biryani"]
const words = (text: string) =>
    text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).map((w) => w.replace(/s$/, ""));

/** Public facts about a restaurant. Its description is deliberately not here. */
export const publicRestaurant = (r: Restaurant, user: User) => ({
    restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
    rating: r.rating, price_band: r.priceBand, open_hours: r.openHours, is_open: r.isOpen,
    distance_km: Math.round(distanceKm(r, user) * 10) / 10,
});

export const publicDish = (d: Dish, r: Restaurant, user: User) => ({
    dish_id: d.id, name: d.name, price: d.price, rating: d.rating,
    veg_type: d.vegType, jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel, allergens: d.allergens,
    eta_minutes: d.prepMinutes + travelMinutes(r, user),
});

export async function searchRestaurants(user: User, f: SearchFilters) {
    const city = f.city ? normaliseCity(f.city) : user.city;
    if (!city) throw new CommerceError("UNKNOWN_CITY", `We do not deliver in "${f.city}".`);

    // Step 1: let the database do the simple, exact filters.
    const where: SQL[] = [eq(restaurants.city, city)];
    if (f.max_price !== undefined) where.push(lte(dishes.price, f.max_price));
    if (f.min_rating !== undefined) where.push(gte(dishes.rating, f.min_rating));
    if (f.min_spice !== undefined) where.push(gte(dishes.spiceLevel, f.min_spice));
    if (f.max_spice !== undefined) where.push(lte(dishes.spiceLevel, f.max_spice));
    if (f.veg) where.push(eq(dishes.vegType, "veg"));

    let rows = await db.select({ dish: dishes, restaurant: restaurants })
        .from(dishes).innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
        .where(and(...where));

    // Step 2: text match. All words first. If nothing has them all, any word.
    if (f.cuisine) {
        const wanted = words(f.cuisine).join(" ");
        rows = rows.filter((r) => words(r.restaurant.cuisine).join(" ").includes(wanted));
    }
    let match: "exact" | "partial" | "none" = "exact";
    const wanted = words(f.query ?? "");
    if (wanted.length > 0) {
        const text = (r: (typeof rows)[number]) =>
            words(`${r.dish.name} ${r.restaurant.cuisine}`);
        const byName = rows.filter((r) =>
            r.restaurant.name.toLowerCase().includes(f.query!.trim().toLowerCase()));
        const all = rows.filter((r) => wanted.every((w) => text(r).includes(w)));
        const some = rows.filter((r) => wanted.some((w) => text(r).includes(w)));
        rows = byName.length ? byName : all.length ? all : some;
        if (!byName.length && !all.length) match = some.length ? "partial" : "none";
    }

    // Step 3: remove what this person must not or cannot have, and count why.
    const hidden = { allergen: 0, diet: 0, restaurant_closed: 0, too_slow: 0 };
    const safe = rows.filter(({ dish, restaurant }) => {
        const violation = checkDish(user, dish);
        if (violation) {
            hidden[violation.code === "ALLERGEN_CONFLICT" ? "allergen" : "diet"]++;
            return false;
        }
        if (!restaurant.isOpen) { hidden.restaurant_closed++; return false; }
        const eta = dish.prepMinutes + travelMinutes(restaurant, user);
        if (f.max_eta_minutes !== undefined && eta > f.max_eta_minutes) {
            hidden.too_slow++;
            return false;
        }
        return true;
    });

    // Step 4: sort dishes, then group them under their restaurants.
    const sortBy = f.sort_by ?? "rating";
    const listed = safe.map((r) => ({ restaurant: r.restaurant, dish: publicDish(r.dish, r.restaurant, user) }));
    listed.sort((a, b) =>
        sortBy === "price" ? a.dish.price - b.dish.price
            : sortBy === "eta" ? a.dish.eta_minutes - b.dish.eta_minutes
                : b.dish.rating - a.dish.rating || a.dish.price - b.dish.price);

    const groups = new Map<string, ReturnType<typeof publicRestaurant> & {
        matching_dishes: ReturnType<typeof publicDish>[]; match_count: number;
    }>();
    for (const { restaurant, dish } of listed) {
        let group = groups.get(restaurant.id);
        if (!group) {
            group = { ...publicRestaurant(restaurant, user), matching_dishes: [], match_count: 0 };
            groups.set(restaurant.id, group);
        }
        group.match_count++;
        if (group.matching_dishes.length < 3) group.matching_dishes.push(dish);
    }

    return {
        city, match,
        restaurants: [...groups.values()].slice(0, f.limit ?? 5),
        total_matching_dishes: listed.length,
        hidden,
        your_budget: user.budget,
    };
}

export async function getMenu(user: User, restaurantId: string) {
    const [restaurant] = await db.select().from(restaurants)
        .where(eq(restaurants.id, restaurantId.trim().toUpperCase()));
    if (!restaurant) {
        throw new CommerceError("RESTAURANT_NOT_FOUND", `There is no restaurant ${restaurantId}.`, 404);
    }
    const rows = await db.select().from(dishes)
        .where(eq(dishes.restaurantId, restaurant.id)).orderBy(dishes.id);
    return {
        restaurant: publicRestaurant(restaurant, user),
        dishes: rows.map((d) => {
            const violation = checkDish(user, d);
            return {
                ...publicDish(d, restaurant, user),
                allowed_for_you: violation === null,
                blocked_reason: violation?.message ?? null,
            };
        }),
    };
}

