import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
    createToken, createUser, passwordMatches, profileSchema, publicUser,
    requestToken, revokeToken, SESSION_COOKIE, SESSION_DAYS,
} from "@/lib/auth";
import { CommerceError } from "@/lib/commerce/errors";
import { db } from "@/lib/db";
import { users, type User } from "@/lib/db/schema";
import { route } from "@/lib/http";

const loginSchema = z.object({
    email: z.email().max(200),
    password: z.string().min(8, "Use at least 8 characters.").max(200),
});

async function startSession(user: User) {
    const token = await createToken(user.id, "session", SESSION_DAYS);
    (await cookies()).set(SESSION_COOKIE, token, {
        httpOnly: true,                    // JavaScript on the page cannot read it
        secure: process.env.NODE_ENV === "production", // only over https
        sameSite: "lax",                   // other sites cannot make the browser POST with it
        path: "/",
        maxAge: SESSION_DAYS * 86_400,
    });
    return { user: publicUser(user) };
}

export const POST = route(async (request: Request, ctx: RouteContext<"/api/auth/[action]">) => {
    const { action } = await ctx.params;
    if (action === "logout") {
        const token = requestToken(request);
        if (token) await revokeToken(token);
        (await cookies()).delete(SESSION_COOKIE);
        return { ok: true };
    }

    const body = await request.json();
    if (action === "signup") {
        return startSession(await createUser(profileSchema.parse(body), loginSchema.parse(body)));
    }
    if (action === "demo") {
        return startSession(await createUser(profileSchema.parse(body)));
    }
    if (action === "login") {
        const { email, password } = loginSchema.parse(body);
        const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
        if (!user?.passwordHash || !(await passwordMatches(password, user.passwordHash))) {
            // One message for both cases, so nobody can probe which emails exist.
            throw new CommerceError("BAD_LOGIN", "Wrong email or password.", 401);
        }
        return startSession(user);
    }
    throw new CommerceError("NOT_FOUND", "Unknown action.", 404);
});

