import { ApiError, apiRequest } from "./api";

export type MerchantState =
  "SUBMITTED" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "CLOSED";
export type Merchant = {
  id: string;
  clientId: string;
  state: MerchantState;
  revision: number;
  channel: "ONLINE" | "POS";
  name: string;
  mcc: string;
  siteUrl?: string;
  address?: string;
  settlementIban: string;
  rateBasisPoints?: number;
  fixedFeeMinor?: number;
  processingMerchantId?: string;
  reasonCode?: string;
  updatedAt: string;
};
export type MerchantPage = { merchants: Merchant[]; nextPageToken?: string };
const route = "/api/backoffice/v1/acquiring/merchants";

export const merchants = (
  state: MerchantState,
  pageToken?: string,
  signal?: AbortSignal,
) =>
  apiRequest<MerchantPage>(route, {
    query: { state, size: 50, pageToken },
    signal,
  });
export const approve = (
  merchant: Merchant,
  terms: {
    rateBasisPoints: number;
    fixedFeeMinor: number;
    processingMerchantId: string;
  },
) =>
  apiRequest<Merchant>(`${route}/${encodeURIComponent(merchant.id)}/approve`, {
    method: "POST",
    body: { expectedRevision: merchant.revision, ...terms },
  });
export const reject = (merchant: Merchant, reasonCode: string) =>
  apiRequest<Merchant>(`${route}/${encodeURIComponent(merchant.id)}/reject`, {
    method: "POST",
    body: { expectedRevision: merchant.revision, reasonCode },
  });
export const changeState = (
  merchant: Merchant,
  state: "ACTIVE" | "SUSPENDED" | "CLOSED",
  reasonCode: string,
) =>
  apiRequest<Merchant>(`${route}/${encodeURIComponent(merchant.id)}/state`, {
    method: "POST",
    body: { expectedRevision: merchant.revision, state, reasonCode },
  });

/** "1,5" percent is 150 basis points; null when it is not a fee of 0 to 100 %. */
export function basisPoints(percent: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(percent.trim());
  if (!match) return null;
  const value = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return value <= 10_000 ? value : null;
}
export function acquiringError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Недостатньо прав для цієї дії.";
    if (error.status === 409)
      return "Заявка вже змінилася або номер у процесингу зайнятий. Оновіть список.";
    if (error.status === 400 || error.status === 422)
      return "Перевірте введені дані.";
  }
  return "Сервіс еквайрингу не відповів. Спробуйте ще раз.";
}
