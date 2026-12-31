import { ApiError, apiRequest } from "./api";

export type TicketQueue = "UNASSIGNED" | "MINE" | "ALL";
export type TicketState =
  | "NEW"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "RESOLVED"
  | "CLOSED"
  | "REJECTED";
export type Outcome = "RESOLVED" | "REJECTED";
export type Ticket = {
  id: string;
  clientId?: string;
  userId: string;
  state: TicketState;
  type: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  topicName: string;
  title: string;
  groupName: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  createdAt: string;
  updatedAt: string;
  awaitingReply: boolean;
  satisfactionRating?: number;
  customerFeedback?: string;
  version: number;
};
export type Attachment = {
  id: string;
  fileName: string;
  sizeBytes: number;
  /** Absent in services from before antivirus checks. */
  status?: "AVAILABLE" | "CHECKING" | "BLOCKED";
};
export type Message = {
  id: string;
  fromCustomer: boolean;
  authorId: string;
  authorName?: string;
  content: string;
  internalNote: boolean;
  createdAt: string;
  attachments: Attachment[];
};
export type TicketPage = { tickets: Ticket[]; total: number };
export type Thread = {
  ticket: Ticket;
  messages: Message[];
  totalMessages: number;
};
export type TicketFilter = {
  queue: TicketQueue;
  state?: TicketState;
  query?: string;
  page: number;
};
/** The bank in the live mode and a browser-only stand-in in the demo. */
export interface TicketsApi {
  list(filter: TicketFilter, signal?: AbortSignal): Promise<TicketPage>;
  thread(id: string, signal?: AbortSignal): Promise<Thread>;
  claim(id: string, takeOver: boolean): Promise<Ticket>;
  write(
    id: string,
    content: string,
    internalNote: boolean,
    key: string,
  ): Promise<Message>;
  finish(id: string, outcome: Outcome, comment: string): Promise<Ticket>;
  upload(
    id: string,
    messageId: string,
    file: File,
    key: string,
  ): Promise<Attachment>;
  download(id: string, attachmentId: string): Promise<Blob>;
}

export const PAGE_SIZE = 50;
export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const THREAD_PAGE = 100;
const route = "/api/backoffice/v1/tickets";
const path = (id: string, rest = "") =>
  `${route}/${encodeURIComponent(id)}${rest}`;

export const ticketsApi: TicketsApi = {
  list: ({ queue, state, query, page }, signal) =>
    apiRequest<TicketPage>(route, {
      query: { queue, state, query: query?.trim(), page, size: PAGE_SIZE },
      signal,
    }),
  async thread(id, signal) {
    const messages = new Map<string, Message>();
    for (let page = 0; ; page += 1) {
      const part = await apiRequest<Thread>(path(id), {
        query: { page, size: THREAD_PAGE },
        signal,
      });
      part.messages.forEach((message) => messages.set(message.id, message));
      if (
        part.messages.length < THREAD_PAGE ||
        messages.size >= part.totalMessages
      )
        return { ...part, messages: [...messages.values()] };
    }
  },
  claim: (id, takeOver) =>
    apiRequest<Ticket>(path(id, "/claim"), {
      method: "POST",
      body: { takeOver },
    }),
  write: (id, content, internalNote, idempotencyKey) =>
    apiRequest<Message>(path(id, "/messages"), {
      method: "POST",
      body: { content, internalNote },
      idempotencyKey,
    }),
  finish: (id, outcome, comment) =>
    apiRequest<Ticket>(path(id, "/finish"), {
      method: "POST",
      body: { outcome, comment },
    }),
  upload(id, messageId, file, idempotencyKey) {
    const body = new FormData();
    body.append("file", file);
    return apiRequest<Attachment>(
      path(id, `/messages/${encodeURIComponent(messageId)}/attachments`),
      { method: "POST", body, idempotencyKey },
    );
  },
  download: (id, attachmentId) =>
    apiRequest<Blob>(
      path(id, `/attachments/${encodeURIComponent(attachmentId)}`),
      { responseType: "file" },
    ),
};

export const isActive = (state: TicketState) =>
  ["NEW", "ASSIGNED", "IN_PROGRESS"].includes(state);
/** What the employee may do with the open ticket; the server checks it again. */
export function ticketActions(
  ticket: Ticket,
  employeeId: string,
  canManage: boolean,
  administrator: boolean,
) {
  const open = canManage && isActive(ticket.state);
  const mine = ticket.assignedEmployeeId === employeeId;
  return {
    write: open && mine,
    claim: open && !ticket.assignedEmployeeId,
    takeOver:
      open && administrator && Boolean(ticket.assignedEmployeeId) && !mine,
  };
}
export function filesProblem(files: File[]): string {
  if (files.length > MAX_FILES)
    return `До одного повідомлення можна додати до ${MAX_FILES} файлів.`;
  const wrong = files.find((file) => !file.size || file.size > MAX_FILE_BYTES);
  return wrong ? `«${wrong.name}»: файл має бути непорожнім і до 10 МБ.` : "";
}
export const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("uk-UA", { maximumFractionDigits: 1 })} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
export function ticketError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return error.message;
    if (error.status === 403) return "Недостатньо прав для цієї дії.";
    if (error.status === 404) return "Звернення або файл не знайдено.";
    if (error.status === 409)
      return "Звернення вже змінилося: його завершили, веде інший працівник або вичерпано ваш ліміт. Оновіть дані.";
    if (error.status === 413) return "Файл завеликий: можна до 10 МБ.";
    if (error.status === 400) return "Перевірте введені дані.";
  }
  return "Сервіс звернень не відповів. Спробуйте ще раз.";
}
