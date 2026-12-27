import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, type Tx } from "../db";
import { cartItems, carts, dishes, restaurants, type User } from "../db/schema";
import { CommerceError } from "./errors";
import { travelMinutes } from "./geo";
import { checkDish, extraApprovalReasons, MAX_QUANTITY } from "./policy";

export type AddToCartInput = {
    dish_id: string; quantity?: number; mode?: "add" | "set"; replace_cart?: boolean;
};

/** Reads the cart. Every query is filtered by user.id: that is per-user isolation. */
export async function viewCart(user: User, tx: Tx | typeof db = db) {
    const rows = await tx.select({ item: cartItems, dish: dishes, restaurant: restaurants })
        .from(cartItems)
        .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
        .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
        .where(eq(cartItems.userId, user.id))
        .orderBy(cartItems.dishId);

    const restaurant = rows[0]?.restaurant;
    const total = rows.reduce((sum, r) => sum + r.dish.price * r.item.quantity, 0);
    return {
        restaurant: restaurant ? { restaurant_id: restaurant.id, name: restaurant.name } : null,
        items: rows.map(({ item, dish }) => ({
            dish_id: dish.id, name: dish.name, quantity: item.quantity,
            unit_price: dish.price, line_total: dish.price * item.quantity,
            veg_type: dish.vegType, spice_level: dish.spiceLevel, allergens: dish.allergens,
        })),
        item_count: rows.reduce((sum, r) => sum + r.item.quantity, 0),
        total,
        budget: user.budget,
        // Slowest dish decides the kitchen time, then the ride is added.
        eta_minutes: restaurant
            ? Math.max(...rows.map((r) => r.dish.prepMinutes)) + travelMinutes(restaurant, user)
            : null,
        warnings: extraApprovalReasons(total, user.budget),
    };
}

export type CartView = Awaited<ReturnType<typeof viewCart>>;

export async function addToCart(user: User, input: AddToCartInput) {
    const quantity = input.quantity ?? 1;
    const mode = input.mode ?? "add";
    const dishId = input.dish_id.trim().toUpperCase();

    return db.transaction(async (tx) => {
        // Make sure a cart row exists, then lock it. Two requests from the same
        // person now wait for each other instead of overwriting each other.
        await tx.insert(carts).values({ userId: user.id }).onConflictDoNothing();
        const [cart] = await tx.select().from(carts).where(eq(carts.userId, user.id)).for("update");

        const mine = and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId));

        // "set" to zero means remove. Removing is always safe, so no checks.
        if (mode === "set" && quantity === 0) {
            await tx.delete(cartItems).where(mine);
            return viewCart(user, tx);
        }
        if (quantity < 1) {
            throw new CommerceError("BAD_QUANTITY", "Quantity must be at least 1. To remove a dish, use mode \"set\" with quantity 0.");
        }

        const [row] = await tx.select({ dish: dishes, restaurant: restaurants })
            .from(dishes).innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
            .where(eq(dishes.id, dishId));
        if (!row) throw new CommerceError("DISH_NOT_FOUND", `There is no dish ${dishId}.`, 404);
        const { dish, restaurant } = row;

        // GUARDRAILS. Nothing above or below this block can be reached by a dish
        // that breaks the user's allergens or diet, whatever the model asked for.
        const violation = checkDish(user, dish);
        if (violation) {
            throw new CommerceError(violation.code, `${violation.message} It was not added.`, 422);
        }
        if (!restaurant.isOpen) {
            throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`, 409);
        }
        if (restaurant.city !== user.city) {
            throw new CommerceError("OUT_OF_DELIVERY_AREA", `${restaurant.name} is in ${restaurant.city}, but the user is in ${user.city}.`, 422);
        }

        // One cart, one restaurant: one rider cannot collect from two kitchens.
        const existing = await tx.select().from(cartItems).where(eq(cartItems.userId, user.id));
        if (existing.length > 0 && cart.restaurantId !== restaurant.id) {
            if (!input.replace_cart) {
                throw new CommerceError(
                    "DIFFERENT_RESTAURANT",
                    "The cart already has dishes from another restaurant. Ask the user, then call again with replace_cart: true to start a new cart.",
                    409,
                );
            }
            await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
        }

        const already = existing.find((i) => i.dishId === dishId)?.quantity ?? 0;
        const next = mode === "set" ? quantity : already + quantity;
        if (next > MAX_QUANTITY) {
            throw new CommerceError("BAD_QUANTITY", `At most ${MAX_QUANTITY} of one dish per order.`);
        }

        await tx.insert(cartItems).values({ userId: user.id, dishId, quantity: next })
            .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity: next } });
        await tx.update(carts).set({ restaurantId: restaurant.id }).where(eq(carts.userId, user.id));
        return viewCart(user, tx);
    });
}

/** A fingerprint of who, what, how many, at what price, delivered where. */
export function cartHash(user: User, cart: CartView): string {
    const facts = [
        user.id, user.address, cart.restaurant?.restaurant_id,
        ...cart.items.map((i) => `${i.dish_id}x${i.quantity}@${i.unit_price}`),
    ];
    return createHash("sha256").update(facts.join("|")).digest("hex");
}

export async function clearCart(user: User, tx: Tx | typeof db = db) {
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
}

