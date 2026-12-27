import { createToken, createUser, profileSchema } from "@/lib/auth";
import { route } from "@/lib/http";

// The judges' door: a profile goes in, a fresh user is made, a token comes out.
export const POST = route(async (request: Request) => {
    const profile = profileSchema.parse({ city: "Bengaluru", ...(await request.json()) });
    const user = await createUser({ ...profile, name: "Eval user" });
    return { token: await createToken(user.id, "eval", 7) };
});

