import {
    boolean, doublePrecision, index, integer, jsonb, pgTable,
    primaryKey, real, text, timestamp, uuid,
} from "drizzle-orm/pg-core";

// ---------- People ----------
export const users = pgTable("users", {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").unique(),            // null for test and demo users
    passwordHash: text("password_hash"),      // never the password itself
    name: text("name").notNull(),
    diet: text("diet").$type<Diet>().notNull(),
    allergens: text("allergens").array().notNull().default([]),
    budget: integer("budget"),                // rupees per order, null = no limit
    city: text("city").notNull(),
    address: text("address").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// One row per login or MCP token. We store a hash, so a leaked table is useless.
export const tokens = pgTable("tokens", {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"session" | "mcp" | "eval">().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("tokens_user_idx").on(t.userId)]);

// ---------- Catalogue (seeded from the dataset, ids unchanged) ----------
export const restaurants = pgTable("restaurants", {
    id: text("id").primaryKey(),              // R001 ... R120
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(), // UNTRUSTED: never sent to a model
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: real("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city)]);

export const dishes = pgTable("dishes", {
    id: text("id").primaryKey(),              // D0001 ... D3000
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: text("veg_type").$type<VegType>().notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
}, (t) => [index("dishes_restaurant_idx").on(t.restaurantId)]);

// ---------- Shopping ----------
// The user id IS the primary key: one cart per user, by construction.
export const carts = pgTable("carts", {
    userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").references(() => restaurants.id),
});

export const cartItems = pgTable("cart_items", {
    userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    quantity: integer("quantity").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.dishId] })]);

// The permission slip that preview_order issues and place_order consumes.
export const confirmations = pgTable("confirmations", {
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    cartHash: text("cart_hash").notNull(),    // fingerprint of the exact cart
    stage: integer("stage").notNull(),        // 1 = first yes, 2 = second yes
    spendLimit: integer("spend_limit"),       // the budget this preview was judged by
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
});

export const orders = pgTable("orders", {
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    confirmationId: text("confirmation_id").notNull().unique(), // one slip, one order
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    restaurantName: text("restaurant_name").notNull(),
    items: jsonb("items").$type<OrderItem[]>().notNull(), // a snapshot: prices may change later
    total: integer("total").notNull(),
    address: text("address").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    status: text("status").$type<OrderStatus>().notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("orders_user_idx").on(t.userId, t.placedAt)]);

// ---------- Genie's memory of the chat ----------
export const conversations = pgTable("conversations", {
    userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    messages: jsonb("messages").$type<unknown[]>().notNull(),
    turn: integer("turn").notNull().default(0),
    pendingId: text("pending_id"),            // confirmation waiting for a "yes"
    pendingTurn: integer("pending_turn"),     // the turn in which it was shown
});

// ---------- Shared types ----------
export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
    | "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
export type OrderItem = { dish_id: string; name: string; unit_price: number; quantity: number };
export type User = typeof users.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Order = typeof orders.$inferSelect;

