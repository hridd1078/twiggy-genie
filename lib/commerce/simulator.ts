import type { OrderStatus } from "../db/schema";

// Seconds after placing at which each stage begins. Real life takes 40 minutes.
// A demo should not. SIM_SPEED=0.5 makes everything take twice as long.
const TIMELINE: [OrderStatus, number][] = [
    ["PLACED", 0],
    ["ACCEPTED", 20],
    ["PREPARING", 60],
    ["OUT_FOR_DELIVERY", 120],
    ["DELIVERED", 240],
];

export function simulatedStatus(placedAt: Date, now = new Date()): OrderStatus {
    const speed = Number(process.env.SIM_SPEED ?? 1);
    const elapsed = ((now.getTime() - placedAt.getTime()) / 1000) * speed;
    return TIMELINE.filter(([, start]) => elapsed >= start).at(-1)?.[0] ?? "PLACED";
}

