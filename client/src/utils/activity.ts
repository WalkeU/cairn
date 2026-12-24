export const WEEKS = 53; // a full year
export const WEEKS_NARROW = 26; // shown on small screens

export interface Day {
  date: Date;
  count: number;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Unix seconds -> weeks, Monday first, oldest first; the last week ends with today. */
export function activityWeeks(times: number[], now = new Date(), weeks = WEEKS): Day[][] {
  const counts = new Map<string, number>();
  for (const s of times) {
    const k = dayKey(new Date(s * 1000));
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const weekday = (now.getDay() + 6) % 7;
  return Array.from({ length: weeks }, (_, w) => {
    const days = w === weeks - 1 ? weekday + 1 : 7;
    return Array.from({ length: days }, (_, d) => {
      // Calendar arithmetic, so a 23 or 25 hour day shifts nothing.
      const back = (weeks - 1 - w) * 7 + weekday - d;
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      return { date, count: counts.get(dayKey(date)) ?? 0 };
    });
  });
}

/** Colour step of a day. The steps are fixed, so a day keeps its colour when a busier one appears. */
export const LEVELS = ["0", "1-4", "5-14", "15-39", "40+"];
export const level = (n: number) => (n <= 0 ? 0 : n < 5 ? 1 : n < 15 ? 2 : n < 40 ? 3 : 4);

/** The busiest day, the longest run of days with entries, and the busiest hour of the day. */
export function activityFacts(weeks: Day[][], times: number[]) {
  let busiest: Day | null = null;
  let run = 0;
  let streak = 0;
  for (const day of weeks.flat()) {
    run = day.count ? run + 1 : 0;
    streak = Math.max(streak, run);
    if (day.count && (!busiest || day.count > busiest.count)) busiest = day;
  }
  const hours = new Array<number>(24).fill(0);
  for (const s of times) hours[new Date(s * 1000).getHours()]++;
  const top = Math.max(...hours);
  return { busiest, streak, hour: top ? hours.indexOf(top) : null };
}
