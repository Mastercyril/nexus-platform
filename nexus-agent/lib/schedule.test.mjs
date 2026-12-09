import assert from "node:assert/strict";
import test from "node:test";
import { initialNextRun, isDue, nextRunAfter, parseCron, parseSchedule } from "./schedule.mjs";

const WEDNESDAY = new Date("2026-12-09T10:15:30.000Z");

test("9 Dec 2026 is Wednesday UTC", () => {
  assert.equal(WEDNESDAY.getUTCDay(), 3);
});

test("hourly next run is the next top of the hour", () => {
  assert.equal(nextRunAfter({ kind: "hourly" }, WEDNESDAY).toISOString(), "2026-12-09T11:00:00.000Z");
  assert.equal(
    nextRunAfter({ kind: "hourly" }, new Date("2026-12-09T23:15:00.000Z")).toISOString(),
    "2026-12-10T00:00:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "hourly" }, new Date("2026-12-09T11:00:00.000Z")).toISOString(),
    "2026-12-09T12:00:00.000Z",
  );
});

test("daily next run uses the UTC clock and rolls to the next day after that time", () => {
  assert.equal(
    nextRunAfter({ kind: "daily", hour: 9, minute: 30 }, WEDNESDAY).toISOString(),
    "2026-12-10T09:30:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "daily", hour: 11, minute: 0 }, WEDNESDAY).toISOString(),
    "2026-12-09T11:00:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "daily", hour: 9, minute: 30 }, new Date("2026-12-09T09:30:00.000Z")).toISOString(),
    "2026-12-10T09:30:00.000Z",
  );
});

test("weekly next run lands on the requested weekday", () => {
  assert.equal(
    nextRunAfter({ kind: "weekly", weekday: 1, hour: 9, minute: 0 }, WEDNESDAY).toISOString(),
    "2026-12-14T09:00:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "weekly", weekday: 3, hour: 9, minute: 0 }, WEDNESDAY).toISOString(),
    "2026-12-16T09:00:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "weekly", weekday: 3, hour: 23, minute: 0 }, WEDNESDAY).toISOString(),
    "2026-12-09T23:00:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "weekly", weekday: 0, hour: 8, minute: 0 }, WEDNESDAY).toISOString(),
    "2026-12-13T08:00:00.000Z",
  );
});

test("custom cron next run is strictly after the anchor", () => {
  assert.equal(
    nextRunAfter({ kind: "cron", cron: "15 * * * *" }, WEDNESDAY).toISOString(),
    "2026-12-09T11:15:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "cron", cron: "*/15 * * * *" }, WEDNESDAY).toISOString(),
    "2026-12-09T10:30:00.000Z",
  );
  assert.equal(
    nextRunAfter({ kind: "cron", cron: "0 9 * * 1" }, WEDNESDAY).toISOString(),
    "2026-12-14T09:00:00.000Z",
  );
});

test("once returns a future time and nothing after it has passed", () => {
  assert.equal(
    nextRunAfter({ kind: "once", onceAt: "2026-12-10T00:00:00.000Z" }, WEDNESDAY).toISOString(),
    "2026-12-10T00:00:00.000Z",
  );
  assert.equal(nextRunAfter({ kind: "once", onceAt: "2026-12-01T00:00:00.000Z" }, WEDNESDAY), null);
  assert.equal(initialNextRun({ kind: "once", onceAt: null }, WEDNESDAY).toISOString(), WEDNESDAY.toISOString());
});

test("a new hourly, daily, or weekly task waits for the next slot", () => {
  const hourly = initialNextRun(parseSchedule("hourly"), WEDNESDAY);
  const daily = initialNextRun(parseSchedule({ kind: "daily", hour: 14, minute: 0 }), WEDNESDAY);
  const weekly = initialNextRun(parseSchedule({ kind: "weekly", weekday: 1, hour: 14, minute: 0 }), WEDNESDAY);
  assert.equal(hourly.toISOString(), "2026-12-09T11:00:00.000Z");
  assert.equal(daily.toISOString(), "2026-12-09T14:00:00.000Z");
  assert.equal(weekly.toISOString(), "2026-12-14T14:00:00.000Z");
  assert.equal(isDue({ enabled: true, nextRunAt: hourly.toISOString() }, WEDNESDAY), false);
  assert.equal(isDue({ enabled: true, nextRunAt: hourly.toISOString() }, new Date("2026-12-09T11:00:00.000Z")), true);
  assert.equal(isDue({ enabled: false, nextRunAt: hourly.toISOString() }, new Date("2026-12-09T12:00:00.000Z")), false);
  assert.equal(isDue({ enabled: true, nextRunAt: null }, WEDNESDAY), false);
});

test("cron parser rejects a short expression and an impossible calendar date", () => {
  assert.throws(() => parseCron("* * *"), /5 fields/);
  assert.throws(() => parseSchedule({ kind: "cron", cron: "60 * * * *" }), /out of range/);
  assert.throws(() => nextRunAfter({ kind: "cron", cron: "0 0 31 2 *" }, WEDNESDAY), /does not match/);
});
