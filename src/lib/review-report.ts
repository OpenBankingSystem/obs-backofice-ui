import { saveActivityCsv } from "./activity-report";
import { ApiError, apiRequest } from "./api";
import { operationScopeError } from "./operation-report";

export type ReviewScope = { clientId?: string; from: string; to: string };

export const reviewQueues: Record<string, { name: string; waits: string }> = {
  FRAUD: { name: "Антифрод", waits: "Платежі, утримані до рішення служби безпеки" },
  SANCTIONS: { name: "Санкції", waits: "Можливі збіги зі списками" },
  TICKETS: { name: "Звернення", waits: "Від створення до відповіді з рішенням" },
  MERCHANTS: { name: "Магазини", waits: "Підписані заявки на еквайринг" },
};

export type ReviewQueue = {
  queue: string;
  opened: number;
  approved: number;
  refused: number;
  closedWithoutDecision: number;
  open: number;
  oldestOpenAt?: string | null;
  medianDecisionMillis?: number | null;
  p95DecisionMillis?: number | null;
  taken: number;
  medianTakenMillis?: number | null;
};

export type ReviewReport = ReviewScope & {
  observedTo: string;
  queues: ReviewQueue[];
};

const route = "/api/backoffice/v1/reports/reviews";

export const reviewScopeError = (scope: ReviewScope, demo = false) =>
  operationScopeError({ ...scope, kind: "PAYMENT" }, demo);

const count = (value: unknown) =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const optional = (value: unknown, valid: (value: unknown) => boolean) =>
  value == null || valid(value);
const date = (value: unknown) =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

export async function fetchReviewReport(
  { clientId, from, to }: ReviewScope,
  signal?: AbortSignal,
) {
  const data = await apiRequest<ReviewReport>(route, {
    method: "POST",
    body: { clientId, from, to },
    signal,
  });
  if (
    !data ||
    (data.clientId || undefined) !== clientId ||
    data.from !== from ||
    data.to !== to ||
    !date(data.observedTo) ||
    !Array.isArray(data.queues) ||
    data.queues.some(
      (row) =>
        typeof row?.queue !== "string" ||
        ![
          row.opened,
          row.approved,
          row.refused,
          row.closedWithoutDecision,
          row.open,
          row.taken,
        ].every(count) ||
        row.approved + row.refused + row.closedWithoutDecision + row.open !==
          row.opened ||
        ![
          row.medianDecisionMillis,
          row.p95DecisionMillis,
          row.medianTakenMillis,
        ].every((value) => optional(value, count)) ||
        !optional(row.oldestOpenAt, date),
    )
  )
    throw new ApiError(200, "INVALID_RESPONSE");
  return data;
}

export function fetchReviewCsv(
  { clientId, from, to }: ReviewScope,
  signal?: AbortSignal,
) {
  return apiRequest<Blob>(route + ".csv", {
    method: "POST",
    body: { clientId, from, to },
    responseType: "csv",
    signal,
  });
}

export function saveReviewCsv(file: Blob, scope: ReviewScope) {
  saveActivityCsv(file, scope, "reviews");
}
