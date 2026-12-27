import type { Row } from "../data/resources";

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => String(value ?? "");
export const rawMembership = (membership: Row) => object(membership._raw);
export const membershipCompanyId = (membership: Row) =>
  text(
    membership.clientId ||
      membership.legalEntityId ||
      rawMembership(membership).legalEntityId,
  );
export const membershipUserId = (membership: Row) =>
  text(membership.userId || rawMembership(membership).userId);

export function membershipRoles(membership: Row): string[] {
  const policy = object(rawMembership(membership).policy ?? membership.policy);
  const value = policy.roles ?? membership.roles ?? membership.role;
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : text(value)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
}

export const demoPermissionCatalogue = [
  { featureCode: "ACCOUNTS_VIEW", action: "READ" },
  { featureCode: "PAYMENTS_VIEW", action: "READ" },
  { featureCode: "PAYMENTS_CREATE", action: "CREATE" },
  { featureCode: "PAYMENTS_APPROVE", action: "APPROVE" },
  { featureCode: "CARDS_VIEW", action: "READ" },
  { featureCode: "PAYROLL_VIEW", action: "READ" },
  { featureCode: "MEMBERSHIPS_VIEW", action: "READ" },
  { featureCode: "MEMBERSHIPS_MANAGE", action: "MANAGE" },
];

export type CompanyPermissionRow = {
  featureCode: string;
  action: string;
  effect: string;
  resourceType: string;
  resourceId: string;
  source: string;
};

/** Lists configured rules with provenance. Server decisions also depend on status,
 * validity, resource scope and other policies, so this deliberately does not
 * flatten these rules into a purported final authorization decision. */
export function companyPermissionRows(
  membership: Row,
  catalog: Row[],
): CompanyPermissionRow[] {
  const companyId = membershipCompanyId(membership);
  const selectedRoles = membershipRoles(membership);
  const rules: CompanyPermissionRow[] = [];
  for (const role of catalog) {
    const raw = object(role._raw);
    if (
      text(role.clientId || role.legalEntityId || raw.legalEntityId) !==
      companyId
    )
      continue;
    const name = text(role.name || raw.name || role.id);
    if (!selectedRoles.includes(name)) continue;
    const permissions = role.permissions ?? raw.permissions;
    if (!Array.isArray(permissions)) continue;
    for (const entry of permissions) {
      const permission = object(entry);
      if (!permission.featureCode || !permission.action) continue;
      rules.push({
        featureCode: text(permission.featureCode),
        action: text(permission.action),
        effect: "ALLOW",
        resourceType: "",
        resourceId: "",
        source: `Роль ${name}`,
      });
    }
  }
  const policy = object(rawMembership(membership).policy ?? membership.policy);
  const overrides = policy.overrides ?? membership.overrides;
  if (Array.isArray(overrides)) {
    for (const entry of overrides) {
      const rule = object(entry);
      if (!rule.featureCode || !rule.action) continue;
      rules.push({
        featureCode: text(rule.featureCode),
        action: text(rule.action),
        effect: text(rule.effect).replace(/^PERMISSION_EFFECT_/, ""),
        resourceType: text(rule.resourceType),
        resourceId: text(rule.resourceId),
        source: "Особисте правило",
      });
    }
  }
  return rules;
}

export type SalaryMode = "NONE" | "PROJECT" | "EXTERNAL_BANK";
export type SalaryArrangement = {
  mode: SalaryMode;
  productId?: string;
  projectId?: string;
  recipientIban?: string;
  bankName?: string;
  taxId?: string;
  employeeNumber?: string;
  hiredDate?: string;
  rate?: string;
  compensationType?: "FIXED" | "HOURLY";
  contributionCategory?: "STANDARD" | "DISABILITY";
  primaryEmployment?: boolean;
  fullMonthOrAllScheduledDays?: boolean;
  minimumContributionEligible?: boolean;
  supportingDocumentReference?: string;
};

export function salaryLabel(arrangement: unknown): string {
  const salary = object(arrangement);
  if (salary.mode === "PROJECT") return "Зарплатний проєкт";
  if (salary.mode === "EXTERNAL_BANK")
    return text(salary.bankName) || "Інший банк";
  if (salary.mode === "NONE") return "Без зарплатних виплат";
  if (salary.bankName) return text(salary.bankName);
  if (salary.recipientIban) return "Зарплатний рахунок";
  return "Не вказано";
}

/** Payroll does not persist the UI's product selection or salary mode. Only
 * project fields actually returned by the owner are reconstructed here. */
