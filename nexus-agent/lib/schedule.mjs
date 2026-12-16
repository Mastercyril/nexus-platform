import { httpError } from "./errors.mjs";

/**
 * Schedule math in UTC.
 * nextRunAfter is always strictly after `after`.
 * hourly lands on the next top of the hour.
 * daily and weekly land on the chosen clock time.
 * cron is a 5-field expression (minute hour day month weekday).
 * When both day-of-month and weekday are restricted, either field can match.
 */

const KINDS = new Set(["once", "interval", "hourly", "daily", "weekly", "monthly", "cron"]);

/** @param {unknown} value @param {number} min @param {number} max @param {number} fallback @param {string} label */
function readInt(value, min, max, fallback, label) {
  if (value == null || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw httpError(400, `${label} must be an integer from ${min} to ${max}`);
  }
  return parsed;
}

/** @param {string} text @param {number} min @param {number} max */
function parseField(text, min, max) {
  if (!/^[\d*,/-]+$/.test(text)) throw httpError(400, "cron field is invalid");
  const set = new Set();
  for (const part of text.split(",")) {
    if (!part) throw httpError(400, "cron field is invalid");
    const stepSplit = part.split("/");
    if (stepSplit.length > 2) throw httpError(400, "cron field is invalid");
    const range = stepSplit[0];
    const step = stepSplit.length === 2 ? Number(stepSplit[1]) : 1;
    if (!Number.isInteger(step) || step < 1) throw httpError(400, "cron step is invalid");
    let lo;
    let hi;
    if (range === "*") {
      lo = min;
      hi = max;
    } else if (range.includes("-")) {
      const bits = range.split("-");
      if (bits.length !== 2) throw httpError(400, "cron range is invalid");
      lo = Number(bits[0]);
      hi = Number(bits[1]);
    } else {
      lo = Number(range);
      hi = lo;
    }
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < min || hi > max || lo > hi) {
      throw httpError(400, "cron value is out of range");
    }
    for (let n = lo; n <= hi; n += step) set.add(n);
  }
  if (set.size === 0) throw httpError(400, "cron field is empty");
  return set;
}

/** @param {string} expr */
export function parseCron(expr) {
  const parts = String(expr || "").trim().split(/\s+/);
  if (parts.length !== 5) throw httpError(400, "cron needs 5 fields: minute hour day month weekday");
  const names = ["minute", "hour", "day", "month", "weekday"];
  const limits = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 6],
  ];
  /** @type {Record<string, any>} */
  const parsed = {};
  parts.forEach((part, index) => {
    const name = names[index];
    parsed[name] = parseField(part, limits[index][0], limits[index][1]);
    parsed[`${name}Star`] = part === "*";
  });
  return parsed;
}

/** @param {Record<string, any>} parsed @param {Date} date */
function cronMatches(parsed, date) {
  if (!parsed.minute.has(date.getUTCMinutes())) return false;
  if (!parsed.hour.has(date.getUTCHours())) return false;
  if (!parsed.month.has(date.getUTCMonth() + 1)) return false;
  const dayOk = parsed.day.has(date.getUTCDate());
  const weekdayOk = parsed.weekday.has(date.getUTCDay());
  if (!parsed.dayStar && !parsed.weekdayStar) return dayOk || weekdayOk;
  return dayOk && weekdayOk;
}

/** @param {string | Record<string, any>} expr @param {Date} after */
export function nextCron(expr, after) {
  const parsed = typeof expr === "string" ? parseCron(expr) : expr;
  const start = new Date(after.getTime());
  start.setUTCSeconds(0, 0);
  if (start.getTime() <= after.getTime()) start.setUTCMinutes(start.getUTCMinutes() + 1);
  const limit = start.getTime() + 366 * 24 * 60 * 60 * 1000;
  for (let time = start.getTime(); time < limit; time += 60_000) {
    const date = new Date(time);
    if (cronMatches(parsed, date)) return date;
  }
  throw httpError(400, "cron does not match within a year");
}

/**
 * Accept a kind string or `{ kind, hour, minute, weekday, cron, onceAt }`.
 * @param {unknown} input
 * @param {Record<string, unknown>=} extras
 */
