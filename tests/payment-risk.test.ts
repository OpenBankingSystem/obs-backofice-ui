import { describe, expect, it } from "vitest";
import {
  beneficiaryAccount,
  canHoldDemoPayment,
  demoConfirmedFraudBlock,
  demoPaymentReview,
  matchingReview,
  recipientBlockBody,
  validateResolution,
  withDemoReview,
} from "../src/lib/payment-risk";
import type { Row } from "../src/data/resources";

const now = Date.parse("2026-10-13T10:00:00Z");
const row: Row = {
  id: "payment-1",
  state: "QUEUED",
  clientId: "company-1",
  amountMinor: "10000",
  currency: "UAH",
  _raw: { state: "QUEUED", data: { beneficiary: { account: "UA1234567890" } } },
};

describe("payment fraud decisions", () => {
  it("reads the full recipient account from the payment contract", () => {
    expect(beneficiaryAccount(row)).toBe("UA1234567890");
    expect(recipientBlockBody(row, " FR-1 ", 30, now)).toEqual({
      subject: { counterparty: { kind: "COUNTERPARTY_KIND_ACCOUNT", value: "UA1234567890" } },
      effect: "BLOCK_EFFECT_DENY",
      caseReference: "FR-1",
      expiresAt: "2026-11-12T10:00:00.000Z",
    });
  });

  it("enforces a case number, known recipient and a finite 90-day block", () => {
    expect(() => recipientBlockBody(row, "", 1, now)).toThrow("номер кейсу");
    for (const days of [0, 91, 1.5, NaN])
      expect(() => recipientBlockBody(row, "FR-1", days, now)).toThrow("від 1 до 90");
    expect(() => recipientBlockBody({ id: "unknown" }, "FR-1", 1, now)).toThrow("немає повного рахунку");
  });

  it("keeps real payment execution states when setting a demo hold or rejection", () => {
    const review = demoPaymentReview(row, "FR-1", now);
    const held = withDemoReview(row, review);
    expect(held.fraudDisposition).toBe("HOLD");
    expect(held.state).toBe("QUEUED");
    expect(held._raw).toBe(row._raw);
    expect(withDemoReview(row, { ...review, status: "REVIEW_STATUS_REJECTED" }).state).toBe("QUEUED");
    const executed = { ...row, state: "EXECUTED", _raw: { state: "EXECUTED" } };
    expect(canHoldDemoPayment(executed)).toBe(false);
    expect(withDemoReview(executed, demoPaymentReview(executed, "FR-2", now))).toMatchObject({ state: "EXECUTED", fraudDisposition: "REVIEW" });
    expect(canHoldDemoPayment({ ...row, state: "IN_BANK" })).toBe(false);
  });

  it("releases only legitimate, pending and unexpired reviews", () => {
    const review = demoPaymentReview(row, "FR-1", now);
    expect(() => validateResolution(review, "REVIEW_OUTCOME_RELEASE", "ASSESSMENT_LABEL_SUSPECTED_FRAUD", "FR-1", now)).toThrow("Легітимна");
    expect(() => validateResolution(review, "REVIEW_OUTCOME_REJECT", "ASSESSMENT_LABEL_LEGITIMATE", "FR-1", now)).toThrow("підозру");
    expect(() => validateResolution(review, "REVIEW_OUTCOME_REJECT", "ASSESSMENT_LABEL_CONFIRMED_FRAUD", "FR-1", now + 86_400_000)).toThrow("строк минув");
    expect(validateResolution(review, "REVIEW_OUTCOME_RELEASE", "ASSESSMENT_LABEL_LEGITIMATE", "FR-1", now).outcome).toBe("REVIEW_OUTCOME_RELEASE");
  });

  it("matches the payment rather than the first review in the queue", () => {
    const review = demoPaymentReview(row, "FR-1");
    const unrelated = { ...review, assessmentId: "other", paymentId: "payment-2" };
    expect(matchingReview([{ ...unrelated, id: unrelated.assessmentId }, { ...review, id: review.assessmentId }], row.id)?.assessmentId).toBe(review.assessmentId);
    expect(matchingReview([{ ...unrelated, id: unrelated.assessmentId }], row.id)).toBeNull();
  });

  it("creates the same 90-day masked watchlist entry from queue and payment decisions", () => {
    const review = {
      ...demoPaymentReview(row, "FR-1", now),
      status: "REVIEW_STATUS_REJECTED",
      label: "ASSESSMENT_LABEL_CONFIRMED_FRAUD" as const,
    };
    const fromQueue = demoConfirmedFraudBlock(review, undefined, now);
    expect(fromQueue).toEqual(demoConfirmedFraudBlock(review, row, now));
    expect(fromQueue).toMatchObject({
      placedByPolicy: "CONFIRMED_FRAUD",
      counterparty: { kind: "COUNTERPARTY_KIND_ACCOUNT", hint: "…7890" },
      expiresAt: "2027-01-11T10:00:00.000Z",
    });
    expect(JSON.stringify(fromQueue)).not.toContain("UA1234567890");
    expect(demoConfirmedFraudBlock({ ...review, beneficiaryAccount: undefined }, row, now)).toEqual(fromQueue);
    expect(demoConfirmedFraudBlock({ ...review, beneficiaryAccount: undefined }, undefined, now)).toBeNull();
    expect(demoConfirmedFraudBlock({ ...review, label: "ASSESSMENT_LABEL_SUSPECTED_FRAUD" }, row, now)).toBeNull();
    expect(demoConfirmedFraudBlock({ ...review, status: "REVIEW_STATUS_RELEASED" }, row, now)).toBeNull();
  });
});
