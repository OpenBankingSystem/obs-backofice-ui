import { describe, expect, it } from "vitest";
import {
  canManageFraud,
  canManageResource,
  canReadResource,
} from "../src/lib/access";

describe("Backoffice access visibility", () => {
  it("requires an exact read grant for a manager and does not infer it from a write grant", () => {
    expect(canReadResource("companies", ["MANAGER"], [])).toBe(false);
    expect(
      canReadResource("companies", ["MANAGER"], ["corporate.clients.read"]),
    ).toBe(true);
    expect(
      canReadResource("companies", ["MANAGER"], ["corporate.clients.manage"]),
    ).toBe(false);
    expect(
      canReadResource("companies", ["MANAGER"], ["customers.users.read"]),
    ).toBe(false);
  });

  it("permits managers to write only company details and account limits with matching grants", () => {
    expect(
      canManageResource("companies", ["MANAGER"], ["corporate.clients.manage"]),
    ).toBe(true);
    expect(
      canManageResource("accounts", ["MANAGER"], ["account.limits.manage"]),
    ).toBe(true);
    expect(
      canManageResource("accounts", ["MANAGER"], ["account.limits.read"]),
    ).toBe(false);
    expect(
      canManageResource("companies", ["MANAGER"], ["account.limits.manage"]),
    ).toBe(false);

    for (const [resource, grant] of [
      ["customer-users", "customers.users.manage"],
      ["memberships", "corporate.memberships.manage"],
      ["company-roles", "corporate.roles.manage"],
      ["cards", "cards.manage"],
      ["payroll", "payroll.manage"],
      ["onboarding", "onboarding.manage"],
      ["antifraud", "fraud.manage"],
    ]) {
      expect(canManageResource(resource, ["MANAGER"], [grant])).toBe(false);
    }
  });

  it("lets privileged readers view business data without personalized grants", () => {
    const resources = [
      "companies",
      "customer-users",
      "memberships",
      "company-roles",
      "accounts",
      "payments",
      "cards",
      "payroll",
      "onboarding",
      "antifraud",
    ];
    for (const role of ["ADMIN", "SUPER_ADMIN", "SECURITY", "REGULATOR"]) {
      for (const resource of resources)
        expect(canReadResource(resource, [role], [])).toBe(true);
    }
  });

  it("does not extend read-only security or regulator roles with business write grants", () => {
    for (const role of ["SECURITY", "REGULATOR"]) {
      expect(
        canManageResource("companies", [role], ["corporate.clients.manage"]),
      ).toBe(false);
      expect(canManageResource("cards", [role], ["cards.manage"])).toBe(false);
    }
  });

  it("keeps payment execution unavailable even to super administrators", () => {
    expect(
      canManageResource("payments", ["SUPER_ADMIN"], ["payments.manage"]),
    ).toBe(false);
    expect(canManageResource("payments", ["ADMIN", "SECURITY"], [])).toBe(
      false,
    );
  });

  it("restricts fraud decisions to SECURITY rather than administrative roles or grants", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN", "REGULATOR", "MANAGER"]) {
      expect(canManageFraud([role])).toBe(false);
      expect(canManageResource("antifraud", [role], ["fraud.manage"])).toBe(
        false,
      );
    }
    expect(canManageFraud(["SECURITY"])).toBe(true);
    expect(canManageResource("antifraud", ["ADMIN", "SECURITY"], [])).toBe(
      true,
    );
  });

  it("keeps audit restricted even when an administrator has a similarly named grant", () => {
    expect(canReadResource("audit-log", ["ADMIN"], ["audit.read"])).toBe(false);
    expect(canReadResource("audit-log", ["MANAGER"], ["audit.read"])).toBe(
      false,
    );
    for (const role of ["SUPER_ADMIN", "SECURITY", "REGULATOR"]) {
      expect(canReadResource("audit-log", [role], [])).toBe(true);
    }
    expect(canManageResource("audit-log", ["SUPER_ADMIN"], [])).toBe(false);
  });

  it("opens the operation report with the permission to read payments", () => {
    expect(canReadResource("operation-report", ["ADMIN"], [])).toBe(true);
    expect(canReadResource("operation-report", ["MANAGER"], [])).toBe(false);
    expect(canReadResource("operation-report", ["MANAGER"], ["payments.read"])).toBe(true);
    expect(canManageResource("operation-report", ["SUPER_ADMIN"], [])).toBe(false);
  });

  it("opens change approval to readers and lets only managers of an area decide", () => {
    for (const role of ["ADMIN", "SECURITY", "REGULATOR"])
      expect(canReadResource("change-requests", [role], [])).toBe(true);
    expect(canManageResource("change-requests", ["ADMIN"], [])).toBe(true);
    expect(canManageResource("change-requests", ["SECURITY"], [])).toBe(false);
    expect(canReadResource("change-requests", ["MANAGER"], ["payments.read"])).toBe(false);
    expect(canManageResource("change-requests", ["MANAGER"], ["account.limits.manage"])).toBe(true);
    expect(canManageResource("change-requests", ["MANAGER"], ["corporate.memberships.manage"])).toBe(false);
  });

  it("opens the bank work report with any of its sections", () => {
    expect(canReadResource("review-report", ["ADMIN"], [])).toBe(true);
    expect(canReadResource("review-report", ["MANAGER"], ["payments.read"])).toBe(false);
    for (const grant of ["fraud.read", "compliance.read", "tickets.read", "acquiring.read"])
      expect(canReadResource("review-report", ["MANAGER"], [grant])).toBe(true);
    expect(canReadResource("review-report", [], ["tickets.read"])).toBe(false);
  });

  it("mirrors activity report access without unlocking the audit log", () => {
    const grant = ["reports.activity.read"];
    const canRead = (roles: string[], grants = grant) =>
      canReadResource("activity-report", roles, grants);
    expect(canRead(["MANAGER"])).toBe(true);
    expect(canRead(["MANAGER"], ["corporate.clients.read"])).toBe(false);
    expect(canRead(["ADMIN"])).toBe(false);
    expect(canRead(["ADMIN", "MANAGER"])).toBe(false);
    expect(canRead([])).toBe(false);
    expect(canReadResource("audit-log", ["MANAGER"], grant)).toBe(false);
    for (const role of ["SUPER_ADMIN", "SECURITY", "REGULATOR"]) {
      expect(canRead([role], [])).toBe(true);
      expect(canManageResource("activity-report", [role], grant)).toBe(false);
    }
  });

  it("separates employee management from super-admin-only permission catalog changes", () => {
    expect(canReadResource("employees", ["SECURITY"], [])).toBe(true);
    expect(canReadResource("permissions", ["REGULATOR"], [])).toBe(true);
    expect(canReadResource("employees", ["MANAGER"], ["employees.read"])).toBe(
      false,
    );
    expect(canManageResource("employees", ["ADMIN"], [])).toBe(true);
    expect(canManageResource("employees", ["SECURITY"], [])).toBe(false);
    expect(
      canManageResource("permissions", ["ADMIN"], ["permissions.manage"]),
    ).toBe(false);
    expect(canManageResource("permissions", ["SUPER_ADMIN"], [])).toBe(true);
  });

  it("does not accept grants without a recognized employee role", () => {
    expect(canReadResource("companies", [], ["corporate.clients.read"])).toBe(
      false,
    );
    expect(
      canManageResource("companies", [], ["corporate.clients.manage"]),
    ).toBe(false);
    expect(canManageResource("companies", ["admin"], [])).toBe(false);
  });

  it("denies unknown resources for every role, including object prototype names", () => {
    for (const resource of [
      "unknown",
      "",
      "__proto__",
      "constructor",
      "statements",
    ]) {
      expect(canReadResource(resource, ["SUPER_ADMIN"], ["*"])).toBe(false);
      expect(
        canManageResource(resource, ["SUPER_ADMIN", "SECURITY"], ["*"]),
      ).toBe(false);
    }
  });

  it("shows dashboard, settings and the integration catalog to an authenticated session", () => {
    for (const resource of ["dashboard", "settings", "integrations"]) {
      expect(canReadResource(resource, ["MANAGER"], [])).toBe(true);
      expect(canManageResource(resource, ["SUPER_ADMIN"], [])).toBe(false);
    }
  });
});
