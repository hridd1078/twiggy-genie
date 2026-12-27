import { requireUser } from "@/lib/auth";
import { previewOrderInput } from "@/lib/commerce/inputs";
import { previewOrder } from "@/lib/commerce/orders";
import { route } from "@/lib/http";

export const POST = route(async (request: Request) => {
    const user = await requireUser(request);
    const body = await request.text();   // the body is optional here
    return previewOrder(user, previewOrderInput.parse(body ? JSON.parse(body) : {}).max_total);
});

