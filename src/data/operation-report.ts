import { recentDates } from "../lib/activity-report";
import {
  operationKinds,
  type OperationReport,
  type OperationScope,
} from "../lib/operation-report";

// Fictitious totals for the offline demo; they only scale with the period.
export function demoOperations(scope: OperationScope): OperationReport {
  let days = 1;
  while (days < 366 && recentDates(days, scope.to).from > scope.from) days++;
  const n = days * (scope.clientId ? 1 : 6);
  const [prefix, retry, refused] = {
    PAYMENT: ["PAYMENT", "DISPATCH_RETRY", "BANK_REJECTED"],
    CURRENCY_EXCHANGE: ["CURRENCY_EXCHANGE", "DISPATCH_POSTPONED", "REJECTED"],
    DEPOSIT: ["DEPOSIT_INSTRUCTION", "DISPATCH_POSTPONED", "REJECTED"],
  }[scope.kind];
  return {
    ...scope,
    created: 20 * n,
    executed: 15 * n,
    rejected: 2 * n,
    cancelled: n,
    processing: n,
    notSubmitted: n,
    observedTo: new Date().toISOString(),
    stages: [
      { stage: "CREATED", operations: 20 * n, medianMillis: 0, p95Millis: 0 },
      { stage: "READY", operations: 19 * n, medianMillis: 48_000, p95Millis: 610_000 },
      { stage: "AUTHORIZED", operations: 18 * n, medianMillis: 540_000, p95Millis: 14_700_000 },
      { stage: "SUBMITTED", operations: 18 * n, medianMillis: 600_000, p95Millis: 15_000_000 },
      { stage: "ACCEPTED_BY_BANK", operations: 16 * n, medianMillis: 612_000, p95Millis: 15_300_000 },
      { stage: "EXECUTED", operations: 15 * n, medianMillis: 940_000, p95Millis: 19_800_000 },
    ],
    failures: [
      { action: `${prefix}_${retry}`, outcome: "FAILED", reasonCode: "BANK_CONNECTOR_UNAVAILABLE", events: 3 * n, operations: 2 * n },
      { action: `${prefix}_${refused}`, outcome: "FAILED", reasonCode: "BANK_REJECTED", events: n, operations: n },
      { action: `${prefix}_DISPATCH_FAILED`, outcome: "FAILED", reasonCode: "DISPATCH_ATTEMPTS_EXHAUSTED", events: n, operations: n },
    ],
  };
}

export function demoOperationCsv(scope: OperationScope) {
  const report = demoOperations(scope);
  const line = (...cells: (string | number | null | undefined)[]) =>
    cells
      .map((cell) => (typeof cell === "number" ? cell : `"${cell ?? ""}"`))
      .join(";");
  const lines = [
    line("Проходження операцій", "Операції", "Створені з", "По", "ID компанії", "Результати станом на"),
    line("Europe/Kyiv", operationKinds[scope.kind], scope.from, scope.to, scope.clientId ?? "Усі компанії", report.observedTo),
    line("Створено", "Виконано", "Відхилено", "Скасовано", "В обробці", "Не подано"),
    line(report.created, report.executed, report.rejected, report.cancelled, report.processing, report.notSubmitted),
    "",
    line("Етап", "Операцій", "Медіана від створення, мс", "95-й процентиль від створення, мс"),
    ...report.stages.map((s) => line(s.stage, s.operations, s.medianMillis, s.p95Millis)),
    "",
    line("Дія", "Результат", "Причина", "Подій", "Операцій"),
    ...report.failures.map((f) => line(f.action, f.outcome, f.reasonCode, f.events, f.operations)),
  ];
  return new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], {
    type: "text/csv;charset=utf-8",
  });
}
