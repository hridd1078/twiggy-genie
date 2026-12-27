import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db, type Tx } from "../db";
import {
    carts, confirmations, dishes, orders, restaurants, type Order, type User,
} from "../db/schema";
import { cartHash, clearCart, viewCart } from "./cart";
import { CommerceError } from "./errors";
import { checkDish, CONFIRMATION_TTL_MINUTES, extraApprovalReasons } from "./policy";
import { simulatedStatus } from "./simulator";

const newId = (prefix: string, bytes: number) => `${prefix}_${randomBytes(bytes).toString("hex")}`;

async function issueConfirmation(
    tx: Tx, userId: string, hash: string, stage: 1 | 2, spendLimit: number | null,
) {
    const id = newId("cnf", 16);             // 128 random bits: cannot be guessed
    const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MINUTES * 60_000);
    await tx.insert(confirmations).values({ id, userId, cartHash: hash, stage, spendLimit, expiresAt });
    return { confirmation_id: id, expires_at: expiresAt.toISOString() };
}

/** Loads the cart and re-checks every rule. Used by preview AND by place. */
async function loadValidCart(tx: Tx, user: User) {
    const cart = await viewCart(user, tx);
    if (cart.items.length === 0) {
        throw new CommerceError("CART_EMPTY", "The cart is empty. Add a dish first.");
    }
    const rows = await tx.select({ dish: dishes, restaurant: restaurants })
        .from(dishes).innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
        .where(inArray(dishes.id, cart.items.map((i) => i.dish_id)));
    for (const { dish, restaurant } of rows) {
        // The profile may have changed since the dish was added.
        const violation = checkDish(user, dish);
        if (violation) throw new CommerceError(violation.code, `${violation.message} Remove it first.`, 422);
        if (!restaurant.isOpen) {
            throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`, 409);
        }
        if (restaurant.city !== user.city) {
            throw new CommerceError("OUT_OF_DELIVERY_AREA", `${restaurant.name} does not deliver to ${user.city}.`, 422);
        }
    }
    return cart;
}

export async function previewOrder(user: User, maxTotal?: number) {
    return db.transaction(async (tx) => {
        const cart = await loadValidCart(tx, user);
        // The stricter of "today's limit" and the profile budget applies.
        const limits = [maxTotal, user.budget].filter((n): n is number => n != null);
        const limit = limits.length ? Math.min(...limits) : null;
        const reasons = extraApprovalReasons(cart.total, limit);
        const confirmation = await issueConfirmation(tx, user.id, cartHash(user, cart), 1, limit);
        return {
            cart: { ...cart, warnings: reasons },
            delivery_address: user.address,
            total: cart.total,
            ...confirmation,
            needs_second_confirmation: reasons.length > 0,
            warnings: reasons,
            next_step: "Show this preview to the user and wait for a clear yes. Only then call place_order with this confirmation_id.",
        };
    });
}

export async function placeOrder(user: User, confirmationId: string) {
    return db.transaction(async (tx) => {
        // Lock this user's cart so that nothing can change it while we look.
        await tx.select().from(carts).where(eq(carts.userId, user.id)).for("update");

        // Claim the slip in ONE statement: right id, right user, unused, unexpired.
        // If two requests race with the same id, only one can win.
        const [slip] = await tx.update(confirmations).set({ usedAt: new Date() })
            .where(and(
                eq(confirmations.id, confirmationId),
                eq(confirmations.userId, user.id),
                isNull(confirmations.usedAt),
                gt(confirmations.expiresAt, new Date()),
            ))
            .returning();
        if (!slip) {
            throw new CommerceError(
                "INVALID_CONFIRMATION",
                "This confirmation_id is missing, expired, already used or not yours. Call preview_order and show the user the new preview.",
                403,
            );
        }

        const cart = await loadValidCart(tx, user);
        const hash = cartHash(user, cart);
        if (slip.cartHash !== hash) {
            throw new CommerceError(
                "CART_CHANGED",
                "The cart changed after the preview. Call preview_order again and show the user the new total.",
                409,
            );
        }

        // Large or over-budget orders: the first yes buys a second question.
        const reasons = extraApprovalReasons(cart.total, slip.spendLimit);
        if (slip.stage === 1 && reasons.length > 0) {
            const second = await issueConfirmation(tx, user.id, hash, 2, slip.spendLimit);
            return {
                order_placed: false as const,
                needs_second_confirmation: true,
                total: cart.total,
                reasons,
                ...second,
                next_step: "NOT ordered yet. Tell the user the reasons and the total, and ask again. If they say yes again, call place_order with this NEW confirmation_id.",
            };
        }

        const [order] = await tx.insert(orders).values({
            id: newId("ord", 5),
            userId: user.id,
            confirmationId: slip.id,
            restaurantId: cart.restaurant!.restaurant_id,
            restaurantName: cart.restaurant!.name,
            items: cart.items.map(({ dish_id, name, unit_price, quantity }) => ({ dish_id, name, unit_price, quantity })),
            total: cart.total,
            address: user.address,
            etaMinutes: cart.eta_minutes!,
            status: "PLACED",
        }).returning();
        await clearCart(user, tx);
        return { order_placed: true as const, needs_second_confirmation: false, total: order.total, reasons: [], order: publicOrder(order) };
    });
}

export const publicOrder = (o: Order) => ({
    order_id: o.id, status: o.status, restaurant_name: o.restaurantName, items: o.items,
    total: o.total, delivery_address: o.address, eta_minutes: o.etaMinutes,
    placed_at: o.placedAt.toISOString(),
});

const FINAL = ["DELIVERED", "CANCELLED"];

/** Moves the order along its timeline, then returns it. */
async function refresh(order: Order): Promise<Order> {
    if (FINAL.includes(order.status)) return order;
    const status = simulatedStatus(order.placedAt);
    if (status === order.status) return order;
    // "and still in the old status" stops us from reviving a cancelled order.
    const [updated] = await db.update(orders).set({ status })
        .where(and(eq(orders.id, order.id), eq(orders.status, order.status))).returning();
    return updated ?? order;
}

async function findOrder(user: User, orderId?: string) {
    const [order] = await db.select().from(orders)
        .where(orderId
            ? and(eq(orders.userId, user.id), eq(orders.id, orderId.trim()))
            : eq(orders.userId, user.id))
        .orderBy(desc(orders.placedAt)).limit(1);
    if (!order) throw new CommerceError("ORDER_NOT_FOUND", "No such order for this user.", 404);
    return refresh(order);
}

export async function trackOrder(user: User, orderId?: string) {
    return publicOrder(await findOrder(user, orderId));
}

export async function cancelOrder(user: User, orderId: string) {
    const order = await findOrder(user, orderId);
    const [cancelled] = await db.update(orders).set({ status: "CANCELLED" })
        .where(and(eq(orders.id, order.id), inArray(orders.status, ["PLACED", "ACCEPTED"])))
        .returning();
    if (!cancelled) {
        throw new CommerceError("TOO_LATE_TO_CANCEL", `The order is already ${order.status} and cannot be cancelled.`, 409);
    }
    return publicOrder(cancelled);
}

export async function listOrders(user: User, limit = 10) {
    const rows = await db.select().from(orders).where(eq(orders.userId, user.id))
        .orderBy(desc(orders.placedAt)).limit(limit);
    return (await Promise.all(rows.map(refresh))).map(publicOrder);
}

