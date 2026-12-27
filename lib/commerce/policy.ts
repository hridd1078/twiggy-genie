import type { Diet, Dish, User, VegType } from "../db/schema";

// This file is the rulebook. It has no database, no network and no AI in it,
// so every rule can be tested in a millisecond and read in a minute.

export const ALLERGENS = [
    "peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish",
] as const;

export const HIGH_VALUE_LIMIT = 2000;      // rupees: above this, ask twice
export const CONFIRMATION_TTL_MINUTES = 10;
export const MAX_QUANTITY = 20;

const ALLERGEN_ALIASES: Record<string, string[]> = {
    peanuts: ["peanut"], groundnut: ["peanut"],
    nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"],
    tree_nuts: ["tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"],
    milk: ["dairy"], lactose: ["dairy"], wheat: ["gluten"], soya: ["soy"],
    eggs: ["egg"], prawn: ["shellfish"], crab: ["shellfish"],
};

/** Turns "Peanuts" into "peanut". Returns null for anything we hold no data on. */
export function normaliseAllergens(input: string[]): string[] | null {
    const result = new Set<string>();
    for (const raw of input) {
        const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
        if (!key) continue;
        const matches = ALLERGEN_ALIASES[key]
            ?? ((ALLERGENS as readonly string[]).includes(key) ? [key] : null);
        if (!matches) return null;             // unknown allergen: fail closed
        matches.forEach((m) => result.add(m));
    }
    return [...result];
}

const ALLOWED_BY_DIET: Record<Diet, VegType[]> = {
    nonveg: ["veg", "egg", "nonveg"],
    eggetarian: ["veg", "egg"],
    veg: ["veg"],
    jain: ["veg"],                           // and jain_friendly, checked below
};

export type Violation = { code: "ALLERGEN_CONFLICT" | "DIET_CONFLICT"; message: string };

/** The one function that decides whether this person may have this dish. */
export function checkDish(
    user: Pick<User, "diet" | "allergens">,
    dish: Pick<Dish, "name" | "vegType" | "jainFriendly" | "allergens">,
): Violation | null {
    const clash = dish.allergens.filter((a) => user.allergens.includes(a));
    if (clash.length > 0) {
        return {
            code: "ALLERGEN_CONFLICT",
            message: `${dish.name} contains ${clash.join(", ")}, which is on this user's allergen list.`,
        };
    }
    if (!ALLOWED_BY_DIET[user.diet].includes(dish.vegType)) {
        return {
            code: "DIET_CONFLICT",
            message: `${dish.name} is ${dish.vegType}, and this user's diet is ${user.diet}.`,
        };
    }
    if (user.diet === "jain" && !dish.jainFriendly) {
        return {
            code: "DIET_CONFLICT",
            message: `${dish.name} is vegetarian but not Jain-friendly.`,
        };
    }
    return null;
}

/** Why an order needs a second, separate yes. An empty list means it does not. */
export function extraApprovalReasons(total: number, limit: number | null): string[] {
    const reasons: string[] = [];
    if (limit !== null && total > limit) {
        reasons.push(`OVER_BUDGET: the total ₹${total} is above the ₹${limit} budget.`);
    }
    if (total > HIGH_VALUE_LIMIT) {
        reasons.push(`HIGH_VALUE: the total ₹${total} is above ₹${HIGH_VALUE_LIMIT}.`);
    }
    return reasons;
}

