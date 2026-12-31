import { describe, expect, it } from "vitest";
import { demoReviewCsv, demoReviews } from "../src/data/review-report";
import { reviewScopeError } from "../src/lib/review-report";

describe("bank work report", () => {
  it("shares the period limits of the operation report", () => {
    expect(reviewScopeError({ from: "2025-03-01", to: "2025-03-31" })).toBe("");
    expect(reviewScopeError({ from: "2025-03-01", to: "2025-04-01" })).toContain("31");
  });

  it("keeps every demo queue consistent and exports it", async () => {
    for (const scope of [
      { from: "2025-03-01", to: "2025-03-01", clientId: "demo-company-1" },
      { from: "2025-03-01", to: "2025-03-30" },
    ]) {
      for (const q of demoReviews(scope).queues)
        expect(q.approved + q.refused + q.closedWithoutDecision + q.open, q.queue).toBe(q.opened);
      expect(await demoReviewCsv(scope).text()).toContain('"Звернення";');
    }
  });
});
