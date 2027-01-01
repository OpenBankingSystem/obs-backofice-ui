/**
 * UI visibility follows Backoffice's BusinessAuthorization and controller roles.
 * The server remains authoritative and checks the current session and grants on
 * every request. These helpers accept the roles and grant codes from /me.
 */
const businessCapabilities = new Map<string, { read: string; manage?: string }>(
  [
    [
      "companies",
      { read: "corporate.clients.read", manage: "corporate.clients.manage" },
    ],
    [
      "customer-users",
      { read: "customers.users.read", manage: "customers.users.manage" },
    ],
    [
      "memberships",
      {
        read: "corporate.memberships.read",
        manage: "corporate.memberships.manage",
      },
    ],
    [
      "company-roles",
      { read: "corporate.roles.read", manage: "corporate.roles.manage" },
    ],
    [
      "accounts",
      { read: "account.limits.read", manage: "account.limits.manage" },
    ],
    ["payments", { read: "payments.read" }],
    ["operation-report", { read: "payments.read" }],
    ["cards", { read: "cards.read", manage: "cards.manage" }],
    ["payroll", { read: "payroll.read", manage: "payroll.manage" }],
    ["onboarding", { read: "onboarding.read", manage: "onboarding.manage" }],
    ["tickets", { read: "tickets.read", manage: "tickets.manage" }],
    ["acquiring", { read: "acquiring.read", manage: "acquiring.manage" }],
    ["antifraud", { read: "fraud.read", manage: "fraud.manage" }],
    ["compliance", { read: "compliance.read", manage: "compliance.manage" }],
  ],
);

const privilegedReaders = ["ADMIN", "SUPER_ADMIN", "SECURITY", "REGULATOR"];
const administrators = ["ADMIN", "SUPER_ADMIN"];
const managerWrites = new Set([
  "corporate.clients.manage",
  "account.limits.manage",
  "tickets.manage",
]);

function hasRole(roles: string[], permittedRoles: string[]): boolean {
  return roles.some((role) => permittedRoles.includes(role));
}

export function canReadResource(
  resourceId: string,
  roles: string[],
  grants: string[],
): boolean {
  // These screens are available to a session that has already completed MFA.
  if (["dashboard", "settings", "integrations"].includes(resourceId))
    return true;
  if (resourceId === "audit-log")
    return hasRole(roles, ["SUPER_ADMIN", "SECURITY", "REGULATOR"]);
  if (resourceId === "change-requests")
    return ["memberships", "company-roles", "accounts", "onboarding"].some(
      (area) =>
        canReadResource(area, roles, grants) ||
        canManageResource(area, roles, grants),
    );
  // The server leaves out the queues of sections without a grant.
  if (resourceId === "review-report")
    return ["fraud.read", "compliance.read", "tickets.read", "acquiring.read"].some(
      (grant) =>
        hasRole(roles, privilegedReaders) ||
        (roles.includes("MANAGER") && grants.includes(grant)),
    );
  if (resourceId === "activity-report")
    return (
      hasRole(roles, ["SUPER_ADMIN", "SECURITY", "REGULATOR"]) ||
      (roles.includes("MANAGER") &&
        !roles.includes("ADMIN") &&
        grants.includes("reports.activity.read"))
    );
  if (resourceId === "employees" || resourceId === "permissions")
    return hasRole(roles, privilegedReaders);

  const capability = businessCapabilities.get(resourceId);
  if (!capability) return false;
  return (
    hasRole(roles, privilegedReaders) ||
    (roles.includes("MANAGER") && grants.includes(capability.read))
  );
}

/** Fraud and sanctions decisions are restricted to SECURITY, including when roles overlap. */
export function canManageFraud(roles: string[]): boolean {
  return roles.includes("SECURITY");
}

export function canManageResource(
  resourceId: string,
  roles: string[],
  grants: string[],
): boolean {
  if (resourceId === "antifraud" || resourceId === "compliance")
    return canManageFraud(roles);
  if (resourceId === "permissions") return roles.includes("SUPER_ADMIN");
  // Auth also protects privileged targets and the last super administrator.
  // Subject-specific employee and grant restrictions remain server decisions.
  if (resourceId === "employees") return hasRole(roles, administrators);

  // The server checks the right for each kind of change.
  if (resourceId === "change-requests")
    return ["memberships", "company-roles", "accounts", "onboarding"].some(
      (area) => canManageResource(area, roles, grants),
    );

  const capability = businessCapabilities.get(resourceId)?.manage;
  if (!capability) return false;
  return (
    hasRole(roles, administrators) ||
    (roles.includes("MANAGER") &&
      managerWrites.has(capability) &&
      grants.includes(capability))
  );
}
