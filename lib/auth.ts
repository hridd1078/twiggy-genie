import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { CommerceError } from "./commerce/errors";
import { CITIES, normaliseCity } from "./commerce/geo";
import { ALLERGENS, normaliseAllergens } from "./commerce/policy";
import { db } from "./db";
import { tokens, users, type User } from "./db/schema";

export const SESSION_COOKIE = "genie_session";
export const SESSION_DAYS = 14;
const scryptAsync = promisify(scrypt) as (pw: string, salt: string, len: number) => Promise<Buffer>;

// ---------- Passwords ----------
export async function hashPassword(password: string) {
    const salt = randomBytes(16).toString("hex");
    return `${salt}:${(await scryptAsync(password, salt, 64)).toString("hex")}`;
}

export async function passwordMatches(password: string, stored: string) {
    const [salt, hash] = stored.split(":");
    const attempt = await scryptAsync(password, salt, 64);
    return timingSafeEqual(attempt, Buffer.from(hash, "hex"));
}

// ---------- Tokens ----------
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Returns the raw token once. Only its hash is kept. */
export async function createToken(userId: string, kind: "session" | "mcp" | "eval", days: number) {
    const token = `twg_${randomBytes(24).toString("base64url")}`;
    const expiresAt = new Date(Date.now() + days * 86_400_000);
    await db.insert(tokens).values({ tokenHash: sha256(token), userId, kind, expiresAt });
    return token;
}

export async function userFromToken(token: string | null): Promise<User | null> {
    if (!token) return null;
    const [row] = await db.select({ user: users }).from(tokens)
        .innerJoin(users, eq(tokens.userId, users.id))
        .where(and(eq(tokens.tokenHash, sha256(token)), gt(tokens.expiresAt, new Date())));
    return row?.user ?? null;
}

export async function revokeToken(token: string) {
    await db.delete(tokens).where(eq(tokens.tokenHash, sha256(token)));
}

export function bearerToken(request: Request): string | null {
    return request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

/** Programs send a bearer header. Browsers send our cookie. Both end up here. */
export function requestToken(request: Request): string | null {
    const cookie = request.headers.get("cookie")?.split(/;\s*/)
        .find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
    return bearerToken(request) ?? cookie ?? null;
}

export async function requireUser(request: Request): Promise<User> {
    const user = await userFromToken(requestToken(request));
    if (!user) throw new CommerceError("UNAUTHENTICATED", "Please log in first.", 401);
    return user;
}

// ---------- Profiles ----------
export const profileSchema = z.object({
    name: z.string().trim().min(1).max(60).default("Guest"),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
    allergens: z.array(z.string()).max(20).default([]),
    city: z.string(),
    address: z.string().trim().max(200).optional(),
    budget: z.number().int().positive().max(100_000).nullish(),
});

/** Checks and cleans a profile. Throws instead of guessing. */
export function toProfileRow(input: z.infer<typeof profileSchema>) {
    const city = normaliseCity(input.city);
    if (!city) {
        throw new CommerceError("UNKNOWN_CITY", `city must be one of ${Object.keys(CITIES).join(", ")}.`);
    }
    const allergens = normaliseAllergens(input.allergens);
    if (!allergens) {
        throw new CommerceError("UNKNOWN_ALLERGEN", `We only hold allergen data for ${ALLERGENS.join(", ")}.`);
    }
    const { lat, lng, area } = CITIES[city];
    return {
        name: input.name, diet: input.diet, allergens, city, lat, lng,
        address: input.address || `${area}, ${city}`,
        budget: input.budget ?? null,
    };
}

export async function createUser(
    input: z.infer<typeof profileSchema>,
    login?: { email: string; password: string },
) {
    const [user] = await db.insert(users).values({
        ...toProfileRow(input),
        email: login?.email.toLowerCase(),
        passwordHash: login ? await hashPassword(login.password) : null,
    }).onConflictDoNothing().returning();
    if (!user) throw new CommerceError("EMAIL_TAKEN", "An account with this email already exists.", 409);
    return user;
}

export const publicUser = (u: User) => ({
    name: u.name, email: u.email, diet: u.diet, allergens: u.allergens,
    budget: u.budget, city: u.city, address: u.address,
});

