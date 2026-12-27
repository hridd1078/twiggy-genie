import { requireUser } from "@/lib/auth";
import { getMenu } from "@/lib/commerce/catalog";
import { route } from "@/lib/http";

export const GET = route(async (request: Request, ctx: RouteContext<"/api/restaurants/[id]/menu">) =>
    getMenu(await requireUser(request), (await ctx.params).id));

