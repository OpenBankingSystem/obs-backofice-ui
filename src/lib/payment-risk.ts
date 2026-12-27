import type { Row } from "../data/resources";
import type { FraudBlock, FraudLabel, PaymentReview } from "./api";

export type ReviewOutcome = "REVIEW_OUTCOME_RELEASE" | "REVIEW_OUTCOME_REJECT";
const day = 86_400_000;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function beneficiaryAccount(row: Row): string {
  const raw = object(row._raw);
  const data = object(raw.data);
  const account =
    object(data.beneficiary).account ??
    object(row.beneficiary).account ??
    row.beneficiaryAccount ??
    "";
  return typeof account === "string" ? account.trim() : "";
}

export function canHoldDemoPayment(row: Row): boolean {
  const state = String(row.state ?? object(row._raw).state ?? "");
  return ["DRAFT", "READY", "AUTHORIZED", "QUEUED"].includes(state);
}

export function pendingReview(
  review: PaymentReview | null,
  now = Date.now(),
): boolean {
  return Boolean(
    review &&
      review.status === "REVIEW_STATUS_PENDING" &&
      Date.parse(review.reviewDeadline) > now,
  );
}

export function validateCaseReference(value: string): string {
  const result = value.trim();
  if (!result || result.length > 128)
    throw new Error("Введіть номер кейсу довжиною від 1 до 128 символів.");
  return result;
}

export function validateResolution(
  review: PaymentReview,
  outcome: ReviewOutcome,
  label: FraudLabel,
  caseReference: string,
  now = Date.now(),
) {
  if (!pendingReview(review, now))
    throw new Error("Перевірка завершена або строк минув. Оновіть її статус.");
  if (
    outcome === "REVIEW_OUTCOME_RELEASE" &&
    label !== "ASSESSMENT_LABEL_LEGITIMATE"
  )
    throw new Error(
      "Дозволити платіж можна лише з міткою «Легітимна операція».",
    );
  if (
    outcome === "REVIEW_OUTCOME_REJECT" &&
    label === "ASSESSMENT_LABEL_LEGITIMATE"
  )
    throw new Error(
      "Для блокування оберіть підозру або підтверджене шахрайство.",
    );
  return {
    outcome,
    label,
    caseReference: validateCaseReference(caseReference),
  };
}

export function recipientBlockBody(
  row: Row,
  caseReference: string,
  durationDays: number,
  now = Date.now(),
) {
  const account = beneficiaryAccount(row);
  if (!account || account.length > 64)
    throw new Error(
      "У деталях платежу немає повного рахунку отримувача для блокування.",
    );
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 90)
    throw new Error("Строк блокування має бути від 1 до 90 днів.");
  return {
    subject: {
      counterparty: { kind: "COUNTERPARTY_KIND_ACCOUNT", value: account },
    },
    effect: "BLOCK_EFFECT_DENY",
    caseReference: validateCaseReference(caseReference),
    expiresAt: new Date(now + durationDays * day).toISOString(),
  };
}

export function demoPaymentReview(
  row: Row,
  caseReference: string,
  now = Date.now(),
): PaymentReview {
  const account = beneficiaryAccount(row);
  return {
    assessmentId: `demo-review-${row.id}`,
    clientId: String(row.clientId ?? ""),
    userId: String(
      object(row._raw).createdBy ?? row.createdBy ?? "demo-user-1",
    ),
    paymentId: row.id,
    paymentRevision: String(row.revision ?? "1"),
    amountMinor: String(row.amountMinor ?? "0"),
    currency: String(row.currency ?? "UAH"),
    paymentType: String(row.type ?? "DOMESTIC"),
    ...(account
      ? {
          beneficiaryAccount: {
            kind: "COUNTERPARTY_KIND_ACCOUNT",
            hint: `…${account.slice(-4)}`,
          },
        }
      : {}),
    newBeneficiary: false,
    signals: [
      canHoldDemoPayment(row)
        ? "MANUAL_SECURITY_REVIEW:HOLD"
        : "MANUAL_SECURITY_REPORT:REVIEW",
    ],
    assessedAt: new Date(now).toISOString(),
    reviewDeadline: new Date(now + day).toISOString(),
    status: "REVIEW_STATUS_PENDING",
    caseReference: validateCaseReference(caseReference),
  };
}

/** Mirrors the service's automatic 90-day watchlist entry using only a mask. */
export function demoConfirmedFraudBlock(
  review: PaymentReview,
  payment?: Row,
  now = Date.now(),
): FraudBlock | null {
  if (
    review.status !== "REVIEW_STATUS_REJECTED" ||
    review.label !== "ASSESSMENT_LABEL_CONFIRMED_FRAUD"
  )
    return null;
  const account = payment ? beneficiaryAccount(payment) : "";
  const counterparty =
    review.beneficiaryAccount ??
    (account
      ? { kind: "COUNTERPARTY_KIND_ACCOUNT", hint: `…${account.slice(-4)}` }
      : undefined);
  if (!counterparty?.hint || counterparty.kind !== "COUNTERPARTY_KIND_ACCOUNT")
    return null;
  return {
    blockId: `demo-confirmed-${review.assessmentId}`,
    counterparty,
    effect: "BLOCK_EFFECT_DENY",
    status: "BLOCK_STATUS_ACTIVE",
    caseReference: review.caseReference,
    placedByPolicy: "CONFIRMED_FRAUD",
    placedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 90 * day).toISOString(),
  };
}

export function demoFraudBlockRow(block: FraudBlock): Row {
  return {
    ...block,
    id: block.blockId,
    subject: block.counterparty?.hint,
    status: "ACTIVE",
    _raw: block,
  };
}

/** Fraud disposition is separate from the payment owner's execution state. */
export function withDemoReview(row: Row, review: PaymentReview): Row {
  return {
    ...row,
    fraudReview: review,
    fraudDisposition:
      review.status === "REVIEW_STATUS_PENDING"
        ? canHoldDemoPayment(row)
          ? "HOLD"
          : "REVIEW"
        : review.status === "REVIEW_STATUS_RELEASED"
          ? "RELEASE"
          : "DENY",
  };
}

export function reviewFromRow(row: Row | undefined): PaymentReview | null {
  const value = object(row?.fraudReview ?? row);
  if (!value.assessmentId || !value.paymentId || !value.status) return null;
  return value as unknown as PaymentReview;
}

export function matchingReview(
  rows: Row[],
  paymentId: string,
): PaymentReview | null {
  return (
    rows
      .map(reviewFromRow)
      .filter((review): review is PaymentReview =>
        Boolean(review && review.paymentId === paymentId),
      )
      .sort(
        (left, right) =>
          Number(pendingReview(right)) - Number(pendingReview(left)) ||
          Date.parse(right.assessedAt) - Date.parse(left.assessedAt),
      )[0] ?? null
  );
}
