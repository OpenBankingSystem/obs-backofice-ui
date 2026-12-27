import { ApiError } from "../lib/api";
import {
  isActive,
  PAGE_SIZE,
  type Message,
  type Thread,
  type Ticket,
  type TicketsApi,
} from "../lib/tickets";

const colleague = { id: "demo-employee-7", name: "Олена Коваль" };
type Line = [
  from: "client" | "bank" | "note",
  time: string,
  content: string,
  file?: string,
];
function sample(index: number, value: Partial<Ticket>, lines: Line[]): Thread {
  const id = `demo-ticket-${index}`;
  const messages = lines.map(
    ([from, createdAt, content, fileName], line): Message => ({
      id: `${id}-${line}`,
      fromCustomer: from === "client",
      authorId: from === "client" ? `demo-user-${index}` : colleague.id,
      authorName: from === "client" ? undefined : colleague.name,
      content,
      internalNote: from === "note",
      createdAt,
      attachments: fileName
        ? [{ id: `${id}-${line}-file`, fileName, sizeBytes: 184_320 }]
        : [],
    }),
  );
  return {
    ticket: {
      id,
      clientId: `demo-company-${index}`,
      userId: `demo-user-${index}`,
      state: "NEW",
      type: "QUESTION",
      priority: "NORMAL",
      topicName: "Платежі",
      title: "Звернення",
      groupName: "Платежі та валютні операції",
      createdAt: lines[0][1],
      updatedAt: lines.at(-1)![1],
      awaitingReply: true,
      version: lines.length,
      ...value,
    },
    messages,
    totalMessages: messages.length,
  };
}
const samples = (): Thread[] => [
  sample(1, { title: "Платіж не дійшов до отримувача", priority: "HIGH" }, [
    [
      "client",
      "2026-12-27T08:12:00Z",
      "Добрий день! Учора відправили платіж № 4512 постачальнику, він каже, що гроші не надійшли. Квитанцію додаю.",
      "Квитанція 4512.pdf",
    ],
  ]),
  sample(
    2,
    {
      title: "Довідка про відкриті рахунки",
      topicName: "Довідка від банку",
      groupName: "Підписання документів та довідки",
    },
    [
      [
        "client",
        "2026-12-27T09:40:00Z",
        "Потрібна довідка про всі рахунки компанії для тендеру, бажано до п’ятниці.",
      ],
    ],
  ),
  sample(
    3,
    {
      state: "IN_PROGRESS",
      title: "Кредитна лінія на обладнання",
      topicName: "Кредити",
      groupName: "Кредити",
      type: "CREDIT",
      assignedEmployeeId: colleague.id,
      assignedEmployeeName: colleague.name,
    },
    [
      [
        "client",
        "2026-12-25T10:05:00Z",
        "Хочемо відкрити кредитну лінію для закупівлі сівалки. Які потрібні документи?",
      ],
      [
        "bank",
        "2026-12-25T10:31:00Z",
        "Вітаю! Надішліть, будь ласка, специфікацію обладнання та фінансову звітність за рік.",
      ],
      [
        "note",
        "2026-12-25T10:33:00Z",
        "Клієнт має діючий депозит. Можна запропонувати його як заставу.",
      ],
      [
        "client",
        "2026-12-26T14:20:00Z",
        "Надсилаю специфікацію. Звітність буде завтра.",
        "Специфікація.xlsx",
      ],
    ],
  ),
  sample(
    4,
    {
      state: "CLOSED",
      title: "Консультація щодо валютного контракту",
      topicName: "Валютні операції",
      assignedEmployeeId: colleague.id,
      assignedEmployeeName: colleague.name,
      awaitingReply: false,
      satisfactionRating: 5,
      customerFeedback: "Дякую, швидко допомогли.",
    },
    [
      [
        "client",
        "2026-12-22T11:00:00Z",
        "Які документи потрібні для оплати за контрактом з Польщею?",
      ],
      [
        "bank",
        "2026-12-22T11:18:00Z",
        "Потрібні контракт та інвойс. Завантажте їх разом із платежем.",
      ],
    ],
  ),
];

