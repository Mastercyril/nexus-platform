import assert from "node:assert/strict";
import test from "node:test";
import { describeSchedule, nextRun, readSchedule, taskIsDue } from "../lib/task-schedule.js";

const NOW = new Date("2026-12-16T18:10:00.000Z");

test("every 2 hours lands two hours after the anchor", () => {
  const spec = readSchedule({ schedule: "interval", every: 2, unit: "hours" });
  assert.equal(nextRun(spec, NOW), "2026-12-16T20:10:00.000Z");
  assert.equal(describeSchedule(spec), "Every 2 hours");
  assert.equal(taskIsDue({ enabled: true, schedule: "interval", nextRunAt: "2026-12-16T20:10:00.000Z" }, NOW), false);
  assert.equal(taskIsDue({ enabled: true, schedule: "interval", nextRunAt: "2026-12-16T18:10:00.000Z" }, NOW), true);
});

test("once at a future time keeps that instant", () => {
  const spec = readSchedule({ schedule: "once", onceAt: "2026-12-20T15:30:00.000Z" });
  assert.equal(nextRun(spec, NOW), "2026-12-20T15:30:00.000Z");
});

test("daily at a clock time rolls forward after that minute", () => {
  const spec = readSchedule({ schedule: "daily", hour: 9, minute: 0 });
  assert.equal(nextRun(spec, NOW), "2026-12-17T09:00:00.000Z");
});

test("weekly uses the chosen weekdays", () => {
  const spec = readSchedule({ schedule: "weekly", hour: 9, minute: 0, weekdays: [1, 3] });
  assert.equal(nextRun(spec, NOW), "2026-12-21T09:00:00.000Z");
});
