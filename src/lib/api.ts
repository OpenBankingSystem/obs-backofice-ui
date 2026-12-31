/** REST contracts from obs-backoffice-auth and obs-backoffice-service.
 * Auth uses its HttpOnly cookie + CSRF. Business calls use a short-lived token
 * kept only in this module's memory; passwords, OTPs and tokens are never saved.
 */
export type Role =
  | "ADMIN"
  | "MANAGER"
  | "SUPER_ADMIN"
  | "REGULATOR"
  | "SECURITY";
export type AuthMethod = "LOCAL" | "AD" | "ENTRA";
export type Instant = string;
/** Backend longs (revisions, versions and money in minor units) are JSON strings. */
export type DecimalString = string;
export type Query = Record<
  string,
  string | number | boolean | null | undefined
>;

export interface CurrentEmployee {
  employeeId: string;
  email: string;
  roles: Role[];
  authenticatedAt: Instant;
}
export interface PendingChallenge {
  status: "MFA_REQUIRED" | "MFA_ENROLLMENT_REQUIRED";
  expiresAt: Instant;
  enrollmentCodeRequired?: boolean;
  newPasswordRequired?: boolean;
}
export interface MfaEnrollment {
  secret: string;
  otpauthUri: string;
}
/** One-time code a second administrator hands to an employee who is setting up MFA. */
export interface EnrollmentCode {
  code: string;
  expiresAt: Instant;
}
export interface CsrfToken {
  headerName: string;
  token: string;
}
export interface AccessToken {
  accessToken: string;
  tokenType: "Bearer";
  audience: "obs-backoffice-api";
  expiresAt: Instant;
}
export interface AuthEmployee {
  id: string;
  email: string;
  displayName: string;
  authMethod: AuthMethod;
  externalId?: string | null;
  roles: Role[];
  active: boolean;
  mfaEnrolled: boolean;
  createdAt: Instant;
}
export interface CreateEmployee {
  email: string;
  displayName: string;
  authMethod: AuthMethod;
  password?: string;
  externalId?: string;
  roles: Role[];
}
export interface Employee {
  employeeId: string;
  email: string;
  displayName: string;
  roles: Role[];
  active: boolean;
  observedAt: Instant;
}
export interface Permission {
  code: string;
  audience: string;
  description: string;
  createdAt: Instant;
}
export interface EmployeePermission extends Omit<Permission, "createdAt"> {
  grantedAt: Instant;
  grantedBy: string;
}
export interface BackofficeMe {
  employee: Employee;
  mfaVerifiedAt: Instant;
  permissions: EmployeePermission[];
}
export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  last: boolean;
}
/** Spring's Auth page uses `number`; the business API page uses `page`. */
export interface AuthPage<T> {
  content: T[];
  number: number;
  size: number;
  totalElements: number;
  totalPages: number;
  last: boolean;
}
export interface CursorQuery {
  pageSize?: number;
  pageToken?: string;
}
export interface PageQuery {
  page?: number;
  size?: number;
}

