function getDateTimeParts(
  date: Date,
  timeZone: string,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }

  return {
    year: map.year ?? date.getUTCFullYear(),
    month: map.month ?? date.getUTCMonth() + 1,
    day: map.day ?? date.getUTCDate(),
    hour: (map.hour ?? 0) === 24 ? 0 : (map.hour ?? 0),
    minute: map.minute ?? 0,
    second: map.second ?? 0,
  };
}

/** Formats an ISO timestamp or Date as YYYY-MM-DD in the given IANA timezone. */
export function formatDateInTimezone(
  isoOrDate: string | Date,
  timeZone: string,
): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const p = getDateTimeParts(date, timeZone);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Converts a wall-clock YYYY-MM-DD + time in an IANA timezone to a UTC ISO string. */
export function zonedWallClockToUtcIso(
  ymd: string,
  timeZone: string,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
): string {
  const [yRaw, mRaw, dRaw] = ymd.split("-");
  const y = Number.parseInt(yRaw ?? "2026", 10);
  const m = Number.parseInt(mRaw ?? "1", 10);
  const d = Number.parseInt(dRaw ?? "1", 10);

  const targetUtcMs = Date.UTC(y, m - 1, d, hour, minute, second, ms);

  const computeOffset = (utcMs: number): number => {
    const p = getDateTimeParts(new Date(utcMs), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, ms);
    return asUtc - utcMs;
  };

  const firstOffset = computeOffset(targetUtcMs);
  const refinedUtcMs = targetUtcMs - firstOffset;
  const secondOffset = computeOffset(refinedUtcMs);
  const finalUtcMs = targetUtcMs - secondOffset;

  return new Date(finalUtcMs).toISOString();
}

/** Adds signed days to a YYYY-MM-DD calendar date string. */
export function addDaysToYmd(ymd: string, days: number): string {
  const [yRaw, mRaw, dRaw] = ymd.split("-");
  const date = new Date(
    Date.UTC(
      Number.parseInt(yRaw ?? "2026", 10),
      Number.parseInt(mRaw ?? "1", 10) - 1,
      Number.parseInt(dRaw ?? "1", 10) + days,
    ),
  );
  return date.toISOString().slice(0, 10);
}

export interface CalendarWindow {
  anchorDate: string;
  windowStartDate: string;
  windowEndExclusiveDate: string;
  windowStartIso: string;
  windowEndIso: string;
  monthStartDate: string;
  monthEndExclusiveDate: string;
  weekStartDate: string;
  weekEndExclusiveDate: string;
}

/** Computes day/week/month calendar boundaries in the studio's timezone. */
export function getCalendarWindow(
  view: "day" | "week" | "month",
  anchorDateInput: string | undefined,
  timeZone: string,
  now: Date = new Date(),
): CalendarWindow {
  const anchorDate = anchorDateInput ?? formatDateInTimezone(now, timeZone);
  const [yRaw, mRaw, dRaw] = anchorDate.split("-");
  const year = Number.parseInt(yRaw ?? "2026", 10);
  const month = Number.parseInt(mRaw ?? "1", 10);
  const day = Number.parseInt(dRaw ?? "1", 10);

  const anchorUtc = new Date(Date.UTC(year, month - 1, day));
  const mondayOffset = (anchorUtc.getUTCDay() + 6) % 7;
  const weekStartDate = addDaysToYmd(anchorDate, -mondayOffset);
  const weekEndExclusiveDate = addDaysToYmd(weekStartDate, 7);

  const monthStartDate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
  const nextMonthDate = new Date(Date.UTC(year, month, 1))
    .toISOString()
    .slice(0, 10);

  let windowStartDate = anchorDate;
  let windowEndExclusiveDate = addDaysToYmd(anchorDate, 1);

  if (view === "week") {
    windowStartDate = weekStartDate;
    windowEndExclusiveDate = weekEndExclusiveDate;
  } else if (view === "month") {
    windowStartDate = monthStartDate;
    windowEndExclusiveDate = nextMonthDate;
  }

  return {
    anchorDate,
    windowStartDate,
    windowEndExclusiveDate,
    windowStartIso: zonedWallClockToUtcIso(windowStartDate, timeZone, 0, 0, 0, 0),
    windowEndIso: zonedWallClockToUtcIso(
      windowEndExclusiveDate,
      timeZone,
      0,
      0,
      0,
      0,
    ),
    monthStartDate,
    monthEndExclusiveDate: nextMonthDate,
    weekStartDate,
    weekEndExclusiveDate,
  };
}