/** Keeps the conversation in memory: nothing leaves the browser. */
export function demoTicketsApi(
  employeeId: string,
  employeeName: string,
): TicketsApi {
  const threads = samples();
  const files = new Map<string, Blob>();
  const find = (id: string) => {
    const thread = threads.find((item) => item.ticket.id === id);
    if (!thread) throw new ApiError(404, "NOT_FOUND");
    return thread;
  };
  const change = (thread: Thread, value: Partial<Ticket>) => {
    thread.ticket = {
      ...thread.ticket,
      ...value,
      updatedAt: new Date().toISOString(),
      version: thread.ticket.version + 1,
    };
    return thread.ticket;
  };
  const owned = (id: string) => {
    const thread = find(id);
    if (
      !isActive(thread.ticket.state) ||
      thread.ticket.assignedEmployeeId !== employeeId
    )
      throw new ApiError(409, "CONFLICT");
    return thread;
  };
  const say = (thread: Thread, content: string, internalNote: boolean) => {
    const message: Message = {
      id: crypto.randomUUID(),
      fromCustomer: false,
      authorId: employeeId,
      authorName: employeeName,
      content,
      internalNote,
      createdAt: new Date().toISOString(),
      attachments: [],
    };
    thread.messages = [...thread.messages, message];
    thread.totalMessages += 1;
    return message;
  };
  return {
    async list({ queue, state, query, page }) {
      const text = query?.trim().toLocaleLowerCase("uk") ?? "";
      const found = threads
        .filter(
          ({ ticket, messages }) =>
            (queue !== "UNASSIGNED" || ticket.state === "NEW") &&
            (queue !== "MINE" || ticket.assignedEmployeeId === employeeId) &&
            (!state || ticket.state === state) &&
            [
              ticket.title,
              ...messages.filter((m) => !m.internalNote).map((m) => m.content),
            ].some((value) => value.toLocaleLowerCase("uk").includes(text)),
        )
        .map(({ ticket }) => ticket)
        .sort((a, b) =>
          queue === "UNASSIGNED"
            ? a.createdAt.localeCompare(b.createdAt)
            : b.updatedAt.localeCompare(a.updatedAt),
        );
      return {
        tickets: found.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
        total: found.length,
      };
    },
    thread: async (id) => ({ ...find(id) }),
    async claim(id, takeOver) {
      const thread = find(id);
      if (
        !isActive(thread.ticket.state) ||
        (thread.ticket.assignedEmployeeId && !takeOver)
      )
        throw new ApiError(409, "CONFLICT");
      return change(thread, {
        state: "ASSIGNED",
        assignedEmployeeId: employeeId,
        assignedEmployeeName: employeeName,
      });
    },
    async write(id, content, internalNote) {
      const thread = owned(id);
      const message = say(thread, content, internalNote);
      change(
        thread,
        internalNote ? {} : { state: "IN_PROGRESS", awaitingReply: false },
      );
      return message;
    },
    async finish(id, outcome, comment) {
      const thread = owned(id);
      say(thread, comment, false);
      return change(thread, { state: outcome, awaitingReply: false });
    },
    async upload(id, messageId, file) {
      const thread = owned(id);
      const attachment = {
        id: crypto.randomUUID(),
        fileName: file.name,
        sizeBytes: file.size,
      };
      files.set(attachment.id, file);
      thread.messages = thread.messages.map((message) =>
        message.id === messageId
          ? { ...message, attachments: [...message.attachments, attachment] }
          : message,
      );
      change(thread, {});
      return attachment;
    },
    download: async (_, attachmentId) =>
      files.get(attachmentId) ??
      new Blob(["Демонстраційний файл"], { type: "text/plain" }),
  };
}
