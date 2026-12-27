import { z } from "zod";

// One definition of every input, shared by the REST API and the MCP tools.
// The .describe() texts are not comments: the model reads them.

export const searchInput = z.object({
    query: z.string().max(100).optional()
        .describe("Dish or restaurant words, e.g. 'paneer biryani'. Leave out taste, price and speed: use the other filters."),
    cuisine: z.string().optional()
        .describe("One of: South Indian, North Indian, Chinese, Street Food, Healthy, Seafood, Biryani, Desserts."),
    veg: z.boolean().optional().describe("true = vegetarian dishes only. The user's profile diet is always applied anyway."),
    max_price: z.number().positive().optional().describe("Highest price of a single dish, in rupees."),
    min_rating: z.number().min(0).max(5).optional().describe("Lowest dish rating, 0 to 5."),
    max_eta_minutes: z.number().positive().optional().describe("Longest delivery time in minutes (cooking plus travel)."),
    min_spice: z.number().min(0).max(5).optional().describe("0 = not spicy, 5 = very spicy. For 'spicy' use 3."),
    max_spice: z.number().min(0).max(5).optional().describe("For 'mild' or 'not spicy' use 1."),
    city: z.string().optional().describe("Defaults to the user's own city, the only one they can order in."),
    sort_by: z.enum(["rating", "price", "eta"]).optional().describe("Default: rating."),
    limit: z.number().int().min(1).max(20).optional().describe("How many restaurants to return. Default 5."),
});

export const getMenuInput = z.object({
    restaurant_id: z.string().describe("For example R001."),
});

export const addToCartInput = z.object({
    dish_id: z.string().describe("For example D0001. Take it from search_restaurants or get_menu, never invent one."),
    quantity: z.number().int().min(0).max(20).default(1),
    mode: z.enum(["add", "set"]).default("add")
        .describe("'add' puts more on top. 'set' makes the quantity exactly this: 'make it two' is set 2, removing a dish is set 0."),
    replace_cart: z.boolean().default(false)
        .describe("Empty the cart first when the new dish is from a different restaurant. Only after the user agrees."),
});

export const previewOrderInput = z.object({
    max_total: z.number().positive().optional()
        .describe("If the user named a total limit for this order ('under 300'), pass it here."),
});

export const placeOrderInput = z.object({
    confirmation_id: z.string().min(1).describe("The id returned by preview_order, after the user said yes."),
});

export const trackOrderInput = z.object({
    order_id: z.string().optional().describe("Leave out to get the most recent order."),
});

export const cancelOrderInput = z.object({ order_id: z.string() });

