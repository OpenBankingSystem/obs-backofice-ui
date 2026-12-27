import type { Resource, Row } from "../data/resources";
import { ApiError, apiRequest, authApi } from "./api";
import type { AuthMethod, CreateEmployee, Role } from "./api";

type JsonObject = Record<string, unknown>;
export type ResourcePage = {
  rows: Row[];
  nextPageToken?: string;
  hasNext?: boolean;
};
const base = "/api/backoffice/v1";
const encode = encodeURIComponent;
const object = (value: unknown): JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
const own = (value: JsonObject, key: string) =>
  Object.prototype.hasOwnProperty.call(value, key);
const text = (value: unknown) =>
  typeof value === "string"
    ? value
    : value === null || value === undefined
      ? ""
      : String(value);
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
const rawOf = (row: Row) => object(row._raw);

function problem(code: string, message: string, field?: string): ApiError {
  const error = new ApiError(422, code, field ? { [field]: message } : {});
  error.message = message;
  return error;
}
function required(value: unknown, field: string, label = field): string {
  const result = text(value);
  if (!result.trim())
    throw problem("INVALID_REQUEST", `Заповніть поле «${label}».`, field);
  return result;
}
function revision(row: Row): string {
  const value = text(row.revision ?? rawOf(row).revision);
  if (!/^\d+$/.test(value))
    throw problem(
      "INVALID_REQUEST",
      "Оновіть запис, щоб отримати його актуальну версію.",
    );
  return value;
}
function scope(resource: Resource, clientId?: string, row?: Row): string {
  const id =
    clientId ||
    text(row?.clientId) ||
    text(row ? rawOf(row).legalEntityId : "");
  if (!id)
    throw problem(
      "COMPANY_REQUIRED",
      "Оберіть компанію, щоб переглянути або змінити цей розділ.",
    );
  return `${base}/companies/${encode(id)}${resource.id === "company-roles" ? "/roles" : resource.id === "payroll" ? "/payroll/projects" : `/${resource.id}`}`;
}

const companyKinds: Record<string, string> = {
  LIMITED_LIABILITY_COMPANY: "CLIENT_KIND_LIMITED_LIABILITY",
  LIMITED_LIABILITY: "CLIENT_KIND_LIMITED_LIABILITY",
  SOLE_PROPRIETOR: "CLIENT_KIND_SOLE_PROPRIETOR",
  JOINT_STOCK_COMPANY: "CLIENT_KIND_JOINT_STOCK",
  JOINT_STOCK: "CLIENT_KIND_JOINT_STOCK",
  OTHER_LEGAL_ENTITY: "CLIENT_KIND_OTHER_LEGAL_ENTITY",
};
const uiCompanyKinds: Record<string, string> = {
  CLIENT_KIND_LIMITED_LIABILITY: "LIMITED_LIABILITY_COMPANY",
  CLIENT_KIND_SOLE_PROPRIETOR: "SOLE_PROPRIETOR",
  CLIENT_KIND_JOINT_STOCK: "JOINT_STOCK_COMPANY",
  CLIENT_KIND_OTHER_LEGAL_ENTITY: "OTHER_LEGAL_ENTITY",
};
const status = (value: unknown) =>
  text(value).replace(
    /^(CLIENT_STATE_|MEMBERSHIP_STATUS_|BLOCK_STATUS_|BLOCK_EFFECT_|ONBOARDING_STATE_)/,
    "",
  );