export interface CivilDate {
  year?: number;
  month?: number;
  day?: number;
}
export interface CompanyAddress {
  countryCode?: string;
  region?: string;
  city?: string;
  fullAddress?: string;
  postalCode?: string;
  street?: string;
  building?: string;
}
export interface CompanyActivity {
  code: string;
  name: string;
}
export interface CompanyDetails {
  kind?: string;
  legalName?: string;
  shortName?: string;
  identifier?: { countryCode: string; scheme: string; value: string };
  bankReference?: { providerCode: string; bankClientId: string };
  resident?: boolean;
  bankTypeCode?: string;
  email?: string;
  phone?: string;
  registration?: { number?: string; date?: CivilDate; place?: string };
  taxation?: {
    taxId?: string;
    registrationNumber?: string;
    registrationDate?: CivilDate;
  };
  legalAddress?: CompanyAddress;
  postalAddress?: CompanyAddress;
  primaryActivity?: CompanyActivity;
  additionalActivities?: CompanyActivity[];
}
export interface Company {
  clientId: string;
  details: CompanyDetails;
  state: string;
  revision: DecimalString;
  createdAt: Instant;
  updatedAt: Instant;
  closedAt?: Instant;
}
export interface CompanyPage {
  clients: Company[];
  nextPageToken?: string;
}
export interface Account {
  id: string;
  data: {
    clientId?: string;
    providerCode?: string;
    bankAccountId?: string;
    companyName?: string;
    accountName?: string;
    bankClientId?: string;
    accountNumber?: string;
    balanceAccountCode?: string;
    currencyCode?: string;
    currencyNumericCode?: number;
    status?: string;
    accountTypeName?: string;
    bankAccountType?: string;
    branchName?: string;
    balance?: DecimalString;
    blockedAmount?: DecimalString;
    overdraftLimit?: DecimalString;
    balanceBeginDay?: DecimalString;
    turnoverDebit?: DecimalString;
    turnoverCredit?: DecimalString;
    openedDate?: Instant;
    dateLastMove?: Instant;
    dateFirstMove?: Instant;
    lastSyncedAt?: Instant;
    mainAccount?: boolean;
    closedDate?: Instant;
  };
  revision: DecimalString;
  createdAt: Instant;
  updatedAt: Instant;
}
export interface AccountPage {
  accounts: Account[];
  nextPageToken?: string;
}
export interface CustomerSummary {
  userId: string;
  firstName?: string;
  lastName?: string;
  middleName?: string;
  email?: string;
  phoneNum?: string;
  version: DecimalString;
  updatedAt: Instant;
}
export interface CustomerPage {
  users: CustomerSummary[];
  nextPageToken?: string;
}
export interface PersonalData {
  firstName?: string;
  lastName?: string;
  middleName?: string;
  email?: string;
  phoneNum?: string;
  gender?: string;
  birthDate?: string;
  birthPlaceCity?: string;
  birthPlaceCountry?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  address?: string;
  postalCode?: string;
  tin?: string;
  foreignTaxId?: string;
  passportType?: string;
  passportSeries?: string;
  passportNum?: string;
  passportIssuedBy?: string;
  passportIssuedDate?: string;
  idCardNumber?: string;
  idCardIssuedBy?: string;
  citizenshipCountry?: string;
  profilePhotoFileId?: string;
  isUsPerson?: boolean;
}
export interface UserSettings {
  language?: string;
  theme?: string;
  timeZone?: string;
  tableSettingsJson?: string;
  lastCompanyId?: string;
  preferredCurrency?: string;
}
export interface Customer {
  userId: string;
  personal: PersonalData;
  settings?: UserSettings;
  firstNameLatin?: string;
  lastNameLatin?: string;
  middleNameLatin?: string;
  version: DecimalString;
  createdAt: Instant;
  updatedAt: Instant;
}
export interface CustomerIdentity {
  userId: string;
  status: string;
  securityVersion: DecimalString;
  updatedAt: Instant;
}
export type PaymentState =
  | "DRAFT"
  | "READY"
  | "AUTHORIZED"
  | "QUEUED"
  | "SENDING"
  | "IN_BANK"
  | "EXECUTED"
  | "REJECTED"
  | "FAILED"
  | "CANCELLED"
  | "UNDER_REVIEW"
  | "OUTCOME_UNKNOWN";
export type PaymentType =
  | "DOMESTIC"
  | "INSTANT"
  | "INTERNAL"
  | "DOMESTIC_FX"
  | "SWIFT";
