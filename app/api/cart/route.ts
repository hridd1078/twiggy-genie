import { requireUser } from "@/lib/auth";
import { addToCart, clearCart, viewCart } from "@/lib/commerce/cart";
import { addToCartInput } from "@/lib/commerce/inputs";
import { route } from "@/lib/http";

export const GET = route(async (request: Request) => viewCart(await requireUser(request)));

export const POST = route(async (request: Request) => {
    const user = await requireUser(request);
    return addToCart(user, addToCartInput.parse(await request.json()));
});

export const DELETE = route(async (request: Request) => {
    const user = await requireUser(request);
    await clearCart(user);
    return viewCart(user);
});

