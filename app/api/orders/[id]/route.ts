import { requireUser } from "@/lib/auth";
import { cancelOrder, trackOrder } from "@/lib/commerce/orders";
import { route } from "@/lib/http";

type Context = RouteContext<"/api/orders/[id]">;

export const GET = route(async (request: Request, ctx: Context) =>
    trackOrder(await requireUser(request), (await ctx.params).id));

export const DELETE = route(async (request: Request, ctx: Context) =>
    cancelOrder(await requireUser(request), (await ctx.params).id));

