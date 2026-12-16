/**
 * Schedule math for the main Nexus tasks API.
 * Times are UTC. nextRun is always strictly after `after`, except a one-shot
 * whose chosen time is still ahead.
 */

const KINDS = new Set(["once", "interval", "hourly", "daily", "weekly", "monthly", "yearly"]);

export function readSchedule(body = {}) {
  const raw = String(body.schedule || "daily").toLowerCase();
  const schedule = KINDS.has(raw) ? raw : "daily";
  const every = clampInt(body.every, 1, 24 * 60, schedule === "interval" ? 2 : 1);
  const unit = body.unit === "minutes" ? "minutes" : "hours";
  const hour = clampInt(body.hour, 0, 23, 14);
  const minute = clampInt(body.minute, 0, 59, 0);
  const weekdays = Array.isArray(body.weekdays)
    ? [...new Set(body.weekdays.map((n) => clampInt(n, 0, 6, -1)).filter((n) => n >= 0))]
    : [];
  const monthDay = clampInt(body.monthDay, 1, 28, 1);
  let onceAt = null;
  if (body.onceAt) {
    const when = new Date(body.onceAt);
    if (!Number.isNaN(when.getTime())) onceAt = when.toISOString();
  }
  return { schedule, every, unit, hour, minute, weekdays, monthDay, onceAt };
}

export function nextRun(spec, after) {
  const from = after instanceof Date ? after : new Date(after);
  const start = Number.isNaN(from.getTime()) ? new Date() : from;
  if (spec.schedule === "once") {
    if (spec.onceAt) {
      const when = new Date(spec.onceAt);
      if (!Number.isNaN(when.getTime()) && when.getTime() > start.getTime()) return when.toISOString();
    }
    return new Date(start.getTime() + 1000).toISOString();
  }
  if (spec.schedule === "interval") {
    const step = spec.unit === "minutes" ? spec.every * 60_000 : spec.every * 3_600_000;
    return new Date(start.getTime() + Math.max(60_000, step)).toISOString();
  }
  if (spec.schedule === "hourly") {
    const next = new Date(start.getTime());
    next.setUTCSeconds(0, 0);
    next.setUTCMinutes(0);
    next.setUTCHours(next.getUTCHours() + 1);
    return next.toISOString();
  }
  if (spec.schedule === "daily") return nextClock(start, spec.hour, spec.minute, 1).toISOString();
  if (spec.schedule === "weekly") return nextWeekday(start, spec).toISOString();
  if (spec.schedule === "monthly") return nextMonth(start, spec).toISOString();
  if (spec.schedule === "yearly") {
    const next = nextMonth(start, spec);
    next.setUTCFullYear(next.getUTCFullYear() + (next.getTime() <= start.getTime() ? 1 : 0));
    return next.toISOString();
  }
  return new Date(start.getTime() + 86_400_000).toISOString();
}

export function taskIsDue(task, now = new Date()) {
  if (!task || task.enabled === false || task.deleted) return false;
  const at = now instanceof Date ? now : new Date(now);
  if (task.nextRunAt) {
    const when = new Date(task.nextRunAt);
    return !Number.isNaN(when.getTime()) && when.getTime() <= at.getTime();
  }
  if (task.schedule === "once") return !task.lastRunAt;
  if (!task.lastRunAt) return true;
  const ms = at.getTime() - new Date(task.lastRunAt).getTime();
  if (task.schedule === "interval") {
    const step = task.unit === "minutes" ? (task.every || 1) * 60_000 : (task.every || 1) * 3_600_000;
    return ms >= step;
  }
  if (task.schedule === "hourly") return ms >= 55 * 60 * 1000;
  if (task.schedule === "weekly") return ms >= 6.5 * 24 * 60 * 60 * 1000;
  if (task.schedule === "monthly" || task.schedule === "yearly") return ms >= 28 * 24 * 60 * 60 * 1000;
  return ms >= 23 * 60 * 60 * 1000;
}

export function describeSchedule(spec) {
  if (spec.schedule === "once") return spec.onceAt ? `Once ${spec.onceAt.slice(0, 16).replace("T", " ")} UTC` : "Once";
  if (spec.schedule === "interval") return `Every ${spec.every} ${spec.unit}`;
  if (spec.schedule === "hourly") return "Hourly";
  if (spec.schedule === "daily") return `Daily ${pad(spec.hour)}:${pad(spec.minute)} UTC`;
  if (spec.schedule === "weekly") return `Weekly ${pad(spec.hour)}:${pad(spec.minute)} UTC`;
  if (spec.schedule === "monthly") return `Monthly day ${spec.monthDay} ${pad(spec.hour)}:${pad(spec.minute)} UTC`;
  return spec.schedule;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function nextClock(after, hour, minute, dayStep) {
  const candidate = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate(), hour, minute, 0, 0));
  if (candidate.getTime() <= after.getTime()) candidate.setUTCDate(candidate.getUTCDate() + dayStep);
  return candidate;
}

function nextWeekday(after, spec) {
  const days = spec.weekdays?.length ? spec.weekdays : [1];
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate() + offset, spec.hour, spec.minute, 0, 0));
    if (days.includes(day.getUTCDay()) && day.getTime() > after.getTime()) return day;
  }
  return new Date(after.getTime() + 7 * 86_400_000);
}

function nextMonth(after, spec) {
  let cursor = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), spec.monthDay, spec.hour, spec.minute, 0, 0));
  if (cursor.getTime() <= after.getTime()) {
    cursor = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth() + 1, spec.monthDay, spec.hour, spec.minute, 0, 0));
  }
  return cursor;
}