export function payrollEmployeeSalary(employee: Row): Partial<SalaryArrangement> {
  const details = object(employee.details ?? object(employee._raw).details ?? employee);
  const compensation = object(details.compensation);
  const taxProfile = object(details.taxProfile);
  const result: Partial<SalaryArrangement> = {};
  for (const key of ["recipientIban", "bankName", "taxId", "employeeNumber", "hiredDate"] as const) {
    if (typeof details[key] === "string") result[key] = details[key];
  }
  const amount = text(compensation.rateMinor);
  if (/^\d+$/.test(amount)) {
    const minor = BigInt(amount);
    result.rate = `${minor / 100n}.${(minor % 100n).toString().padStart(2, "0")}`;
  }
  if (compensation.type === "FIXED" || compensation.type === "HOURLY")
    result.compensationType = compensation.type;
  if (taxProfile.contributionCategory === "STANDARD" || taxProfile.contributionCategory === "DISABILITY")
    result.contributionCategory = taxProfile.contributionCategory;
  for (const key of ["primaryEmployment", "fullMonthOrAllScheduledDays", "minimumContributionEligible"] as const) {
    if (typeof taxProfile[key] === "boolean") result[key] = taxProfile[key];
  }
  if (typeof taxProfile.supportingDocumentReference === "string")
    result.supportingDocumentReference = taxProfile.supportingDocumentReference;
  if (typeof employee.projectId === "string") result.projectId = employee.projectId;
  return result;
}

/** Parse the amount without floating point loss; Payroll uses int64 minor units. */
export function salaryRateMinor(value: string): string {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error("Вкажіть суму зарплати, наприклад 35000,50.");
  const amount =
    BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0"));
  if (amount <= 0n || amount > 9223372036854775807n)
    throw new Error(
      "Сума зарплати має бути додатною та не перевищувати ліміт системи.",
    );
  return amount.toString();
}

/** Exact Payroll Employee contract. Salary product metadata belongs to a separate
 * catalog and must never be smuggled into the membership or Payroll DTO. */
export function payrollEmployeePayload(
  salary: SalaryArrangement,
  user: Row,
  position: string,
  externalReference: string,
): Record<string, unknown> {
  const fullName =
    text(user.name) ||
    [user.firstName, user.lastName, user.middleName].filter(Boolean).join(" ");
  const iban = text(salary.recipientIban).replace(/\s/g, "").toUpperCase();
  if (!/^UA\d{27}$/.test(iban))
    throw new Error("IBAN має містити UA та 27 цифр.");
  if (!/^\d{10}$/.test(text(salary.taxId)))
    throw new Error("РНОКПП працівника має містити 10 цифр.");
  if (
    !salary.bankName?.trim() ||
    !salary.employeeNumber?.trim() ||
    !fullName.trim()
  )
    throw new Error("Заповніть банк, табельний номер та ім’я працівника.");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text(salary.hiredDate)) ||
    Number.isNaN(new Date(`${salary.hiredDate}T00:00:00Z`).getTime()) ||
    new Date(`${salary.hiredDate}T00:00:00Z`).toISOString().slice(0, 10) !==
      salary.hiredDate
  )
    throw new Error("Вкажіть коректну дату працевлаштування.");
  if (!externalReference.trim())
    throw new Error("Не вдалося визначити ідентифікатор зарплатного запису.");
  if (
    salary.contributionCategory === "DISABILITY" &&
    !salary.supportingDocumentReference?.trim()
  )
    throw new Error("Вкажіть документ, що підтверджує категорію ЄСВ.");
  return {
    externalReference,
    userId: user.id,
    employeeNumber: salary.employeeNumber.trim(),
    fullName,
    taxId: salary.taxId,
    hiredDate: salary.hiredDate,
    ...(position.trim() ? { position: position.trim() } : {}),
    recipientIban: iban,
    bankName: salary.bankName.trim(),
    compensation: {
      type: salary.compensationType || "FIXED",
      rateMinor: salaryRateMinor(salary.rate || ""),
    },
    taxProfile: {
      contributionCategory: salary.contributionCategory || "STANDARD",
      primaryEmployment: Boolean(salary.primaryEmployment),
      fullMonthOrAllScheduledDays: Boolean(salary.fullMonthOrAllScheduledDays),
      minimumContributionEligible: Boolean(salary.minimumContributionEligible),
      ...(salary.supportingDocumentReference?.trim()
        ? {
            supportingDocumentReference:
              salary.supportingDocumentReference.trim(),
          }
        : {}),
    },
    active: true,
  };
}