export interface PaymentParty {
  account?: string;
  name?: string;
  taxId?: string;
  bankCode?: string;
  bankName?: string;
  country?: string;
  address?: string;
  type?: string;
  identificationScheme?: string;
  structuredAddress?: {
    country?: string;
    region?: string;
    city?: string;
    street?: string;
    building?: string;
    room?: string;
    postalCode?: string;
  };
}
export interface Payment {
  id: string;
  clientId: string;
  createdBy?: string;
  state: PaymentState;
  revision: DecimalString;
  contentHash?: string;
  authorizationReference?: string;
  bankPaymentId?: string;
  failureCode?: string;
  createdAt: Instant;
  updatedAt: Instant;
  data: {
    type?: PaymentType;
    sourceAccountId?: string;
    destinationAccountId?: string;
    documentNumber?: string;
    documentDate?: string;
    valueDate?: string;
    amountMinor?: DecimalString;
    currency?: string;
    purpose?: string;
    beneficiary?: PaymentParty;
    actualPayer?: PaymentParty;
    actualBeneficiary?: PaymentParty;
    taxes?: {
      code?: string;
      additionalInfo?: string;
      amountMinor?: DecimalString;
      notification?: string;
      taxType?: string;
      account?: string;
      budgetCode?: string;
    }[];
    swift?: {
      beneficiaryBic?: string;
      beneficiaryBankAddress?: string;
      chargeBearer?: string;
      feeAccountId?: string;
      operationCode?: string;
      correspondents?: {
        bic?: string;
        bankName?: string;
        account?: string;
        country?: string;
        address?: string;
        clearingSystemCode?: string;
        clearingBankId?: string;
      }[];
    };
  };
}
export interface PaymentPage {
  payments: Payment[];
  page: number;
  size: number;
  hasNext: boolean;
}
export interface PaymentHistory {
  id: string;
  fromState?: string;
  toState: string;
  revision: DecimalString;
  operation?: string;
  caller?: string;
  code?: string;
  occurredAt: Instant;
}
export interface PaymentHistoryPage {
  events: PaymentHistory[];
  page: number;
  size: number;
  hasNext: boolean;
}
export interface PaymentQuery extends PageQuery {
  clientId?: string;
  state?: PaymentState;
  type?: PaymentType;
  currency?: string;
  createdFrom?: Instant;
  createdTo?: Instant;
}
export interface CounterpartyHint {
  kind: string;
  hint: string;
}
export interface FraudBlock {
  blockId: string;
  userId?: string;
  network?: string;
  counterparty?: CounterpartyHint;
  effect: string;
  status: string;
  caseReference?: string;
  placedByEmployeeId?: string;
  placedByPolicy?: string;
  placedAt: Instant;
  expiresAt?: Instant;
  liftedByEmployeeId?: string;
  liftedAt?: Instant;
  liftCaseReference?: string;
}
export interface FraudBlockPage {
  blocks: FraudBlock[];
  nextPageToken?: string;
}
export interface PaymentReview {
  assessmentId: string;
  clientId: string;
  userId: string;
  paymentId: string;
  paymentRevision: DecimalString;
  amountMinor: DecimalString;
  currency: string;
  paymentType: string;
  beneficiaryAccount?: CounterpartyHint;
  beneficiaryTaxId?: CounterpartyHint;
  newBeneficiary: boolean;
  signals: string[];
  assessedAt: Instant;
  reviewDeadline: Instant;
  status: string;
  outcome?: string;
  label?: string;
  resolvedByEmployeeId?: string;
  resolvedAt?: Instant;
  caseReference?: string;
}
export interface PaymentReviewPage {
  reviews: PaymentReview[];
  nextPageToken?: string;
}
export type FraudLabel =
  | "ASSESSMENT_LABEL_LEGITIMATE"
  | "ASSESSMENT_LABEL_SUSPECTED_FRAUD"
  | "ASSESSMENT_LABEL_CONFIRMED_FRAUD";
export interface AuditRecord {
  eventId: string;
  actor: string;
  subjectEmployeeId?: string;
  action: string;
  result: string;
  detail?: string;
  occurredAt: Instant;
}
export interface Integration {
  service: string;
  name: string;
  status: "INTEGRATED" | "CONTRACT_REQUIRED" | "INFRASTRUCTURE";
  configured: boolean;
  apiPaths: string[];
  readPermission?: string;
  managePermission?: string;
  detail: string;
}

const environment =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> })
    .env ?? {};
