import { ApiError, apiRequest } from "./api";

export type CaseState = "OPEN" | "CLEARED" | "CONFIRMED";
export type Decision = "CLEARED" | "CONFIRMED";
export type Party = {
  role: string;
  name: string;
  country?: string;
  identifiers: string[];
};
export type Match = {
  partyRole: string;
  partyName: string;
  list: string;
  sourceId: string;
  listedName: string;
  kind: string;
  program: string;
  birthDates: string[];
  matchedBy: string;
  score: number;
};
export type SanctionsCase = {
  id: string;
  clientId: string;
  subjectType: string;
  subjectId: string;
  state: CaseState;
  revision: number;
  parties: Party[];
  matches: Match[];
  openedAt: string;
  decidedBy?: string;
  reason?: string;
  decidedAt?: string;
};
export type CasePage = { cases: SanctionsCase[]; nextPageToken?: string };
export type SanctionsList = {
  code: string;
  required: boolean;
  version: number;
  subjects: number;
  obtainedAt?: string;
  fresh: boolean;
  lastError?: string;
};
const route = "/api/backoffice/v1/compliance";
export const MIN_REASON = 10;
export const MAX_REASON = 1000;

export const cases = (
  state: CaseState,
  pageToken?: string,
  signal?: AbortSignal,
) =>
  apiRequest<CasePage>(`${route}/cases`, {
    query: { state, size: 50, pageToken },
    signal,
  });
export const sanctionsCase = (id: string, signal?: AbortSignal) =>
  apiRequest<SanctionsCase>(`${route}/cases/${encodeURIComponent(id)}`, {
    signal,
  });
export const decide = (
  item: SanctionsCase,
  decision: Decision,
  reason: string,
) =>
  apiRequest<SanctionsCase>(
    `${route}/cases/${encodeURIComponent(item.id)}/decision`,
    {
      method: "POST",
      body: { expectedRevision: item.revision, decision, reason },
    },
  );
export const lists = (signal?: AbortSignal) =>
  apiRequest<SanctionsList[]>(`${route}/lists`, { signal });

const roles: Record<string, string> = {
  beneficiary: "Отримувач",
  beneficiary_bank: "Банк отримувача",
  actual_payer: "Фактичний платник",
  actual_beneficiary: "Фактичний отримувач",
};
export function roleLabel(role: string): string {
  const correspondent = /^correspondent_(\d+)$/.exec(role);
  return correspondent
    ? `Банк-кореспондент ${correspondent[1]}`
    : (roles[role] ?? role);
}
const listNames: Record<string, string> = {
  UA_NSDC: "Санкції РНБО",
  UN: "Санкції ООН",
  EU: "Санкції ЄС",
  OFAC: "OFAC, США",
  BANK: "Власний список банку",
};
export const listLabel = (code: string) => listNames[code] ?? code;

const listErrors: Record<string, string> = {
  MISSING_FILES: "немає файлів",
  INCOMPLETE_FILES: "неповний набір файлів",
  UNREADABLE_FILES: "файли не читаються",
  DAMAGED_FILE: "файл пошкоджено",
  EMPTY_LIST: "список порожній",
  SUBJECT_COUNT_MISMATCH: "кількість записів не збігається із заявленою",
  DUPLICATE_SUBJECT: "записи повторюються",
  SUSPICIOUS_SHRINK: "список зменшився більш ніж удвічі",
  INVALID_LIST_SIGNATURE: "неправильний підпис поставки",
  LIST_HASH_MISMATCH: "файл не відповідає підписаному",
  INVALID_MANIFEST: "неправильний опис поставки",
  LIST_KEY_MISSING: "не налаштовано ключ перевірки",
  LIST_ROLLBACK: "поставка старіша за прийняту",
  VERSION_CONFLICT: "версія вже зайнята іншим вмістом",
  FUTURE_LIST: "час отримання в майбутньому",
  STALE_LIST: "поставка прострочена",
  NEW_DELIVERY_REQUIRED: "потрібна нова поставка",
  UNVERIFIED_LIST: "поставку не перевірено",
};
/** Null while the list can be used without remarks. */
export function listProblem(list: SanctionsList): string | null {
  if (list.lastError) return listErrors[list.lastError] ?? list.lastError;
  if (!list.version) return "ще не завантажено";
  return list.fresh ? null : "поставка прострочена";
}
/** Any of these stops the screening, and with it every payment. */
export const blockingLists = (all: SanctionsList[]) =>
  all.filter((list) => list.required && listProblem(list) !== null);

/** The service counts the reason without the spaces around it. */
export const validReason = (reason: string) =>
  reason.trim().length >= MIN_REASON && reason.trim().length <= MAX_REASON;

export function complianceError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Недостатньо прав для цієї дії.";
    if (error.status === 404) return "Справу не знайдено.";
    if (error.status === 409)
      return "Справу вже змінено або вирішено. Закрийте її та відкрийте знову.";
    if (error.status === 400 || error.status === 422)
      return "Перевірте введені дані.";
  }
  return "Сервіс перевірки на санкції не відповів. Спробуйте ще раз.";
}
