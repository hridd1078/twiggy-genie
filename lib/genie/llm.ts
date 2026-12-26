import { randomUUID } from "node:crypto";

// A small client for any "OpenAI-compatible" model: Gemini, Groq, OpenRouter...
// Changing the provider means changing three environment variables, not code.

export type ToolCall = {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
    extra_content?: unknown;             // Gemini puts its "thought signature" here
};
export type ChatMessage =
    | { role: "system" | "user"; content: string }
    | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
    | { role: "tool"; tool_call_id: string; name: string; content: string };
export type ToolSpec = {
    type: "function";
    function: { name: string; description?: string; parameters: unknown };
};
export type Usage = { input: number; output: number };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends the request. Waits and retries when the model is busy or rate-limited. */
async function post(body: object, signal?: AbortSignal): Promise<Response> {
    const url = `${process.env.LLM_BASE_URL!.replace(/\/$/, "")}/chat/completions`;
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LLM_API_KEY}` },
            body: JSON.stringify(body),
            signal,
        });
        if (response.ok) return response;
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt >= 4) {
            throw new Error(`Model error ${response.status}: ${(await response.text()).slice(0, 500)}`);
        }
        const asked = Number(response.headers.get("retry-after"));
        await wait(asked > 0 ? Math.min(asked, 40) * 1000 : 2000 * 2 ** attempt);
    }
}

/** One model call. Text is streamed to onText. Tool calls are collected and returned. */
export async function callModel(options: {
    messages: ChatMessage[]; tools: ToolSpec[];
    onText: (delta: string) => void; signal?: AbortSignal;
}): Promise<{ message: ChatMessage & { role: "assistant" }; usage: Usage }> {
    const response = await post({
        model: process.env.LLM_MODEL,
        messages: options.messages,
        tools: options.tools,
        stream: true,
        stream_options: { include_usage: true },
        ...(process.env.LLM_REASONING_EFFORT && { reasoning_effort: process.env.LLM_REASONING_EFFORT }),
    }, options.signal);

    let text = "";
    const calls: ToolCall[] = [];
    const usage: Usage = { input: 0, output: 0 };

    for await (const chunk of readEvents(response.body!)) {
        if (chunk.usage) {
            usage.input = chunk.usage.prompt_tokens ?? 0;
            usage.output = chunk.usage.completion_tokens ?? 0;
        }
        const delta = chunk.choices?.[0]?.delta;
        if (delta?.content) {
            text += delta.content;
            options.onText(delta.content);
        }
        for (const part of delta?.tool_calls ?? []) {
            // A tool call arrives in pieces: first the name, then the arguments bit
            // by bit. An id we have not seen means a new call begins.
            let call = part.id
                ? calls.find((c) => c.id === part.id)
                : part.function?.name ? undefined : calls[part.index ?? calls.length - 1] ?? calls.at(-1);
            if (!call) {
                call = { id: part.id || `call_${randomUUID()}`, type: "function", function: { name: "", arguments: "" } };
                calls.push(call);
            }
            if (part.function?.name) call.function.name = part.function.name;
            call.function.arguments += part.function?.arguments ?? "";
            if (part.extra_content) call.extra_content = part.extra_content;
        }
    }
    return {
        message: { role: "assistant", content: text || null, ...(calls.length && { tool_calls: calls }) },
        usage,
    };
}

/** Reads a Server-Sent Events body and yields each JSON message in it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const bytes of body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(bytes, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;               // the last line may be half finished
        for (const line of lines) {
            const data = line.startsWith("data:") ? line.slice(5).trim() : "";
            if (data && data !== "[DONE]") yield JSON.parse(data);
        }
    }
}
