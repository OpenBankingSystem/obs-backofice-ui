import { describe, expect, it } from "vitest";
import { companyPermissionRows, membershipRoles, payrollEmployeePayload, payrollEmployeeSalary, salaryLabel, salaryRateMinor } from "../src/lib/company-access";

describe("company membership permissions", () => {
  it("keeps company boundaries, multiple roles, overrides and their provenance", () => {
    const member = { id: "m", clientId: "c", _raw: { policy: {
      roles: ["VIEWER", "OPERATOR"], overrides: [{ featureCode: "PAYMENTS_CREATE", action: "CREATE", effect: "PERMISSION_EFFECT_DENY", resourceType: "ACCOUNT", resourceId: "account-1" }],
    } } };
    const rows = companyPermissionRows(member, [
      { id: "VIEWER", clientId: "c", permissions: [{ featureCode: "PAYMENTS_VIEW", action: "READ" }] },
      { id: "OPERATOR", clientId: "c", permissions: [{ featureCode: "PAYMENTS_CREATE", action: "CREATE" }] },
      { id: "VIEWER", clientId: "another-company", permissions: [{ featureCode: "ALL", action: "DELETE" }] },
      { id: "OWNER", clientId: "c", permissions: [{ featureCode: "ALL", action: "MANAGE" }] },
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({ effect: "ALLOW", source: "Роль OPERATOR" });
    expect(rows[2]).toEqual({ featureCode: "PAYMENTS_CREATE", action: "CREATE", effect: "DENY", resourceType: "ACCOUNT", resourceId: "account-1", source: "Особисте правило" });
  });
  it("does not invent permissions for empty roles and accepts the demo string shape", () => {
    const member = { id: "m", clientId: "c", roles: "VIEWER, OPERATOR" };
    expect(membershipRoles(member)).toEqual(["VIEWER", "OPERATOR"]);
    expect(companyPermissionRows(member, [{ id: "VIEWER", clientId: "c", permissions: [] }])).toEqual([]);
  });
});

describe("salary enrollment contract", () => {
  const salary = { mode: "EXTERNAL_BANK" as const, productId: "product", projectId: "project", recipientIban: "UA320000000000000000000000001", bankName: "Інший банк", taxId: "0012345678", employeeNumber: "0042", hiredDate: "2026-10-13", rate: "35000,51", primaryEmployment: true };
  it("preserves money precision and only emits supported Employee fields", () => {
    const payload = payrollEmployeePayload(salary, { id: "u", firstName: "Ірина", lastName: "Бондар" }, "Бухгалтер", "membership:m");
    expect(payload).toMatchObject({ userId: "u", fullName: "Ірина Бондар", employeeNumber: "0042", taxId: "0012345678", compensation: { type: "FIXED", rateMinor: "3500051" }, taxProfile: { primaryEmployment: true, contributionCategory: "STANDARD", fullMonthOrAllScheduledDays: false, minimumContributionEligible: false } });
    expect(payload).not.toHaveProperty("productId");
    expect(payload).not.toHaveProperty("projectId");
    expect(payload).not.toHaveProperty("mode");
    expect(salaryRateMinor("90071992547409.93")).toBe("9007199254740993");
  });
  it("rejects invalid dates, missing bank details and unrepresentable amounts before membership submission", () => {
    expect(() => payrollEmployeePayload({ ...salary, hiredDate: "2026-02-31" }, { id: "u", name: "Ірина" }, "", "m")).toThrow("дату");
    expect(() => payrollEmployeePayload({ ...salary, recipientIban: "UA123" }, { id: "u", name: "Ірина" }, "", "m")).toThrow("IBAN");
    expect(() => payrollEmployeePayload({ ...salary, contributionCategory: "DISABILITY" }, { id: "u", name: "Ірина" }, "", "m")).toThrow("документ");
    expect(() => salaryRateMinor("92233720368547758.08")).toThrow("ліміт");
    expect(() => salaryRateMinor("0")).toThrow("додатною");
  });
});

describe("persisted payroll salary details", () => {
  it("maps owner fields with exact minor-unit precision without inventing salary mode", () => {
    const salary = payrollEmployeeSalary({ id: "employee", projectId: "project", details: {
      userId: "user", recipientIban: "UA320000000000000000000000001", bankName: "Банк отримувача", employeeNumber: "0042", taxId: "0012345678", hiredDate: "2026-10-13",
      compensation: { type: "HOURLY", rateMinor: "9007199254740993" },
      taxProfile: { contributionCategory: "STANDARD", primaryEmployment: false, fullMonthOrAllScheduledDays: true, minimumContributionEligible: false },
    } });
    expect(salary).toMatchObject({ recipientIban: "UA320000000000000000000000001", bankName: "Банк отримувача", employeeNumber: "0042", taxId: "0012345678", hiredDate: "2026-10-13", rate: "90071992547409.93", compensationType: "HOURLY", primaryEmployment: false, fullMonthOrAllScheduledDays: true, projectId: "project" });
    expect(salary).not.toHaveProperty("mode");
    expect(salary).not.toHaveProperty("productId");
    expect(salaryLabel(salary)).toBe("Банк отримувача");
  });
  it("keeps missing owner fields unknown and ignores invalid amounts", () => {
    expect(payrollEmployeeSalary({ id: "employee", _raw: { details: { recipientIban: "UA320000000000000000000000001", compensation: { rateMinor: "not-a-number" } } } })).toEqual({ recipientIban: "UA320000000000000000000000001" });
    expect(salaryLabel({ recipientIban: "UA320000000000000000000000001" })).toBe("Зарплатний рахунок");
    expect(salaryLabel({ mode: "NONE", bankName: "Застаріле поле" })).toBe("Без зарплатних виплат");
    expect(salaryLabel({})).toBe("Не вказано");
  });
});
