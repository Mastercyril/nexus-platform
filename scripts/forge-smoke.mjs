// Run against a local dev server or production build. No inference or paid media calls.
// Usage: node scripts/forge-smoke.mjs http://127.0.0.1:8081
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.argv[2] || "http://127.0.0.1:8081";
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/forge`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Imagine it. Forge it." }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Create photo", exact: true }).isDisabled(),
      true,
    );
    await page.locator("#forge-prompt").fill("A brass bird in warm evening light");
    assert.equal(
      await page.getByRole("button", { name: "Create photo", exact: true }).isEnabled(),
      true,
    );
    await page.getByRole("button", { name: /Video creator/ }).click();
    assert.equal(await page.locator("#forge-prompt").inputValue(), "");
    await page.locator("#forge-prompt").fill("A camera drifts over a lake");
    await page.getByRole("button", { name: /Photo creator/ }).click();
    assert.equal(
      await page.locator("#forge-prompt").inputValue(),
      "A brass bird in warm evening light",
    );
    await page.getByRole("button", { name: /File analyzer/ }).click();
    assert.equal(
      await page.getByRole("button", { name: "Analyze files", exact: true }).isDisabled(),
      true,
    );
    const chooser = page.getByLabel("Select files for analysis");
    await chooser.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Revenue grew 12 percent this quarter."),
    });
    await page.getByRole("button", { name: "Remove notes.txt" }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Analyze files", exact: true }).isEnabled(),
      true,
    );
    await page.getByRole("button", { name: "Remove notes.txt" }).click();
    assert.equal(
      await page.getByRole("button", { name: "Analyze files", exact: true }).isDisabled(),
      true,
    );
    await chooser.setInputFiles({
      name: "unsupported.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from([0, 1, 2]),
    });
    assert.match(await page.getByRole("alert").textContent(), /use a text\/code file/);
    await chooser.setInputFiles({
      name: "empty.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(""),
    });
    assert.match(await page.getByRole("alert").textContent(), /file is empty/);
    await chooser.setInputFiles(
      Array.from({ length: 7 }, (_, index) => ({
        name: `file-${index}.txt`,
        mimeType: "text/plain",
        buffer: Buffer.from("test"),
      })),
    );
    assert.match(await page.getByRole("alert").textContent(), /at most 6 files/);
    await page.getByRole("button", { name: /STILL LIFE/ }).click();
    assert.match(await page.locator("#forge-prompt").inputValue(), /amber glass sphere/);
    await page.evaluate(() =>
      sessionStorage.setItem(
        "forge.pending-video.v1",
        JSON.stringify({
          requestId: "test-reference-123",
          prompt: "Test restored pending clip",
          model: "test-only",
        }),
      ),
    );
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "One video is waiting in the wings" }).waitFor();
    await page.getByRole("button", { name: /Video creator/ }).click();
    await page.locator("#forge-prompt").fill("A new clip");
    assert.equal(
      await page.getByRole("button", { name: "Create video", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      "No horizontal overflow",
    );
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Forget reference", exact: true }).click();
    assert.equal(
      await page.getByRole("button", { name: "Create video", exact: true }).isEnabled(),
      true,
    );
    assert.equal(await page.evaluate(() => sessionStorage.getItem("forge.pending-video.v1")), null);
    assert.deepEqual(errors, [], "No uncaught browser errors");
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Forge", exact: true }).click();
    await page.getByRole("heading", { name: "Imagine it. Forge it." }).waitFor();
    console.log(
      `PASS ${viewport.width}×${viewport.height}: tools, drafts, uploads, validation, removal, prompt ideas, pending restore/duplicate prevention, navigation, overflow, runtime`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