function normalize(value: unknown, resourceId: string): Row {
  const raw = object(value);
  const card = resourceId === "cards" && raw.card ? object(raw.card) : raw;
  const idFields: Record<string, string> = {
    companies: "clientId",
    "customer-users": "userId",
    memberships: "profileId",
    "company-roles": "name",
    antifraud: "blockId",
    "audit-log": "eventId",
    onboarding: "onboardingId",
    permissions: "code",
    integrations: "service",
  };
  const id = text(card.id ?? raw[idFields[resourceId]] ?? raw.employeeId);
  if (!id)
    throw problem(
      "INVALID_RESPONSE",
      "Сервер повернув запис без ідентифікатора.",
    );
  const row: Row = { ...card, id, _raw: raw };
  switch (resourceId) {
    case "companies": {
      const details = object(raw.details);
      const identifier = object(details.identifier);
      const bank = object(details.bankReference);
      const address = object(details.legalAddress);
      return {
        ...row,
        ...details,
        id,
        clientId: raw.clientId,
        kind: uiCompanyKinds[text(details.kind)] ?? details.kind,
        identifier: identifier.value,
        identifierScheme: identifier.scheme,
        countryCode: identifier.countryCode ?? address.countryCode,
        providerCode: bank.providerCode,
        bankClientId: bank.bankClientId,
        city: address.city,
        fullAddress: address.fullAddress,
        state: status(raw.state),
        _raw: raw,
      };
    }
    case "customer-users": {
      const personal = own(raw, "personal") ? object(raw.personal) : raw;
      return {
        ...row,
        ...personal,
        id,
        name: [personal.firstName, personal.lastName, personal.middleName]
          .filter(Boolean)
          .join(" "),
        state: raw.status ? status(raw.status) : raw.state,
        _raw: raw,
      };
    }
    case "memberships": {
      const policy = object(raw.policy);
      const roles = strings(policy.roles);
      return {
        ...row,
        clientId: raw.legalEntityId,
        name: raw.userId,
        roles,
        role: roles[0] ?? "",
        positionDisplayName: policy.positionDisplayName,
        validFrom: policy.validFrom,
        validUntil: policy.validUntil,
        status: status(raw.status),
        _raw: raw,
      };
    }
    case "company-roles":
      return {
        ...row,
        clientId: raw.legalEntityId,
        permissionCount: Array.isArray(raw.permissions)
          ? raw.permissions.length
          : 0,
      };
    case "accounts": {
      const data = object(raw.data);
      return {
        ...row,
        ...data,
        id,
        name: data.accountName,
        iban: data.accountNumber,
        currency: data.currencyCode,
        balanceMinor: data.balance,
        state: data.status,
        _raw: raw,
      };
    }
    case "payments": {
      const data = object(raw.data);
      return {
        ...row,
        ...data,
        id,
        number: data.documentNumber,
        recipient: object(data.beneficiary).name,
        company: raw.clientId,
        amountMinor: data.amountMinor,
        state: status(raw.state),
        _raw: raw,
      };
    }
    case "cards": {
      const expiry = text(card.expiry);
      return {
        ...row,
        clientId: raw.clientId,
        expiry: /^\d{4}-\d{2}$/.test(expiry)
          ? `${expiry.slice(5)}/${expiry.slice(2, 4)}`
          : card.expiry,
        command: raw.command,
        _raw: raw,
      };
    }
    case "payroll":
      return { ...row, ...object(raw.details), id, _raw: raw };
    case "onboarding":
      return {
        ...row,
        clientId: raw.legalEntityId,
        company: raw.legalEntityId,
        step: raw.lastCompletedStep,
        state: status(raw.state),
      };
    case "antifraud":
      return {
        ...row,
        subject: raw.userId ?? raw.network ?? object(raw.counterparty).hint,
        effect: text(raw.effect),
        status: status(raw.status),
      };
    case "employees": {
      const roles = strings(raw.roles);
      return { ...row, roles, role: roles[0] ?? "", _raw: raw };
    }
    case "audit-log":
      return {
        ...row,
        employee: raw.actor,
        resource: raw.subjectEmployeeId ?? raw.detail,
        outcome: raw.result,
        createdAt: raw.occurredAt,
      };
    case "integrations":
      return {
        ...row,
        name: raw.service,
        description: raw.name,
        status: raw.status,
        configured: raw.configured,
      };
    default:
      return row;
  }
}

/** Normalize known server envelopes without coercing monetary amounts or versions. */
export function extractRows(data: unknown, resourceId: string): Row[] {
  if (Array.isArray(data))
    return data.map((value) => normalize(value, resourceId));
  const envelope = object(data);
  const listKey: Record<string, string> = {
    companies: "clients",
    "customer-users": "users",
    memberships: "memberships",
    "company-roles": "roles",
    accounts: "accounts",
    payments: "payments",
    cards: "cards",
    antifraud: "blocks",
    employees: "content",
    "audit-log": "content",
  };
  const values = envelope[listKey[resourceId]] ?? envelope.content;
  if (Array.isArray(values))
    return values.map((value) => normalize(value, resourceId));
  if (!Object.keys(envelope).length) return [];
  return [normalize(envelope, resourceId)];
}

