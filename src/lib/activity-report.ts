import { ApiError, apiRequest } from "./api";

export type ActivityScope = {
  clientId?: string;
  userId?: string;
  from: string;
  to: string;
};

export type ActivityCount = {
  action: string;
  outcome: string;
  events: number;
};

export type ActivityRow = {
  occurredAt: string;
  userId: string;
  clientId?: string | null;
  action: string;
  outcome: string;
  channel: string;
  ipAddress?: string | null;
  deviceId?: string | null;
};

export type ActivityReport = ActivityScope & {
  events: number;
  activeUsers: number;
  logins: number;
  profileAccesses: number;
  firstOccurredAt?: string | null;
  lastOccurredAt?: string | null;
  counts: ActivityCount[];
  rows: ActivityRow[];
  nextPageToken?: string | null;
};

const route = "/api/backoffice/v1/reports/activity";
export const activityPageSize = 25;
export const exportLimit = 5000;
const day = 86_400_000;
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function kyivDate(date = new Date()) {
  return dateFormat.format(date);
}

// Use the date labels as UTC midnights only for calendar arithmetic across DST.
export function recentDates(days: number, to = kyivDate()) {
  const start = new Date(Date.parse(to) - (days - 1) * day);
  return { from: start.toISOString().slice(0, 10), to };
}

function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
export function activityScopeError(
  { clientId, userId, from, to }: ActivityScope,
  demo = false,
) {
  if (!clientId && !userId) return "Виберіть компанію або користувача.";
  if (
    clientId &&
    !uuid.test(clientId) &&
    !(demo && /^demo-company-\d+$/.test(clientId))
  )
    return "Вкажіть UUID компанії або виберіть компанію зі списку.";
  if (userId && !uuid.test(userId) && !(demo && /^demo-user-\d+$/.test(userId)))
    return "Вкажіть UUID користувача або виберіть користувача зі списку.";
  if (!validDate(from) || !validDate(to)) return "Вкажіть обидві дати періоду.";
  if (from > to) return "Дата початку має бути не пізніше дати завершення.";
  if (to > kyivDate()) return "Виберіть період до сьогодні включно.";
  if (Date.parse(to) - Date.parse(from) >= 366 * day)
    return "Виберіть не більше 366 календарних днів включно.";
  return "";
}

export async function fetchActivityReport(
  scope: ActivityScope,
  pageToken?: string,
  signal?: AbortSignal,
) {
  const data = await apiRequest<ActivityReport>(route, {
    method: "POST",
    body: { ...scope, size: activityPageSize, pageToken },
    signal,
  });
  // Never present results for a different scope or combine them with the export.
  if (
    !data ||
    (data.clientId || undefined) !== scope.clientId ||
    (data.userId || undefined) !== scope.userId ||
    data.from !== scope.from ||
    data.to !== scope.to ||
    ![data.events, data.activeUsers, data.logins, data.profileAccesses].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    ) ||
    !Array.isArray(data.counts) ||
    data.counts.some(
      (count) =>
        typeof count?.action !== "string" ||
        typeof count.outcome !== "string" ||
        !Number.isSafeInteger(count.events) ||
        count.events < 0,
    ) ||
    !Array.isArray(data.rows) ||
    data.rows.length > activityPageSize ||
    data.rows.some(
      (row) =>
        typeof row?.userId !== "string" ||
        !uuid.test(row.userId) ||
        (row.clientId && !uuid.test(row.clientId)) ||
        typeof row.action !== "string" ||
        typeof row.outcome !== "string" ||
        typeof row.channel !== "string" ||
        (row.ipAddress != null && typeof row.ipAddress !== "string") ||
        (row.deviceId != null && typeof row.deviceId !== "string") ||
        (scope.clientId && row.clientId !== scope.clientId) ||
        (scope.userId && row.userId !== scope.userId) ||
        !Number.isFinite(Date.parse(row.occurredAt)),
    )
  )
    throw new ApiError(200, "INVALID_RESPONSE");
  return data;
}

export function fetchActivityCsv(
  { clientId, userId, from, to }: ActivityScope,
  signal?: AbortSignal,
) {
  return apiRequest<Blob>(route + ".csv", {
    method: "POST",
    body: { clientId, userId, from, to },
    responseType: "csv",
    signal,
  });
}

export function activityErrorMessage(error: unknown, csv = false) {
  if (error instanceof ApiError) {
    if (error.status === 403)
      return "Немає доступу до звіту за вибраними даними.";
    if (error.status === 409)
      return "Склад подій змінився. Сформуйте звіт повторно.";
    if (error.status === 413)
      return csv
        ? "CSV вміщує до 5 000 подій. Скоротіть період або уточніть фільтри."
        : "Звіт завеликий. Скоротіть період або уточніть фільтри.";
    if (error.status === 400 || error.status === 422)
      return "Перевірте ідентифікатори й період та сформуйте звіт повторно.";
    return error.message;
  }
  return "Не вдалося отримати звіт. Спробуйте ще раз.";
}

export function saveActivityCsv(
  file: Blob,
  scope: ActivityScope,
  name = "activity",
) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `obs-${name}-${scope.from}-${scope.to}.csv`;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
