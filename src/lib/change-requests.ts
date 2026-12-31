import { apiRequest } from "./api";

export type ChangeState =
  | "PENDING"
  | "EXECUTING"
  | "EXECUTED"
  | "FAILED"
  | "REJECTED"
  | "EXPIRED";
export interface ChangeRequest {
  changeRequestId: string;
  kind: string;
  companyId?: string;
  target?: string;
  state: ChangeState;
  requestedBy: string;
  requestedByName?: string;
  requestedAt: string;
  expiresAt: string;
  decidedBy?: string;
  decidedByName?: string;
  decidedAt?: string;
  outcomeCode?: string;
  payload?: unknown;
}
export interface ChangeRequestPage {
  content: ChangeRequest[];
  hasNext: boolean;
}

export const changeLabels: Record<string, string> = {
  MEMBERSHIP_GRANT: "Новий доступ до компанії",
  MEMBERSHIP_REPLACE: "Зміна прав користувача",
  ROLE_CREATE: "Нова корпоративна роль",
  ROLE_REPLACE: "Зміна дозволів ролі",
  ACCOUNT_POLICY_REPLACE: "Зміна платіжних лімітів",
  SIGNATURE_MATRIX_RESET: "Скидання правил підписання",
  ONBOARDING_BEGIN: "Підключення користувача",
  COMPANY_MIGRATION_BEGIN: "Міграція компанії",
};
export const changeStates: Record<ChangeState, string> = {
  PENDING: "Чекає рішення",
  EXECUTING: "Результат не підтверджено",
  EXECUTED: "Виконано",
  FAILED: "Не виконано",
  REJECTED: "Відхилено",
  EXPIRED: "Строк минув",
};
const fieldLabels: Record<string, string> = {
  userId: "Користувач",
  roles: "Ролі",
  status: "Стан доступу",
  positionDisplayName: "Посада",
  validFrom: "Діє з",
  validUntil: "Діє до",
  overrides: "Окремі дозволи",
  permissions: "Дозволи",
  name: "Код ролі",
  loginIdentifier: "Логін",
  firstName: "Ім’я",
  lastName: "Прізвище",
  middleName: "По батькові",
  email: "Email",
  phoneNum: "Телефон для активації",
  sourceSystem: "Система джерела",
  sourceSubjectId: "ID у джерелі",
  rulesVersion: "Версія правил",
  legacyRoles: "Попередні ролі",
  legacyPermissions: "Попередні дозволи",
  limits: "Ліміти",
  maxAmountMinor: "Максимум, у копійках",
  currencyCode: "Валюта",
  accountId: "Рахунок",
  enabled: "Увімкнено",
  featureCode: "Функція",
  action: "Дія",
  effect: "Рішення",
  resourceType: "Тип ресурсу",
  resourceId: "Ресурс",
  employees: "Працівники",
  legalName: "Повна назва",
  expectedRevision: "Версія, яку змінюють",
  reason: "Підстава",
};

/** Everything in the submitted change, so the second employee never approves a hidden value. */
export function changeFacts(
  value: unknown,
  path: string[] = [],
): { label: string; value: string }[] {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value)) {
    const label = path.join(" · ");
    if (!value.length) return [{ label, value: "порожньо" }];
    if (value.every((item) => typeof item !== "object" || item === null))
      return [{ label, value: value.join(", ") }];
    return value.flatMap((item, index) =>
      changeFacts(item, [
        ...path.slice(0, -1),
        `${path.at(-1) ?? ""} ${index + 1}`.trim(),
      ]),
    );
  }
  if (typeof value === "object")
    return Object.entries(value).flatMap(([key, item]) =>
      changeFacts(
        item,
        ["policy", "definition", "personal"].includes(key)
          ? path
          : [...path, fieldLabels[key] ?? key],
      ),
    );
  return [
    {
      label: path.join(" · "),
      value:
        typeof value === "boolean" ? (value ? "Так" : "Ні") : String(value),
    },
  ];
}

const base = "/api/backoffice/v1/change-requests";
export const changeRequestsApi = {
  list: (open: boolean, page: number) =>
    apiRequest<ChangeRequestPage>(base, { query: { open, page, size: 50 } }),
  get: (id: string) =>
    apiRequest<ChangeRequest>(`${base}/${encodeURIComponent(id)}`),
  decide: (id: string, decision: "approve" | "reject") =>
    apiRequest<ChangeRequest>(`${base}/${encodeURIComponent(id)}/${decision}`, {
      method: "POST",
    }),
};

export function demoChangeRequests(): ChangeRequest[] {
  const now = Date.now();
  const time = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  return [
    {
      changeRequestId: "demo-change-1",
      kind: "MEMBERSHIP_GRANT",
      companyId: "demo-company-1",
      state: "PENDING",
      requestedBy: "demo-colleague",
      requestedByName: "Ірина Бондар",
      requestedAt: time(-2),
      expiresAt: time(166),
      payload: {
        userId: "demo-user-3",
        policy: {
          roles: ["OWNER"],
          overrides: [],
          positionDisplayName: "Фінансовий директор",
        },
      },
    },
    {
      changeRequestId: "demo-change-2",
      kind: "ACCOUNT_POLICY_REPLACE",
      companyId: "demo-company-2",
      state: "PENDING",
      requestedBy: "demo-colleague",
      requestedByName: "Ірина Бондар",
      requestedAt: time(-5),
      expiresAt: time(163),
      payload: {
        expectedRevision: "3",
        definition: {
          limits: [
            {
              userId: "demo-user-2",
              currencyCode: "UAH",
              maxAmountMinor: "50000000",
              enabled: true,
            },
          ],
        },
      },
    },
  ];
}
