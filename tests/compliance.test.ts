import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blockingLists,
  complianceError,
  listProblem,
  roleLabel,
  validReason,
  type SanctionsList,
} from "../src/lib/compliance";
import { ApiError } from "../src/lib/api";
import { canManageResource, canReadResource } from "../src/lib/access";

const list = (value: Partial<SanctionsList>): SanctionsList => ({
  code: "UN",
  required: true,
  version: 3,
  subjects: 10,
  fresh: true,
  ...value,
});
afterEach(() => vi.restoreAllMocks());

describe("sanctions cases", () => {
  it("lets only the security team decide, whatever other roles or grants say", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN", "SECURITY", "REGULATOR"])
      expect(canReadResource("compliance", [role], [])).toBe(true);
    expect(canReadResource("compliance", ["MANAGER"], [])).toBe(false);
    expect(canReadResource("compliance", ["MANAGER"], ["compliance.read"])).toBe(true);
    for (const role of ["ADMIN", "SUPER_ADMIN", "REGULATOR", "MANAGER"])
      expect(canManageResource("compliance", [role], ["compliance.manage"])).toBe(false);
    expect(canManageResource("compliance", ["ADMIN", "SECURITY"], [])).toBe(true);
  });
  it("reports the required lists that stop every payment", () => {
    expect(listProblem(list({}))).toBeNull();
    const stale = list({ fresh: false });
    const refused = list({ lastError: "INVALID_LIST_SIGNATURE" });
    const missing = list({ version: 0, fresh: false });
    expect(blockingLists([list({}), stale, refused, missing, list({ required: false, fresh: false })])).toEqual([stale, refused, missing]);
    expect(listProblem(list({ lastError: "SOMETHING_NEW" }))).toBe("SOMETHING_NEW");
  });
  it("counts the reason without the spaces around it", () => {
    expect(validReason("Інша особа")).toBe(true);
    expect(validReason("   коротко   ")).toBe(false);
    expect(validReason("а".repeat(1001))).toBe(false);
  });
  it("names parties and tells about a case decided by a colleague", () => {
    expect(roleLabel("correspondent_2")).toBe("Банк-кореспондент 2");
    expect(roleLabel("beneficiary_bank")).toBe("Банк отримувача");
    expect(complianceError(new ApiError(409, "UPSTREAM_CONFLICT"))).toContain("вже змінено");
  });
});
