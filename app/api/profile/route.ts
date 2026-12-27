import { eq } from "drizzle-orm";
import { profileSchema, publicUser, requireUser, toProfileRow } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { route } from "@/lib/http";

export const GET = route(async (request: Request) => publicUser(await requireUser(request)));

export const PUT = route(async (request: Request) => {
    const user = await requireUser(request);
    const profile = toProfileRow(profileSchema.parse(await request.json()));
    const [updated] = await db.update(users).set(profile).where(eq(users.id, user.id)).returning();
    return publicUser(updated);
});

