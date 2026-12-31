import { recentDates } from "../lib/activity-report";
import {
  reviewQueues,
  type ReviewReport,
  type ReviewScope,
} from "../lib/review-report";

const minute = 60_000;

// Fictitious totals for the offline demo; they only scale with the period.
export function demoReviews(scope: ReviewScope): ReviewReport {
  let days = 1;
  while (days < 366 && recentDates(days, scope.to).from > scope.from) days++;
  const n = days * (scope.clientId ? 1 : 3);
  const waiting = (minutes: number) =>
    new Date(Date.now() - minutes * minute).toISOString();
  return {
    ...scope,
    observedTo: new Date().toISOString(),
    queues: [
      { queue: "FRAUD", opened: 8 * n, approved: 6 * n, refused: n, closedWithoutDecision: n - 1, open: 1, oldestOpenAt: waiting(26), medianDecisionMillis: 14 * minute, p95DecisionMillis: 95 * minute, taken: 0 },
      { queue: "MERCHANTS", opened: n, approved: n, refused: 0, closedWithoutDecision: 0, open: 0, medianDecisionMillis: 1500 * minute, p95DecisionMillis: 4100 * minute, taken: 0 },
      { queue: "SANCTIONS", opened: 2 * n, approved: 2 * n, refused: 0, closedWithoutDecision: 0, open: 0, medianDecisionMillis: 48 * minute, p95DecisionMillis: 240 * minute, taken: 0 },
      { queue: "TICKETS", opened: 5 * n, approved: 4 * n, refused: 0, closedWithoutDecision: 0, open: n, oldestOpenAt: waiting(2900), medianDecisionMillis: 380 * minute, p95DecisionMillis: 2600 * minute, taken: 5 * n - 1, medianTakenMillis: 22 * minute },
    ],
  };
}

export function demoReviewCsv(scope: ReviewScope) {
  const report = demoReviews(scope);
  const line = (...cells: (string | number | null | undefined)[]) =>
    cells
      .map((cell) => (typeof cell === "number" ? cell : `"${cell ?? ""}"`))
      .join(";");
  const lines = [
    line("Робота банку", "Надійшли з", "По", "ID компанії", "Рішення станом на"),
    line("Europe/Kyiv", scope.from, scope.to, scope.clientId ?? "Усі компанії", report.observedTo),
    "",
    line("Черга", "Надійшло", "Погоджено", "Відмовлено", "Закрито без рішення", "Відкрито", "Найдавніша відкрита", "Медіана до рішення, мс", "95-й процентиль до рішення, мс", "Взято в роботу", "Медіана до взяття в роботу, мс"),
    ...report.queues.map((q) =>
      line(reviewQueues[q.queue].name, q.opened, q.approved, q.refused, q.closedWithoutDecision, q.open, q.oldestOpenAt, q.medianDecisionMillis, q.p95DecisionMillis, q.queue === "TICKETS" ? q.taken : "", q.medianTakenMillis),
    ),
  ];
  return new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], {
    type: "text/csv;charset=utf-8",
  });
}