const configuredTimeout = Number(environment.VITE_API_TIMEOUT_MS);
export const apiConfig = Object.freeze({
  apiBaseUrl: (environment.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  authBaseUrl: (
    environment.VITE_AUTH_BASE_URL ??
    environment.VITE_API_BASE_URL ??
    ""
  ).replace(/\/+$/, ""),
  timeoutMs:
    Number.isFinite(configuredTimeout) && configuredTimeout > 0
      ? configuredTimeout
      : 15_000,
});

const errorMessages: Record<string, string> = {
  AUTHENTICATION_FAILED:
    "Не вдалося увійти. Перевірте облікові дані або код підтвердження.",
  AUTHENTICATION_REQUIRED: "Увійдіть до бекофісу та підтвердьте код MFA.",
  RATE_LIMITED: "Забагато запитів. Зачекайте хвилину й повторіть.",
  SESSION_EXPIRED: "Сесія завершилася. Увійдіть повторно.",
  ACCESS_DENIED: "У вас немає дозволу на цю дію.",
  SECOND_ADMINISTRATOR_REQUIRED:
    "Код має видати інший адміністратор: ви створили цей обліковий запис або скинули його MFA.",
  SECOND_EMPLOYEE_REQUIRED: "Рішення має прийняти інший працівник.",
  CHANGE_ALREADY_DECIDED: "Рішення щодо цієї зміни вже прийнято.",
  CHANGE_EXPIRED: "Строк погодження минув. Подайте зміну ще раз.",
  CHANGE_IN_PROGRESS: "Зміна ще виконується. Спробуйте за пів хвилини.",
  PHONE_REQUIRED: "Вкажіть телефон користувача у форматі +380XXXXXXXXX.",
  IP_NOT_ALLOWED: "Вхід із цієї мережі не дозволено.",
  INVALID_REQUEST: "Перевірте введені дані.",
  VALIDATION_FAILED: "Перевірте введені дані.",
  NOT_FOUND: "Запис не знайдено.",
  CONFLICT: "Запис змінився або дія суперечить поточному стану. Оновіть дані.",
  NETWORK_ERROR: "Не вдалося з’єднатися із сервером.",
  REQUEST_TIMEOUT: "Сервер не відповів вчасно. Спробуйте ще раз.",
  REQUEST_ABORTED: "Запит скасовано.",
  INVALID_RESPONSE: "Сервер повернув некоректну відповідь.",
};
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: Record<string, string>;
  constructor(
    status: number,
    code: string,
    errors: Record<string, string> = {},
  ) {
    super(
      errorMessages[code] ??
        (status >= 500
          ? "Сервіс тимчасово недоступний. Спробуйте пізніше."
          : "Не вдалося виконати дію."),
    );
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

/** The server accepted the change, but it takes effect only after a second employee approves it. */
export class ChangeSubmitted extends Error {
  constructor(readonly changeRequestId: string) {
    super("Зміну передано на погодження іншому працівнику.");
    this.name = "ChangeSubmitted";
  }
}

export interface ApiRequestOptions {
  service?: "auth" | "backoffice";
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  headers?: HeadersInit;
  idempotencyKey?: string;
  signal?: AbortSignal;
  responseType?: "csv" | "file";
}

let csrf: CsrfToken | undefined;
let csrfPromise: Promise<CsrfToken> | undefined;
let csrfGeneration = 0;
let bearer: AccessToken | undefined;
let refreshPromise: Promise<AccessToken> | undefined;
let sessionGeneration = 0;
let expiryNotified = false;
const expiryListeners = new Set<() => void>();

/** Subscribe to expiry detected by protected business requests. */
export function onSessionExpired(listener: () => void): () => void {
  expiryListeners.add(listener);
  return () => {
    expiryListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  bearer = undefined;
  if (expiryNotified) return;
  expiryNotified = true;
  // A token already being issued for this session must not restore expired access.
  sessionGeneration += 1;
  refreshPromise = undefined;
  for (const listener of [...expiryListeners]) {
    try {
      listener();
    } catch {
      /* A UI subscriber cannot replace the original request error. */
    }
  }
}

function buildUrl(
  path: string,
  service: "auth" | "backoffice",
  query?: Query,
): string {
  // Relative API paths prevent accidentally sending credentials to another host.
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("://"))
    throw new Error("Use a relative API path beginning with /.");
  const base =
    service === "auth" ? apiConfig.authBaseUrl : apiConfig.apiBaseUrl;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {}))
    if (value !== null && value !== undefined && value !== "")
      params.set(key, String(value));
  return `${base}${path}${params.size ? `${path.includes("?") ? "&" : "?"}${params}` : ""}`;
}