export function parseSchedule(input, extras = {}) {
  const source = typeof input === "string" ? { kind: input } : input && typeof input === "object" ? /** @type {Record<string, unknown>} */ (input) : {};
  const kind = String(source.kind || source.schedule || extras.schedule || "daily").toLowerCase();
  if (!KINDS.has(kind)) throw httpError(400, "Unknown schedule");
  const hour = readInt(source.hour ?? extras.hour, 0, 23, 14, "hour");
  const minute = readInt(source.minute ?? extras.minute, 0, 59, 0, "minute");
  const weekday = readInt(source.weekday ?? extras.weekday, 0, 6, 1, "weekday");
  const cron = String(source.cron ?? extras.cron ?? "").trim();
  const onceRaw = source.onceAt ?? extras.onceAt ?? null;
  const every = readInt(source.every ?? extras.every, 1, 24 * 60, 2, "every");
  const unit = String(source.unit ?? extras.unit ?? "hours") === "minutes" ? "minutes" : "hours";
  const monthDay = readInt(source.monthDay ?? extras.monthDay, 1, 28, 1, "month day");
  const weekdays = Array.isArray(source.weekdays)
    ? source.weekdays.map((n) => readInt(n, 0, 6, 1, "weekday"))
    : [];
  if (kind === "cron") parseCron(cron);
  let onceAt = null;
  if (onceRaw) {
    const parsed = new Date(String(onceRaw));
    if (Number.isNaN(parsed.getTime())) throw httpError(400, "onceAt must be a time");
    onceAt = parsed.toISOString();
  }
  return {
    kind,
    hour,
    minute,
    weekday,
    cron: kind === "cron" ? cron : "",
    onceAt: kind === "once" ? onceAt : null,
    every,
    unit,
    monthDay,
    weekdays,
  };
}

/** @param {Date} after */
function nextHourly(after) {
  const next = new Date(after.getTime());
  next.setUTCSeconds(0, 0);
  next.setUTCMinutes(0);
  next.setUTCHours(next.getUTCHours() + 1);
  return next;
}

/** @param {Date} after @param {number} hour @param {number} minute */
function nextDaily(after, hour, minute) {
  const cursor = new Date(after.getTime());
  const candidate = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), hour, minute, 0, 0));
  if (candidate.getTime() <= after.getTime()) candidate.setUTCDate(candidate.getUTCDate() + 1);
  return candidate;
}

/** @param {Date} after @param {number} weekday @param {number} hour @param {number} minute */
function nextWeekly(after, weekday, hour, minute, weekdays) {
  const days = Array.isArray(weekdays) && weekdays.length ? weekdays : [weekday];
  const cursor = new Date(after.getTime());
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate() + offset, hour, minute, 0, 0));
    if (days.includes(day.getUTCDay()) && day.getTime() > after.getTime()) return day;
  }
  throw httpError(400, "weekly schedule has no next run");
}

/**
 * Next instant strictly after `after`.
 * `once` returns the scheduled time when it is still ahead, otherwise null.
 * @param {{ kind: string, hour?: number, minute?: number, weekday?: number, cron?: string, onceAt?: string | null }} spec
 * @param {Date | string | number} after
 */
export function nextRunAfter(spec, after) {
  const from = after instanceof Date ? after : new Date(after);
  if (Number.isNaN(from.getTime())) throw httpError(400, "invalid time");
  if (spec.kind === "interval") {
    const step = spec.unit === "minutes" ? (spec.every || 1) * 60_000 : (spec.every || 1) * 3_600_000;
    return new Date(from.getTime() + step);
  }
  if (spec.kind === "monthly") {
    const day = spec.monthDay || 1;
    let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), day, spec.hour ?? 14, spec.minute ?? 0, 0, 0));
    if (cursor.getTime() <= from.getTime()) cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, day, spec.hour ?? 14, spec.minute ?? 0, 0, 0));
    return cursor;
  }
  if (spec.kind === "hourly") return nextHourly(from);
  if (spec.kind === "daily") return nextDaily(from, spec.hour ?? 14, spec.minute ?? 0);
  if (spec.kind === "weekly") return nextWeekly(from, spec.weekday ?? 1, spec.hour ?? 14, spec.minute ?? 0, spec.weekdays);
  if (spec.kind === "cron") return nextCron(spec.cron || "", from);
  if (spec.kind === "once") {
    if (!spec.onceAt) return null;
    const when = new Date(spec.onceAt);
    if (Number.isNaN(when.getTime())) throw httpError(400, "onceAt must be a time");
    return when.getTime() > from.getTime() ? when : null;
  }
  throw httpError(400, "Unknown schedule");
}

/**
 * First slot for a newly saved task.
 * A one-shot with no time is due immediately. Other kinds wait for the next slot.
 * @param {{ kind: string, hour?: number, minute?: number, weekday?: number, cron?: string, onceAt?: string | null }} spec
 * @param {Date | string | number} now
 */
export function initialNextRun(spec, now) {
  const from = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(from.getTime())) throw httpError(400, "invalid time");
  if (spec.kind === "once") {
    if (!spec.onceAt) return new Date(from.getTime());
    const when = new Date(spec.onceAt);
    if (Number.isNaN(when.getTime())) throw httpError(400, "onceAt must be a time");
    return when;
  }
  return nextRunAfter(spec, new Date(from.getTime() - 1));
}

/** @param {{ enabled?: boolean, nextRunAt?: string | null }} task @param {Date} now */
export function isDue(task, now) {
  if (!task || task.enabled === false) return false;
  if (!task.nextRunAt) return false;
  const when = new Date(task.nextRunAt);
  if (Number.isNaN(when.getTime())) return false;
  return when.getTime() <= now.getTime();
}
