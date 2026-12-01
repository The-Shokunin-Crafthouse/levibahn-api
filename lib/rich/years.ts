/** End year of "2023 to 2026" (2026) or "2024 to now" (this year); anything else sorts last. */
export function endYear(years: string, now = new Date()): number {
  const t = years.trim();
  if (/^\d{4} to now$/.test(t)) return now.getUTCFullYear();
  const m = /^\d{4} to (\d{4})$/.exec(t);
  return m ? Number(m[1]) : Number.NEGATIVE_INFINITY;
}
