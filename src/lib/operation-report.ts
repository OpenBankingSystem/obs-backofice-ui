import {
  activityScopeError,
  recentDates,
  saveActivityCsv,
} from "./activity-report";
import { ApiError, apiRequest } from "./api";

export type OperationKind = "PAYMENT" | "CURRENCY_EXCHANGE" | "DEPOSIT";

export const operationKinds: Record<OperationKind, string> = {
  PAYMENT: "Платежі",
  CURRENCY_EXCHANGE: "Обмін валют",
  DEPOSIT: "Депозити",
};

export type OperationScope = {
  kind: OperationKind;
  clientId?: string;
  from: string;
  to: string;
};

export type OperationStage = {
  stage: string;
  operations: number;
  medianMillis?: number | null;
  p95Millis?: number | null;
};

export type OperationFailure = {
  action: string;
  outcome: string;
  reasonCode: string;
  events: number;
  operations: number;
};

export type OperationReport = OperationScope & {
  created: number;
  executed: number;
  rejected: number;
  cancelled: number;
  processing: number;
  notSubmitted: number;
  observedTo: string;
  stages: OperationStage[];
  failures: OperationFailure[];
};

const route = "/api/backoffice/v1/reports/operations";
export const bankDays = 31;

export function operationScopeError(scope: OperationScope, demo = false) {
  // The shared rules need a subject; any valid one stands in for the whole bank.
  const error = activityScopeError(
    scope.clientId
      ? scope
      : { ...scope, userId: "00000000-0000-4000-8000-000000000000" },
    demo,
  );
  if (error || scope.clientId) return error;
  return scope.from < recentDates(bankDays, scope.to).from
    ? "Для всіх компаній виберіть не більше 31 дня або вкажіть компанію."
    : "";
}

const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
const duration = (value: unknown) => value == null || count(value);

export async function fetchOperationReport(
  { kind, clientId, from, to }: OperationScope,
  signal?: AbortSignal,
) {
  const data = await apiRequest<OperationReport>(route, {
    method: "POST",
    body: { kind, clientId, from, to },
    signal,
  });
  if (
    !data ||
    data.kind !== kind ||
    (data.clientId || undefined) !== clientId ||
    data.from !== from ||
    data.to !== to ||
    ![
      data.created,
      data.executed,
      data.rejected,
      data.cancelled,
      data.processing,
      data.notSubmitted,
    ].every(count) ||
    data.executed +
      data.rejected +
      data.cancelled +
      data.processing +
      data.notSubmitted !==
      data.created ||
    !Number.isFinite(Date.parse(data.observedTo)) ||
    !Array.isArray(data.stages) ||
    data.stages.some(
      (row) =>
        typeof row?.stage !== "string" ||
        !count(row.operations) ||
        !duration(row.medianMillis) ||
        !duration(row.p95Millis),
    ) ||
    !Array.isArray(data.failures) ||
    data.failures.some(
      (row) =>
        typeof row?.action !== "string" ||
        typeof row.outcome !== "string" ||
        typeof row.reasonCode !== "string" ||
        !count(row.events) ||
        !count(row.operations),
    )
  )
    throw new ApiError(200, "INVALID_RESPONSE");
  return data;
}

export function fetchOperationCsv(
  { kind, clientId, from, to }: OperationScope,
  signal?: AbortSignal,
) {
  return apiRequest<Blob>(route + ".csv", {
    method: "POST",
    body: { kind, clientId, from, to },
    responseType: "csv",
    signal,
  });
}

export function saveOperationCsv(file: Blob, scope: OperationScope) {
  saveActivityCsv(file, scope, scope.kind.toLowerCase().replace("_", "-"));
}

/** Compact duration: tenths below ten seconds, then the two largest units. */
export function formatDuration(millis?: number | null) {
  if (millis == null) return "—";
  if (millis < 9_950)
    return `${(millis / 1000).toLocaleString("uk-UA", { maximumFractionDigits: 1 })} с`;
  const seconds = Math.round(millis / 1000);
  const units: [number, string][] = [
    [Math.floor(seconds / 86_400), "д"],
    [Math.floor(seconds / 3600) % 24, "год"],
    [Math.floor(seconds / 60) % 60, "хв"],
    [seconds % 60, "с"],
  ];
  const first = units.findIndex(([value]) => value > 0);
  return units
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) => `${value} ${unit}`)
    .join(" ");
}
