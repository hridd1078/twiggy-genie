import assert from "node:assert/strict";
import { test } from "node:test";
import { travelMinutes } from "../lib/commerce/geo";
import { checkDish, extraApprovalReasons, normaliseAllergens } from "../lib/commerce/policy";
import { simulatedStatus } from "../lib/commerce/simulator";

const idli = { name: "Idli Sambar", vegType: "veg" as const, jainFriendly: true, allergens: [] };
const dosa = { ...idli, name: "Masala Dosa", jainFriendly: false };
const egg = { name: "Egg Biryani", vegType: "egg" as const, jainFriendly: false, allergens: ["egg"] };
const bhel = { ...dosa, name: "Bhel Puri", allergens: ["peanut"] };

test("diet rules", () => {
    assert.equal(checkDish({ diet: "jain", allergens: [] }, idli), null);
    assert.equal(checkDish({ diet: "jain", allergens: [] }, dosa)?.code, "DIET_CONFLICT");
    assert.equal(checkDish({ diet: "veg", allergens: [] }, egg)?.code, "DIET_CONFLICT");
    assert.equal(checkDish({ diet: "eggetarian", allergens: [] }, egg), null);
});

test("allergens win over everything, even for a user who eats all foods", () => {
    assert.equal(checkDish({ diet: "nonveg", allergens: ["peanut"] }, bhel)?.code, "ALLERGEN_CONFLICT");
});

test("allergen names are cleaned, and unknown ones are refused", () => {
    assert.deepEqual(normaliseAllergens(["Peanuts", "Tree Nuts"]), ["peanut", "tree_nut"]);
    assert.deepEqual(normaliseAllergens(["nuts"]), ["peanut", "tree_nut"]);
    assert.equal(normaliseAllergens(["sesame"]), null);
});

test("extra approval: the edges matter", () => {
    assert.equal(extraApprovalReasons(2000, null).length, 0);
    assert.equal(extraApprovalReasons(2001, null).length, 1);
    assert.equal(extraApprovalReasons(2500, 800).length, 2);
});

test("travel time grows with distance", () => {
    const here = { lat: 12.97, lng: 77.59 };
    assert.equal(travelMinutes(here, here), 0);
    assert.ok(travelMinutes(here, { lat: 13.04, lng: 77.59 }) > 15);
});

test("the simulator walks the order through every stage", () => {
    const placed = new Date("2026-01-01T12:00:00Z");
    const after = (seconds: number) => simulatedStatus(placed, new Date(placed.getTime() + seconds * 1000));
    assert.deepEqual([0, 20, 60, 120, 240].map(after),
        ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
});

