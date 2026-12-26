import { callModel, type ChatMessage, type ToolSpec } from "../lib/genie/llm";

// The smallest complete agent: one model, one tool, one loop.

const prices: Record<string, number> = { "masala dosa": 120, "filter coffee": 45, idli: 60 };

const tools: ToolSpec[] = [{
    type: "function",
    function: {
        name: "get_price",
        description: "Price of one dish in rupees at our canteen.",
        parameters: { type: "object", properties: { dish: { type: "string" } }, required: ["dish"] },
    },
}];

async function main() {
    console.log("Agent started...");

    const messages: ChatMessage[] = [
        { role: "system", content: "You help students at a canteen. Use the tool for prices. Never guess one." },
        { role: "user", content: "How much are two masala dosas and one filter coffee?" },
    ];

    for (let step = 1; step <= 5; step++) {
        console.log(`Calling model, step ${step}...`);

        const { message } = await callModel({ messages, tools, onText: (t) => process.stdout.write(t) });
        console.log("\nModel responded!");

        messages.push(message);
        if (!message.tool_calls) break;                    // no tool wanted: finished

        for (const call of message.tool_calls) {
            const { dish } = JSON.parse(call.function.arguments);
            const price = prices[String(dish).toLowerCase()] ?? null;
            console.log(`step ${step}: model asked get_price("${dish}"), our code answered ${price}`);
            messages.push({ role: "tool", tool_call_id: call.id, name: call.function.name, content: JSON.stringify({ price }) });
        }
    }

    console.log("\n\nEverything the model saw, in order:");
    for (const m of messages) console.log(` ${m.role.padEnd(9)} ${JSON.stringify("tool_calls" in m && m.tool_calls ? m.tool_calls.map((c) => c.function) : m.content)}`);
}

main();