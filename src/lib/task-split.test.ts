import assert from "node:assert/strict";
import { test } from "node:test";
import { studioIntent } from "./task-split.ts";

for (const text of ["Astra, create an image of a red balloon", "Astra 6.2 draw a picture of a red balloon", "/pic a red balloon"]) {
  test(`image dispatch: ${text}`, () => assert.deepEqual(studioIntent(text), { kind: "image", prompt: "a red balloon" }));
}
for (const text of ["Astra create a video of a red balloon", "/video a red balloon"]) {
  test(`video dispatch: ${text}`, () => assert.deepEqual(studioIntent(text), { kind: "video", prompt: "a red balloon" }));
}
test("ordinary Astra chat stays chat", () => assert.equal(studioIntent("Astra explain video compression"), null));
