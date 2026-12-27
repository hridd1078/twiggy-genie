import { z } from "zod";
import { CommerceError } from "./commerce/errors";

/** Wraps a route so that every error leaves as tidy JSON with the right status. */
export function route<Args extends unknown[]>(handler: (...args: Args) => Promise<unknown>) {
    return async (...args: Args): Promise<Response> => {
        try {
            const result = await handler(...args);
            return result instanceof Response ? result : Response.json(result);
        } catch (error) {
            if (error instanceof CommerceError) {
                return Response.json(
                    { error: { code: error.code, message: error.message, ...error.details } },
                    { status: error.status },
                );
            }
            if (error instanceof z.ZodError || error instanceof SyntaxError) {
                const message = error instanceof z.ZodError ? z.prettifyError(error) : "The body is not valid JSON.";
                return Response.json({ error: { code: "BAD_REQUEST", message } }, { status: 400 });
            }
            console.error(error);            // details go to our logs, never to the caller
            return Response.json(
                { error: { code: "INTERNAL", message: "Something went wrong on our side." } },
                { status: 500 },
            );
        }
    };
}