async function send<T>(
  path: string,
  options: ApiRequestOptions,
  credential?: string | CsrfToken,
): Promise<T> {
  const service = options.service ?? "backoffice";
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, apiConfig.timeoutMs);
  try {
    const headers = new Headers(options.headers);
    const fileType =
      options.responseType === "csv"
        ? "text/csv"
        : options.responseType === "file"
          ? "application/octet-stream"
          : undefined;
    const form = options.body instanceof FormData ? options.body : undefined;
    headers.set("Accept", fileType
      ? `${fileType}, application/json`
      : "application/json");
    if (options.body !== undefined && !form)
      headers.set("Content-Type", "application/json");
    if (options.idempotencyKey)
      headers.set("Idempotency-Key", options.idempotencyKey);
    if (typeof credential === "string")
      headers.set("Authorization", `Bearer ${credential}`);
    else if (credential) headers.set(credential.headerName, credential.token);
    const response = await fetch(buildUrl(path, service, options.query), {
      method: options.method ?? "GET",
      headers,
      body:
        form ??
        (options.body === undefined ? undefined : JSON.stringify(options.body)),
      credentials: service === "auth" ? "include" : "omit",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (response.ok && fileType) {
      // Preserve the server's UTF-8 BOM and reject HTML fallbacks and JSON errors.
      const mediaType = response.headers.get("Content-Type")?.split(";")[0].trim();
      if (response.status !== 200 || mediaType?.toLowerCase() !== fileType)
        throw new ApiError(response.status, "INVALID_RESPONSE");
      const file = await response.blob();
      if (!file.size) throw new ApiError(response.status, "INVALID_RESPONSE");
      return file as T;
    }
    const raw = response.status === 204 ? "" : await response.text();
    let data: unknown;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        if (response.ok)
          throw new ApiError(response.status, "INVALID_RESPONSE");
      }
    }
    if (!response.ok) {
      const problem =
        data && typeof data === "object"
          ? (data as Record<string, unknown>)
          : {};
      const code =
        typeof problem.code === "string"
          ? problem.code
          : `HTTP_${response.status}`;
      const errors: Record<string, string> = {};
      if (problem.errors && typeof problem.errors === "object") {
        for (const [field, message] of Object.entries(problem.errors))
          if (typeof message === "string") errors[field] = message;
      }
      throw new ApiError(response.status, code, errors);
    }
    if (response.status === 202 && data && typeof data === "object") {
      const id = (data as Record<string, unknown>).changeRequestId;
      if (typeof id === "string") throw new ChangeSubmitted(id);
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError || error instanceof ChangeSubmitted)
      throw error;
    if (controller.signal.aborted)
      throw new ApiError(0, timedOut ? "REQUEST_TIMEOUT" : "REQUEST_ABORTED");
    throw new ApiError(0, "NETWORK_ERROR");
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
}

async function csrfToken(force = false): Promise<CsrfToken> {
  if (force) {
    csrf = undefined;
    csrfPromise = undefined;
    csrfGeneration += 1;
  }
  if (csrf) return csrf;
  if (!csrfPromise) {
    const generation = sessionGeneration;
    const csrfVersion = csrfGeneration;
    const pending = send<CsrfToken>("/api/auth/csrf", { service: "auth" })
      .then((value) => {
        if (
          !value ||
          typeof value.headerName !== "string" ||
          typeof value.token !== "string"
        )
          throw new ApiError(200, "INVALID_RESPONSE");
        if (generation === sessionGeneration && csrfVersion === csrfGeneration)
          csrf = value;
        return value;
      })
      .finally(() => {
        if (csrfPromise === pending) csrfPromise = undefined;
      });
    csrfPromise = pending;
  }
  return csrfPromise;
}

