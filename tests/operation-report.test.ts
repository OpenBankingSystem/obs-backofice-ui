import { describe, expect, it } from "vitest";
import { demoOperationCsv, demoOperations } from "../src/data/operation-report";
import { formatDuration, operationScopeError } from "../src/lib/operation-report";

const kind = "PAYMENT" as const;
const clientId = "01944852-4c86-7ccd-a339-4a02d7e61355";

describe("operation report", () => {
  it("limits the whole bank to 31 days and one company to 366", () => {
    expect(operationScopeError({ kind, from: "2025-03-01", to: "2025-03-31" })).toBe("");
    expect(operationScopeError({ kind, from: "2025-03-01", to: "2025-04-01" })).toContain("31");
    expect(operationScopeError({ kind, clientId, from: "2024-01-01", to: "2024-12-31" })).toBe("");
    expect(operationScopeError({ kind, clientId, from: "2024-01-01", to: "2025-01-01" })).toContain("366");
    for (const scope of [
      { kind, clientId: "x", from: "2025-03-01", to: "2025-03-01" },
      { kind, from: "2025-03-02", to: "2025-03-01" },
      { kind, from: "", to: "2025-03-01" },
      { kind, from: "2025-03-01", to: "9999-01-01" },
    ])
      expect(operationScopeError(scope)).not.toBe("");
  });

  it("formats durations with at most two units", () => {
    expect([undefined, 0, 9800, 9960, 60_000, 61_000, 3_600_000, 90_061_000].map(formatDuration)).toEqual([
      "—", "0 с", "9,8 с", "10 с", "1 хв", "1 хв 1 с", "1 год", "1 д 1 год",
    ]);
  });

  it("keeps the demo totals consistent and exports them", async () => {
    const scope = { kind, from: "2025-03-01", to: "2025-03-07" };
    const r = demoOperations(scope);
    expect(r.executed + r.rejected + r.cancelled + r.processing + r.notSubmitted).toBe(r.created);
    expect(r.created).toBe(840);
    expect(await demoOperationCsv(scope).text()).toContain('"EXECUTED";630;');
  });

  it("names the operations of the selected kind", async () => {
    const scope = { kind: "DEPOSIT" as const, from: "2025-03-01", to: "2025-03-01" };
    expect(demoOperations(scope).failures.every((f) => f.action.startsWith("DEPOSIT_INSTRUCTION_"))).toBe(true);
    expect(await demoOperationCsv(scope).text()).toContain('"Депозити"');
  });
});