export async function loadResource(
  resource: Resource,
  clientId?: string,
  pageToken = "",
  page = 0,
): Promise<ResourcePage> {
  if (resource.id === "onboarding")
    throw problem(
      "LIST_NOT_SUPPORTED",
      "Сервіс onboarding не має загального списку. Знайдіть процес за його ID або почніть підключення компанії.",
    );
  if (!resource.endpoint)
    throw problem(
      "LIST_NOT_SUPPORTED",
      "Для цього розділу ще немає API перегляду.",
    );
  const url =
    resource.scope === "company"
      ? scope(resource, clientId)
      : `${base}${resource.endpoint}`;
  const indexed = ["employees", "audit-log", "payments", "payroll"].includes(
    resource.id,
  );
  const data = await apiRequest<unknown>(url, {
    query: indexed ? { page, size: 50 } : { pageSize: 50, pageToken },
  });
  const envelope = object(data);
  const rows = extractRows(data, resource.id).map((row) =>
    resource.scope === "company" && clientId
      ? { ...row, clientId: row.clientId || clientId }
      : row,
  );
  const nextPageToken = text(envelope.nextPageToken) || undefined;
  return {
    rows,
    nextPageToken,
    hasNext:
      typeof envelope.hasNext === "boolean"
        ? envelope.hasNext
        : typeof envelope.last === "boolean"
          ? !envelope.last
          : resource.id === "payroll"
            ? rows.length === 50
            : !!nextPageToken,
  };
}

async function readAuthEmployee(id: string): Promise<unknown> {
  // Auth has a list endpoint, but no GET /employees/{id}; use its authorized pages.
  let page = 0;
  while (true) {
    const response = await authApi.employees({ page, size: 200 });
    const employee = response.content.find((item) => item.id === id);
    if (employee) return employee;
    if (
      response.last ||
      page + 1 >= response.totalPages ||
      response.content.length === 0
    )
      throw new ApiError(404, "NOT_FOUND");
    page += 1;
  }
}

export async function readResource(
  resource: Resource,
  row: Row,
  clientId?: string,
): Promise<Row> {
  let data: unknown;
  switch (resource.id) {
    case "employees":
      try {
        data = await readAuthEmployee(row.id);
      } catch (error) {
        // SECURITY/REGULATOR may read BFF profiles but cannot read Auth administration.
        if (!(error instanceof ApiError) || error.status !== 403) throw error;
        data = await apiRequest(`${base}/employees/${encode(row.id)}`);
      }
      break;
    case "companies":
      data = await apiRequest(`${base}/companies/${encode(row.id)}`);
      break;
    case "customer-users":
      data = await apiRequest(`${base}/customer-users/${encode(row.id)}`);
      break;
    case "payments":
      data = await apiRequest(`${base}/payments/${encode(row.id)}`, {
        query: { clientId: clientId || text(row.clientId) || undefined },
      });
      break;
    case "onboarding":
      data = await apiRequest(`${base}/onboarding/${encode(row.id)}`);
      break;
    case "memberships":
    case "company-roles":
    case "cards":
    case "payroll":
      data = await apiRequest(
        `${scope(resource, clientId, row)}/${encode(row.id)}`,
      );
      break;
    case "accounts":
    case "permissions":
    case "antifraud":
    case "audit-log":
    case "integrations":
      // These contracts expose a complete list view without a single-record route.
      return row;
    default:
      throw problem(
        "READ_NOT_SUPPORTED",
        "Для цього розділу ще немає API читання запису.",
      );
  }
  const normalized = normalize(data, resource.id);
  return resource.scope === "company" && clientId
    ? { ...normalized, clientId: normalized.clientId || clientId }
    : normalized;
}

function copyFields(
  target: JsonObject,
  values: JsonObject,
  keys: string[],
  removeEmpty = false,
): void {
  for (const key of keys)
    if (own(values, key)) {
      if (
        removeEmpty &&
        (values[key] === "" ||
          values[key] === null ||
          values[key] === undefined)
      )
        delete target[key];
      else if (values[key] !== undefined) target[key] = values[key];
    }
}

