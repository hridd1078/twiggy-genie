import { requireUser } from "@/lib/auth";
import { searchRestaurants } from "@/lib/commerce/catalog";
import { searchInput } from "@/lib/commerce/inputs";
import { route } from "@/lib/http";

export const GET = route(async (request: Request) => {
    const user = await requireUser(request);
    // Everything in a URL is text, so turn "300" into 300 and "true" into true.
    const params = Object.fromEntries(
        [...new URL(request.url).searchParams].map(([key, value]) => [
            key,
            value === "true" ? true : value === "false" ? false
                : value !== "" && !Number.isNaN(Number(value)) ? Number(value) : value,
        ]),
    );
    return searchRestaurants(user, searchInput.parse(params));
});

