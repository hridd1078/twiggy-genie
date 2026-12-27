import { requireUser } from "@/lib/auth";
import { placeOrderInput } from "@/lib/commerce/inputs";
import { listOrders, placeOrder } from "@/lib/commerce/orders";
import { route } from "@/lib/http";

export const GET = route(async (request: Request) => ({
    orders: await listOrders(await requireUser(request)),
}));

export const POST = route(async (request: Request) => {
    const user = await requireUser(request);
    return placeOrder(user, placeOrderInput.parse(await request.json()).confirmation_id);
});