function companyDetails(
  values: JsonObject,
  originalDetails?: JsonObject,
): JsonObject {
  const details = { ...originalDetails };
  copyFields(
    details,
    values,
    [
      "legalName",
      "shortName",
      "email",
      "phone",
      "resident",
      "bankTypeCode",
      "registration",
      "taxation",
      "postalAddress",
      "primaryActivity",
      "additionalActivities",
    ],
    true,
  );
  const address = {
    ...object(details.legalAddress),
    ...object(values.legalAddress),
  };
  copyFields(
    address,
    values,
    ["city", "fullAddress", "region", "postalCode", "street", "building"],
    true,
  );
  if (own(values, "countryCode")) address.countryCode = values.countryCode;
  if (Object.keys(address).length) {
    if (!address.countryCode) address.countryCode = "UA";
    details.legalAddress = address;
  }
  if (!originalDetails) {
    const selectedKind = required(values.kind, "kind", "Тип клієнта");
    const kind =
      companyKinds[selectedKind] ??
      (own(uiCompanyKinds, selectedKind) ? selectedKind : "");
    if (!kind)
      throw problem(
        "INVALID_REQUEST",
        "Оберіть підтриманий тип корпоративного клієнта.",
        "kind",
      );
    details.kind = kind;
    details.identifier = {
      countryCode: values.countryCode || "UA",
      scheme:
        values.identifierScheme ||
        (kind === "CLIENT_KIND_SOLE_PROPRIETOR"
          ? "IDENTIFIER_SCHEME_TAX_NUMBER"
          : "IDENTIFIER_SCHEME_EDRPOU"),
      value: required(values.identifier, "identifier", "ЄДРПОУ / РНОКПП"),
    };
    details.bankReference = {
      providerCode: required(values.providerCode, "providerCode", "Код банку"),
      bankClientId: required(
        values.bankClientId,
        "bankClientId",
        "ID клієнта в банку",
      ),
    };
  } else {
    // Full replacement must retain unedited optional data and omit immutable values.
    delete details.kind;
    delete details.identifier;
    delete details.bankReference;
  }
  required(details.legalName, "legalName", "Повна назва");
  return details;
}