async function authRequest<T>(
  path: string,
  options: Omit<ApiRequestOptions, "service"> = {},
): Promise<T> {
  const mutation = options.method !== undefined && options.method !== "GET";
  try {
    return await send<T>(
      path,
      { ...options, service: "auth" },
      mutation ? await csrfToken() : undefined,
    );
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      path !== "/api/auth/login" &&
      path !== "/api/auth/mfa/verify"
    )
      bearer = undefined;
    throw error;
  }
}

function clearSessionMemory() {
  sessionGeneration += 1;
  expiryNotified = false;
  bearer = undefined;
  refreshPromise = undefined;
  csrf = undefined;
  csrfPromise = undefined;
  csrfGeneration += 1;
}

/** Renew the business token using the existing Auth cookie; there is no refresh token. */
async function refreshAccessToken(): Promise<AccessToken> {
  if (!refreshPromise) {
    const generation = sessionGeneration;
    const pending = authRequest<AccessToken>("/api/auth/token", {
      method: "POST",
      body: { audience: "obs-backoffice-api" },
    })
      .then((value) => {
        if (
          !value ||
          typeof value.accessToken !== "string" ||
          value.tokenType !== "Bearer" ||
          value.audience !== "obs-backoffice-api" ||
          !Number.isFinite(Date.parse(value.expiresAt))
        )
          throw new ApiError(200, "INVALID_RESPONSE");
        if (generation !== sessionGeneration)
          throw new ApiError(401, "SESSION_EXPIRED");
        bearer = value;
        return value;
      })
      .finally(() => {
        if (refreshPromise === pending) refreshPromise = undefined;
      });
    refreshPromise = pending;
  }
  return refreshPromise;
}

async function refreshForBusiness(
  requestGeneration: number,
): Promise<AccessToken> {
  try {
    return await refreshAccessToken();
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      requestGeneration === sessionGeneration
    )
      notifySessionExpired();
    throw error;
  }
}

/** Generic typed request. All business routes are authenticated automatically. */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  if (options.signal?.aborted) throw new ApiError(0, "REQUEST_ABORTED");
  if (options.service === "auth") return authRequest<T>(path, options);
  const requestGeneration = sessionGeneration;
  const token =
    bearer && Date.parse(bearer.expiresAt) - Date.now() > 30_000
      ? bearer
      : await refreshForBusiness(requestGeneration);
  try {
    const result = await send<T>(path, options, token.accessToken);
    if (requestGeneration === sessionGeneration) expiryNotified = false;
    return result;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    if (requestGeneration !== sessionGeneration) throw error;
    // Rejecting a token happens before business execution, so retry once with a renewed token.
    if (bearer === token) bearer = undefined;
    const renewed =
      bearer && bearer !== token
        ? bearer
        : await refreshForBusiness(requestGeneration);
    try {
      const result = await send<T>(path, options, renewed.accessToken);
      if (requestGeneration === sessionGeneration) expiryNotified = false;
      return result;
    } catch (retryError) {
      if (
        retryError instanceof ApiError &&
        retryError.status === 401 &&
        requestGeneration === sessionGeneration
      )
        notifySessionExpired();
      throw retryError;
    }
  }
}

