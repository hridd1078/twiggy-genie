import { createToken, requireUser } from "@/lib/auth";
import { route } from "@/lib/http";

// "Connect your own assistant": a personal MCP token, shown once.
export const POST = route(async (request: Request) => {
    const user = await requireUser(request);
    return { token: await createToken(user.id, "mcp", 90) };
});