const personalKeys = [
  "firstName",
  "lastName",
  "middleName",
  "email",
  "phoneNum",
  "gender",
  "birthDate",
  "birthPlaceCity",
  "birthPlaceCountry",
  "countryCode",
  "region",
  "city",
  "address",
  "postalCode",
  "tin",
  "foreignTaxId",
  "passportType",
  "passportSeries",
  "passportNum",
  "passportIssuedBy",
  "passportIssuedDate",
  "idCardNumber",
  "idCardIssuedBy",
  "citizenshipCountry",
  "profilePhotoFileId",
  "isUsPerson",
];
const roleNames = new Set<Role>([
  "ADMIN",
  "MANAGER",
  "SUPER_ADMIN",
  "REGULATOR",
  "SECURITY",
]);
function employeeRoles(values: JsonObject, original: Row | null): Role[] {
  const previous = original
    ? strings(rawOf(original).roles ?? original.roles)
    : [];
  const roles =
    own(values, "role") && (!original || values.role !== original.role)
      ? strings(values.role)
      : Array.isArray(values.roles)
        ? strings(values.roles)
        : original && previous.length
          ? previous
          : strings(values.role ?? values.roles);
  if (!roles.length || roles.some((role) => !roleNames.has(role as Role)))
    throw problem(
      "INVALID_REQUEST",
      "Оберіть підтримані ролі працівника.",
      "role",
    );
  return roles as Role[];
}
function instant(value: unknown): unknown {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T23:59:59.999Z`
    : value;
}
function payee(
  values: JsonObject,
  name: string,
  previous: unknown,
): JsonObject {
  let supplied = values[name];
  if (typeof supplied === "string" && supplied.trim()) {
    try {
      supplied = JSON.parse(supplied);
    } catch {
      throw problem(
        "INVALID_REQUEST",
        "Перевірте реквізити отримувача податків.",
        name,
      );
    }
  }
  const recipient = { ...object(previous), ...object(supplied) };
  for (const field of ["name", "taxId", "iban", "bankName", "budgetCode"]) {
    const key = `${name}${field[0].toUpperCase()}${field.slice(1)}`;
    if (own(values, key)) recipient[field] = values[key];
  }
  for (const field of ["name", "taxId", "iban", "bankName"])
    required(
      recipient[field],
      `${name}.${field}`,
      "Реквізити отримувача податків",
    );
  if (recipient.budgetCode === "") delete recipient.budgetCode;
  return recipient;
}

export async function saveResource(
  resource: Resource,
  values: Record<string, unknown>,
  original: Row | null,
  clientId: string,
  key: string,
): Promise<Row> {
  let data: unknown;
  switch (resource.id) {
    case "companies": {
      const previous = original && object(rawOf(original).details);
      const current =
        original && (!previous || !Object.keys(previous).length)
          ? await readResource(resource, original)
          : original;
      const details = companyDetails(
        values,
        current ? object(rawOf(current).details) : undefined,
      );
      data = await apiRequest(
        current
          ? `${base}/companies/${encode(current.id)}/details`
          : `${base}/companies`,
        {
          method: current ? "PUT" : "POST",
          body: current
            ? { expectedRevision: revision(current), details }
            : details,
          idempotencyKey: key,
        },
      );
      break;
    }
    case "customer-users": {
      const personal: JsonObject = {};
      copyFields(personal, values, personalKeys);
      if (original) {
        const previous = object(rawOf(original).personal);
        const changedKeys = Object.keys(personal).filter(
          (field) =>
            personal[field] !==
            (own(previous, field) ? previous[field] : original[field]),
        );
        if (!changedKeys.length) return original;
        const version = required(
          original.version ?? rawOf(original).version,
          "version",
          "Версія профілю",
        );
        data = await apiRequest(
          `${base}/customer-users/${encode(original.id)}`,
          {
            method: "PATCH",
            body: {
              expectedVersion: version,
              personal: Object.fromEntries(
                changedKeys.map((field) => [field, personal[field]]),
              ),
              updateMask: changedKeys.join(","),
            },
            idempotencyKey: key,
          },
        );
      } else {
        let userId = text(values.userId);
        if (!userId) {
          const identity = await apiRequest<{ userId: string }>(
            `${base}/customer-users/identities`,
            {
              method: "POST",
              body: {
                sourceSystem: required(
                  values.sourceSystem,
                  "sourceSystem",
                  "Система джерела",
                ),
                sourceSubjectId: required(
                  values.sourceSubjectId,
                  "sourceSubjectId",
                  "ID у системі джерела",
                ),
              },
              idempotencyKey: `${key}:identity`,
            },
          );
          userId = required(identity.userId, "userId", "ID створеної identity");
        }
        data = await apiRequest(`${base}/customer-users`, {
          method: "POST",
          body: {
            userId,
            personal,
            ...(values.settings ? { settings: values.settings } : {}),
          },
          idempotencyKey: `${key}:profile`,
        });
      }
      break;
    }
    case "employees": {
      const roles = employeeRoles(values, original);
      if (original)
        data = await authApi.updateEmployeeRoles(original.id, roles);
      else {
        const authMethod = required(
          values.authMethod,
          "authMethod",
          "Спосіб входу",
        ) as AuthMethod;
        if (!["LOCAL", "AD", "ENTRA"].includes(authMethod))
          throw problem(
            "INVALID_REQUEST",
            "Оберіть підтриманий спосіб входу.",
            "authMethod",
          );
        const employee: CreateEmployee = {
          email: required(values.email, "email", "Email"),
          displayName: required(
            values.displayName,
            "displayName",
            "Ім’я та прізвище",
          ),
          authMethod,
          roles,
        };
        if (authMethod === "LOCAL") {
          employee.password = required(
            values.password,
            "password",
            "Початковий пароль",
          );
          if (employee.password.length < 14 || employee.password.length > 128)
            throw problem(
              "INVALID_REQUEST",
              "Пароль має містити від 14 до 128 символів.",
              "password",
            );
        } else
          employee.externalId = required(
            values.externalId,
            "externalId",
            "ID зовнішнього каталогу",
          );
        data = await authApi.createEmployee(employee);
      }
      break;
    }
    case "permissions":
      data = await apiRequest(
        `${base}/permissions${original ? `/${encode(original.id)}` : ""}`,
        {
          method: original ? "PATCH" : "POST",
          body: {
            ...(!original
              ? { code: required(values.code, "code", "Код дозволу") }
              : {}),
            audience: required(values.audience, "audience", "Цільове API"),
            description: required(values.description, "description", "Опис"),
          },
        },
      );
      break;
    case "memberships": {
      const policy = {
        ...object(original ? rawOf(original).policy : undefined),
      };
      const existingRoles = strings(policy.roles);
      policy.roles =
        own(values, "role") && (!original || values.role !== original.role)
          ? strings(values.role)
          : Array.isArray(values.roles)
            ? strings(values.roles)
            : existingRoles.length
              ? existingRoles
              : strings(values.role);
      if (!(policy.roles as string[]).length)
        throw problem("INVALID_REQUEST", "Оберіть корпоративну роль.", "role");
      if (!Array.isArray(policy.overrides)) policy.overrides = [];
      copyFields(policy, values, [
        "positionDisplayName",
        "validFrom",
        "overrides",
      ]);
      if (own(values, "validUntil")) {
        if (values.validUntil === "") delete policy.validUntil;
        else policy.validUntil = instant(values.validUntil);
      }
      const body = original
        ? {
            expectedRevision: revision(original),
            status: own(values, "status")
              ? `MEMBERSHIP_STATUS_${status(values.status)}`
              : rawOf(original).status ||
                `MEMBERSHIP_STATUS_${status(original.status)}`,
            policy,
          }
        : {
            userId: required(values.userId, "userId", "ID користувача"),
            policy,
          };
      data = await apiRequest(
        `${scope(resource, clientId, original ?? undefined)}${original ? `/${encode(original.id)}` : ""}`,
        { method: original ? "PUT" : "POST", body, idempotencyKey: key },
      );
      break;
    }
    case "company-roles": {
      const permissions =
        values.permissions ?? (original ? rawOf(original).permissions : []);
      if (!Array.isArray(permissions))
        throw problem(
          "INVALID_REQUEST",
          "Оберіть дозволи корпоративної ролі.",
          "permissions",
        );
      const body = original
        ? { expectedRevision: revision(original), permissions }
        : { name: required(values.name, "name", "Код ролі"), permissions };
      data = await apiRequest(
        `${scope(resource, clientId, original ?? undefined)}${original ? `/${encode(original.id)}` : ""}`,
        { method: original ? "PUT" : "POST", body, idempotencyKey: key },
      );
      break;
    }
    case "cards": {
      if (original)
        throw problem(
          "UPDATE_NOT_SUPPORTED",
          "Для зміни картки скористайтеся банківською командою.",
        );
      const issue: JsonObject = {};
      for (const field of [
        "holderId",
        "accountId",
        "providerCode",
        "productCode",
        "form",
        "holderName",
      ])
        issue[field] = required(values[field], field);
      data = await apiRequest(`${scope(resource, clientId)}/issue`, {
        method: "POST",
        body: issue,
        idempotencyKey: key,
      });
      break;
    }
    case "payroll": {
      const details = {
        ...object(original ? rawOf(original).details : undefined),
      };
      copyFields(
        details,
        values,
        [
          "legalName",
          "legalTaxId",
          "providerCode",
          "bankProjectReference",
          "contractNumber",
          "contractDate",
          "sourceAccountId",
          "commissionAccountId",
          "transitIban",
        ],
        true,
      );
      for (const name of [
        "incomeTaxRecipient",
        "militaryLevyRecipient",
        "contributionRecipient",
      ])
        details[name] = payee(values, name, details[name]);
      const body = original
        ? { expectedRevision: revision(original), details }
        : details;
      data = await apiRequest(
        `${scope(resource, clientId, original ?? undefined)}${original ? `/${encode(original.id)}` : ""}`,
        { method: original ? "PUT" : "POST", body, idempotencyKey: key },
      );
      break;
    }
    case "antifraud": {
      if (original)
        throw problem(
          "UPDATE_NOT_SUPPORTED",
          "Для скасування блокування скористайтеся дією «Зняти блокування».",
        );
      data = await apiRequest(`${base}/fraud/blocks`, {
        method: "POST",
        body: {
          subject: {
            userId: required(values.userId, "userId", "ID користувача"),
          },
          effect: required(values.effect, "effect", "Рішення"),
          caseReference: required(
            values.caseReference,
            "caseReference",
            "Номер кейсу",
          ),
          expiresAt: instant(required(values.expiresAt, "expiresAt", "Діє до")),
        },
        idempotencyKey: key,
      });
      break;
    }
    default:
      throw problem(
        "MUTATION_NOT_SUPPORTED",
        "Цей розділ підтримує перегляд. Для цієї зміни немає доступного API.",
      );
  }
  const normalized = normalize(data, resource.id);
  return resource.scope === "company" && clientId
    ? { ...normalized, clientId: normalized.clientId || clientId }
    : normalized;
}