export const authApi = {
  csrf: () => csrfToken(true),
  async login(
    email: string,
    password: string,
    method: "LOCAL" | "AD" = "LOCAL",
  ): Promise<PendingChallenge> {
    clearSessionMemory();
    const result = await authRequest<PendingChallenge>("/api/auth/login", {
      method: "POST",
      body: { email, password, method },
    });
    await csrfToken(true);
    return result;
  },
  pending: () => authRequest<PendingChallenge>("/api/auth/pending"),
  setupMfa: () =>
    authRequest<MfaEnrollment>("/api/auth/mfa/setup", { method: "POST" }),
  async verifyMfa(
    code: string,
    enrollment: { enrollmentCode?: string; newPassword?: string } = {},
  ): Promise<CurrentEmployee> {
    const result = await authRequest<CurrentEmployee>("/api/auth/mfa/verify", {
      method: "POST",
      body: { code, ...enrollment },
    });
    clearSessionMemory();
    await csrfToken(true);
    return result;
  },
  me: () => authRequest<CurrentEmployee>("/api/auth/me"),
  refresh: refreshAccessToken,
  async logout(): Promise<void> {
    clearSessionMemory();
    try {
      await authRequest<void>("/api/auth/logout", { method: "POST" });
    } finally {
      clearSessionMemory();
    }
  },
  entraUrl: () => `${apiConfig.authBaseUrl}/oauth2/authorization/entra`,
  employees: (query: PageQuery = {}) =>
    authRequest<AuthPage<AuthEmployee>>("/api/admin/employees", {
      query: { ...query },
    }),
  createEmployee: (body: CreateEmployee) =>
    authRequest<AuthEmployee>("/api/admin/employees", { method: "POST", body }),
  disableEmployee: (id: string) =>
    authRequest<AuthEmployee>(
      `/api/admin/employees/${encodeURIComponent(id)}/disable`,
      { method: "POST" },
    ),
  resetEmployeeMfa: (id: string) =>
    authRequest<AuthEmployee>(
      `/api/admin/employees/${encodeURIComponent(id)}/reset-mfa`,
      { method: "POST" },
    ),
  issueEnrollmentCode: (id: string) =>
    authRequest<EnrollmentCode>(
      `/api/admin/employees/${encodeURIComponent(id)}/enrollment-code`,
      { method: "POST" },
    ),
  updateEmployeeRoles: (id: string, roles: Role[]) =>
    authRequest<AuthEmployee>(
      `/api/admin/employees/${encodeURIComponent(id)}/roles`,
      { method: "PUT", body: { roles } },
    ),
};

