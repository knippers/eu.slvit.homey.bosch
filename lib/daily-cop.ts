/** Energy counters since installation, in kWh. */
export interface Counters {
  heat: number;
  used: number;
}

/** Counters at the first reading of a day. */
export interface DayStart extends Counters {
  date: string;
}

// Below this the counters are too coarse for a meaningful ratio.
const MIN_USED_KWH = 0.1;

/** Heat delivered per kWh of electricity, or null when nothing was used. */
export function cop({ heat, used }: Counters): number | null {
  return used > 0 ? heat / used : null;
}

/** COP since the first reading of `date`. Returns the start to save as well. */
export function dailyCop(
  start: DayStart | null,
  now: Counters,
  date: string
): { start: DayStart; cop: number | null } {
  // Lower counters mean a reset, for example after replacing the control unit.
  if (!start || start.date !== date || now.used < start.used || now.heat < start.heat) {
    return { start: { ...now, date }, cop: null };
  }
  const today = { heat: now.heat - start.heat, used: now.used - start.used };
  return { start, cop: today.used < MIN_USED_KWH ? null : cop(today) };
}

/** Local date as YYYY-MM-DD. Homey apps run in UTC, so the zone is needed. */
export function localDate(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
