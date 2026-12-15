/**
 * CBA semesters, by date:
 *   Dec 20 - Jul 31  → Spring (the Spring that starts in the new year)
 *   Aug 1  - Dec 19  → Fall
 * Keep in sync with apps/backend/app/core/semester.py.
 */
export function currentSemester(now: Date = new Date()): { term: "Spring" | "Fall"; year: number; label: string } {
  const y = now.getFullYear();
  const m = now.getMonth(); // 0 = Jan
  const afterDec20 = m === 11 && now.getDate() >= 20;
  if (afterDec20) return { term: "Spring", year: y + 1, label: `Spring ${y + 1}` };
  if (m >= 7) return { term: "Fall", year: y, label: `Fall ${y}` };
  return { term: "Spring", year: y, label: `Spring ${y}` };
}