const route = "/api/backoffice/v1";
const segment = encodeURIComponent;
/** Pass the same key on a retry of one mutation; create a new key for a new operation. */
export const createIdempotencyKey = () => crypto.randomUUID();
export const backofficeApi = {
  me: () => apiRequest<BackofficeMe>(`${route}/me`),
  integrations: () => apiRequest<Integration[]>(`${route}/integrations`),
  employees: (query: PageQuery = {}) =>
    apiRequest<Page<Employee>>(`${route}/employees`, { query: { ...query } }),
  employee: (id: string) =>
    apiRequest<Employee>(`${route}/employees/${segment(id)}`),
  permissions: () => apiRequest<Permission[]>(`${route}/permissions`),
  employeePermissions: (id: string) =>
    apiRequest<EmployeePermission[]>(
      `${route}/employees/${segment(id)}/permissions`,
    ),
  grantPermission: (id: string, code: string) =>
    apiRequest<void>(
      `${route}/employees/${segment(id)}/permissions/${segment(code)}`,
      { method: "PUT" },
    ),
  revokePermission: (id: string, code: string) =>
    apiRequest<void>(
      `${route}/employees/${segment(id)}/permissions/${segment(code)}`,
      { method: "DELETE" },
    ),
  createPermission: (
    body: Pick<Permission, "code" | "audience" | "description">,
  ) => apiRequest<Permission>(`${route}/permissions`, { method: "POST", body }),
  updatePermission: (
    code: string,
    body: Partial<Pick<Permission, "audience" | "description">>,
  ) =>
    apiRequest<Permission>(`${route}/permissions/${segment(code)}`, {
      method: "PATCH",
      body,
    }),
  deletePermission: (code: string) =>
    apiRequest<void>(`${route}/permissions/${segment(code)}`, {
      method: "DELETE",
    }),
  companies: (query: CursorQuery & { kind?: string; state?: string } = {}) =>
    apiRequest<CompanyPage>(`${route}/companies`, { query: { ...query } }),
  company: (id: string) =>
    apiRequest<Company>(`${route}/companies/${segment(id)}`),
  createCompany: (details: CompanyDetails, idempotencyKey: string) =>
    apiRequest<Company>(`${route}/companies`, {
      method: "POST",
      body: details,
      idempotencyKey,
    }),
  replaceCompanyDetails: (
    id: string,
    expectedRevision: DecimalString,
    details: Omit<CompanyDetails, "kind" | "identifier" | "bankReference">,
    idempotencyKey: string,
  ) =>
    apiRequest<Company>(`${route}/companies/${segment(id)}/details`, {
      method: "PUT",
      body: { expectedRevision, details },
      idempotencyKey,
    }),
  changeCompanyState: (
    id: string,
    expectedRevision: DecimalString,
    state: string,
    idempotencyKey: string,
  ) =>
    apiRequest<Company>(`${route}/companies/${segment(id)}/state`, {
      method: "PUT",
      body: { expectedRevision, state },
      idempotencyKey,
    }),
  accounts: (clientId: string, query: CursorQuery = {}) =>
    apiRequest<AccountPage>(
      `${route}/companies/${segment(clientId)}/accounts`,
      { query: { ...query } },
    ),
  customers: (query: CursorQuery & { search?: string } = {}) =>
    apiRequest<CustomerPage>(`${route}/customer-users`, {
      query: { ...query },
    }),
  customer: (id: string) =>
    apiRequest<Customer>(`${route}/customer-users/${segment(id)}`),
  updateCustomer: (
    id: string,
    expectedVersion: DecimalString,
    personal: PersonalData,
    updateMask: string,
    idempotencyKey: string,
  ) =>
    apiRequest<Customer>(`${route}/customer-users/${segment(id)}`, {
      method: "PATCH",
      body: { expectedVersion, personal, updateMask },
      idempotencyKey,
    }),
  customerIdentity: (id: string) =>
    apiRequest<CustomerIdentity>(
      `${route}/customer-users/${segment(id)}/identity-status`,
    ),
  changeCustomerIdentity: (
    id: string,
    expectedSecurityVersion: DecimalString,
    status: string,
    idempotencyKey: string,
  ) =>
    apiRequest<CustomerIdentity>(
      `${route}/customer-users/${segment(id)}/identity-status`,
      {
        method: "PUT",
        body: { expectedSecurityVersion, status },
        idempotencyKey,
      },
    ),
  payments: (query: PaymentQuery = {}) =>
    apiRequest<PaymentPage>(`${route}/payments`, { query: { ...query } }),
  payment: (id: string, clientId?: string) =>
    apiRequest<Payment>(`${route}/payments/${segment(id)}`, {
      query: { clientId },
    }),
  paymentHistory: (id: string, query: PageQuery & { clientId?: string } = {}) =>
    apiRequest<PaymentHistoryPage>(`${route}/payments/${segment(id)}/history`, {
      query: { ...query },
    }),
  fraudBlocks: (
    query: CursorQuery & {
      userId?: string;
      clientIp?: string;
      includeInactive?: boolean;
    } = {},
  ) =>
    apiRequest<FraudBlockPage>(`${route}/fraud/blocks`, {
      query: { ...query },
    }),
  liftFraudBlock: (id: string, caseReference: string) =>
    apiRequest<FraudBlock>(`${route}/fraud/blocks/${segment(id)}/lift`, {
      method: "POST",
      body: { caseReference },
    }),
  paymentReviews: (query: CursorQuery & { includeClosed?: boolean } = {}) =>
    apiRequest<PaymentReviewPage>(`${route}/fraud/payment-reviews`, {
      query: { ...query },
    }),
  resolvePaymentReview: (
    id: string,
    outcome: "REVIEW_OUTCOME_RELEASE" | "REVIEW_OUTCOME_REJECT",
    label: FraudLabel,
    caseReference: string,
  ) =>
    apiRequest<PaymentReview>(
      `${route}/fraud/payment-reviews/${segment(id)}/resolution`,
      { method: "POST", body: { outcome, label, caseReference } },
    ),
  audit: (
    query: PageQuery & {
      employeeId?: string;
      action?: string;
      from?: Instant;
      to?: Instant;
    } = {},
  ) =>
    apiRequest<Page<AuditRecord>>(`${route}/audit-log`, {
      query: { ...query },
    }),
};
