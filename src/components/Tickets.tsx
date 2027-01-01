import { someoneIsHere } from "../lib/idle";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { demoTicketsApi } from "../data/tickets";
import type { Row } from "../data/resources";
import { backofficeApi, createIdempotencyKey } from "../lib/api";
import {
  fileSize,
  PAGE_SIZE,
  filesProblem,
  ticketActions,
  ticketError,
  ticketsApi,
  type Outcome,
  type Thread,
  type Ticket,
  type TicketQueue,
  type TicketState,
} from "../lib/tickets";
import { Badge, Dialog, Empty, Icon } from "./ui";

const REFRESH_MS = 30_000;
const queues: [TicketQueue, string][] = [
  ["UNASSIGNED", "Нові"],
  ["MINE", "Мої"],
  ["ALL", "Усі"],
];
const states: [TicketState, string][] = [
  ["NEW", "Нові"],
  ["ASSIGNED", "Призначені"],
  ["IN_PROGRESS", "У процесі"],
  ["RESOLVED", "Вирішені"],
  ["REJECTED", "Відхилені"],
  ["CLOSED", "Закриті"],
];
const emptyQueue: Record<TicketQueue, string> = {
  UNASSIGNED: "Усі звернення вже хтось веде.",
  MINE: "Візьміть звернення з вкладки «Нові».",
  ALL: "Клієнти ще не писали або за цими умовами нічого немає.",
};
const time = (value: string) =>
  new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Kyiv",
  }).format(new Date(value));
type Upload = { file: File; key: string };
type Pending = { ticketId: string; messageId: string; uploads: Upload[] };
type Draft = { text: string; note: boolean; files: File[]; key: string };
const newDraft = (): Draft => ({
  text: "",
  note: false,
  files: [],
  key: createIdempotencyKey(),
});

export default function Tickets({
  demo,
  canManage,
  administrator,
  canReadCompanies,
  canReadCustomers,
  employeeId,
  employeeName,
  companies,
}: {
  demo: boolean;
  canManage: boolean;
  /** May take a ticket from a colleague. */
  administrator: boolean;
  canReadCompanies: boolean;
  canReadCustomers: boolean;
  employeeId: string;
  employeeName: string;
  companies: Row[];
}) {
  const [api] = useState(() =>
    demo ? demoTicketsApi(employeeId, employeeName) : ticketsApi,
  );
  const [queue, setQueue] = useState<TicketQueue>(
    canManage ? "UNASSIGNED" : "ALL",
  );
  const [state, setState] = useState<TicketState | "">("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [turn, setTurn] = useState(0);
  const [list, setList] = useState<{ tickets: Ticket[]; total: number } | null>(
    null,
  );
  const [listError, setListError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadError, setThreadError] = useState("");
  const [threadTurn, setThreadTurn] = useState(0);
  const [names, setNames] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [dialog, setDialog] = useState<"finish" | "takeOver" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const current = useRef({ selected, thread, busy });
  current.current = { selected, thread, busy };

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Another filter clears the list; a refresh keeps it on the screen.
  useEffect(() => setList(null), [queue, state, query, page]);
  useEffect(() => {
    const controller = new AbortController();
    api
      .list({ queue, state: state || undefined, query, page }, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setList(next);
        setListError("");
        const open = current.current;
        const fresh = next.tickets.find((item) => item.id === open.selected);
        if (
          open.thread &&
          open.thread.ticket.id === open.selected &&
          (!fresh || fresh.version !== open.thread.ticket.version)
        )
          setThreadTurn((value) => value + 1);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setListError(ticketError(failure));
      });
    return () => controller.abort();
  }, [api, queue, state, query, page, turn]);

  useEffect(() => {
    if (demo) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && someoneIsHere() && !current.current.busy)
        setTurn((value) => value + 1);
    };
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [demo]);

  useEffect(() => {
    setThread(null);
    setThreadError("");
    setError("");
  }, [selected]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    api
      .thread(selected, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setThread(next);
        setThreadError("");
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setThreadError(ticketError(failure));
      });
    return () => controller.abort();
  }, [api, selected, threadTurn]);

  const messageCount = thread?.messages.length ?? 0;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [thread?.ticket.id, messageCount]);

  // Names are a convenience: without the right or the service the ticket still opens.
  const clientId = thread?.ticket.clientId;
  const userId = thread?.ticket.userId;
  const company = (id?: string) =>
    id === undefined
      ? undefined
      : (companies.find((row) => row.id === id)?.legalName as
          | string
          | undefined) ?? names[id];
  const companyKnown = Boolean(company(clientId));
  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    const remember = (id: string, name?: string) => {
      if (!cancelled && name) setNames((old) => ({ ...old, [id]: name }));
    };
    if (clientId && !companyKnown && canReadCompanies)
      backofficeApi
        .company(clientId)
        .then((value) =>
          remember(
            clientId,
            value.details.shortName || value.details.legalName,
          ),
        )
        .catch(() => undefined);
    if (userId && canReadCustomers)
      backofficeApi
        .customer(userId)
        .then(({ personal }) =>
          remember(
            userId,
            [personal.firstName, personal.lastName].filter(Boolean).join(" "),
          ),
        )
        .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [demo, clientId, userId, companyKnown, canReadCompanies, canReadCustomers]);

  const refresh = useCallback(() => {
    setTurn((value) => value + 1);
    setThreadTurn((value) => value + 1);
  }, []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const shown = thread && thread.ticket.id === selected ? thread : null;
  const ticket = shown?.ticket;
  const actions =
    ticket && ticketActions(ticket, employeeId, canManage, administrator);
  const draft = (selected && drafts[selected]) || null;
  function edit(change: Partial<Draft>) {
    if (!selected) return;
    // The key belongs to one exact message; an edited text is another message.
    const old = draft ?? newDraft();
    const next = { ...old, ...change };
    if (next.text !== old.text || next.note !== old.note)
      next.key = createIdempotencyKey();
    setDrafts((all) => ({ ...all, [selected]: next }));
  }
  async function act(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(ticketError(failure));
    } finally {
      setBusy(false);
      refresh();
    }
  }
  const claim = (id: string, takeOver: boolean) =>
    act(async () => {
      setDialog(null);
      await api.claim(id, takeOver);
      setQueue("MINE");
      setState("");
      setSearch("");
      setPage(0);
    });
  async function sendFiles({ ticketId, messageId, uploads }: Pending) {
    for (let index = 0; index < uploads.length; index += 1) {
      setPending({ ticketId, messageId, uploads: uploads.slice(index) });
      const { file, key } = uploads[index];
      await api.upload(ticketId, messageId, file, key);
    }
    setPending(null);
  }
  function send(event: FormEvent) {
    event.preventDefault();
    if (!ticket || !draft?.text.trim() || pending) return;
    const id = ticket.id;
    void act(async () => {
      const message = await api.write(
        id,
        draft.text.trim(),
        draft.note,
        draft.key,
      );
      setDrafts(({ [id]: _, ...rest }) => rest);
      await sendFiles({
        ticketId: id,
        messageId: message.id,
        uploads: draft.files.map((file) => ({
          file,
          key: createIdempotencyKey(),
        })),
      });
    });
  }
  function addFiles(files: File[]) {
    const next = [...(draft?.files ?? []), ...files];
    const problem = filesProblem(next);
    setError(problem);
    if (!problem) edit({ files: next });
  }
  async function download(attachmentId: string, fileName: string) {
    if (!ticket) return;
    setError("");
    try {
      const url = URL.createObjectURL(
        await api.download(ticket.id, attachmentId),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(ticketError(failure));
    }
  }
  function choose(next: TicketQueue) {
    setQueue(next);
    setState("");
    setPage(0);
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">КЛІЄНТИ</span>
          <h1>Звернення</h1>
          <p>Листування з клієнтами: питання, документи та відповіді банку.</p>
        </div>
        <button className="button secondary" onClick={refresh}>
          <Icon name="RefreshCw" size={16} />
          Оновити
        </button>
      </div>
      <div className={`tickets ${selected ? "tickets-open" : ""}`}>
        <section className="panel ticket-list" aria-label="Список звернень">
          <div className="ticket-filters">
            <div className="table-tabs" role="group" aria-label="Черга">
              {queues.map(([id, label]) => (
                <button
                  key={id}
                  className={queue === id ? "active" : ""}
                  aria-pressed={queue === id}
                  onClick={() => choose(id)}
                >
                  {label}
                  {queue === id && list && <span>{list.total}</span>}
                </button>
              ))}
            </div>
            <label className="table-search">
              <Icon name="Search" size={16} />
              <input
                aria-label="Пошук звернень"
                placeholder="Назва або текст листування"
                maxLength={255}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {queue !== "UNASSIGNED" && (
              <label className="form-field">
                <span className="sr-only">Стан звернення</span>
                <select
                  value={state}
                  onChange={(event) => {
                    setState(event.target.value as TicketState | "");
                    setPage(0);
                  }}
                >
                  <option value="">Будь-який стан</option>
                  {states.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="ticket-rows">
            {listError && (
              <div className="error-message" role="alert">
                {listError}
              </div>
            )}
            {!list ? (
              !listError && (
                <p role="status" className="empty">
                  <Icon name="LoaderCircle" className="spin" /> Завантаження…
                </p>
              )
            ) : !list.tickets.length ? (
              <Empty
                title="Звернень немає"
                text={query ? "Спробуйте інші слова." : emptyQueue[queue]}
                icon="MessageSquare"
              />
            ) : (
              list.tickets.map((item) => (
                <button
                  key={item.id}
                  className={`ticket-row ${selected === item.id ? "active" : ""}`}
                  aria-current={selected === item.id}
                  disabled={busy}
                  onClick={() => setSelected(item.id)}
                >
                  <span className="ticket-row-top">
                    <Badge value={item.state} />
                    <time dateTime={item.updatedAt}>
                      {time(item.updatedAt)}
                    </time>
                  </span>
                  <b>{item.title}</b>
                  <small>
                    {[company(item.clientId), item.topicName]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  {(item.awaitingReply || urgent(item)) && (
                    <span className="ticket-flags">
                      {item.awaitingReply && <span>Чекає відповіді</span>}
                      {urgent(item) && <b>{urgent(item)}</b>}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
          {list && (page > 0 || list.total > (page + 1) * PAGE_SIZE) && (
            <div className="dialog-actions">
              <button
                className="button secondary"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                Попередні
              </button>
              <button
                className="button secondary"
                disabled={list.total <= (page + 1) * PAGE_SIZE}
                onClick={() => setPage(page + 1)}
              >
                Наступні
              </button>
            </div>
          )}
        </section>

        <section className="panel ticket-thread" aria-label="Листування">
          {!selected ? (
            <Empty
              title="Оберіть звернення"
              text="Тут з’явиться листування з клієнтом."
              icon="MessageSquare"
            />
          ) : !shown || !ticket || !actions ? (
            <>
              <BackButton onClick={() => setSelected(null)} />
              {threadError ? (
                <div role="alert">
                  <Empty
                    title="Не вдалося відкрити"
                    text={threadError}
                    icon="AlertCircle"
                  >
                    <button
                      className="button secondary"
                      onClick={() => setThreadTurn((value) => value + 1)}
                    >
                      Спробувати ще раз
                    </button>
                  </Empty>
                </div>
              ) : (
                <p role="status" className="empty">
                  <Icon name="LoaderCircle" className="spin" /> Завантаження…
                </p>
              )}
            </>
          ) : (
            <>
              <header className="ticket-heading">
                <BackButton onClick={() => setSelected(null)} />
                <div className="ticket-heading-top">
                  <h2>{ticket.title}</h2>
                  <Badge value={ticket.state} />
                </div>
                <p>
                  {[
                    company(ticket.clientId) ??
                      (ticket.clientId && `Компанія ${ticket.clientId}`),
                    ticket.topicName,
                    urgent(ticket),
                    ticket.assignedEmployeeName
                      ? `Веде ${ticket.assignedEmployeeId === employeeId ? "ви" : ticket.assignedEmployeeName}`
                      : "Ніхто не веде",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </header>
              <div
                className="ticket-log"
                role="log"
                aria-label="Повідомлення"
                tabIndex={0}
                ref={log}
              >
                {shown.messages.map((message) => (
                  <article
                    key={message.id}
                    className={`ticket-message ${message.internalNote ? "note" : message.fromCustomer ? "" : "bank"}`}
                  >
                    <div className="ticket-author">
                      <b>
                        {message.fromCustomer
                          ? (names[message.authorId] ?? "Клієнт")
                          : (message.authorName ?? "Працівник банку")}
                      </b>
                      {message.internalNote && (
                        <span>Нотатка, клієнт не бачить</span>
                      )}
                      <time dateTime={message.createdAt}>
                        {time(message.createdAt)}
                      </time>
                    </div>
                    <div className="ticket-bubble">
                      <p>{message.content}</p>
                      {message.attachments.map((file) => (
                        <button
                          key={file.id}
                          className="ticket-file"
                          disabled={(file.status ?? "AVAILABLE") !== "AVAILABLE"}
                          onClick={() => void download(file.id, file.fileName)}
                        >
                          <Icon name="Download" size={15} />
                          <span>{file.fileName}</span>
                          <small>
                            {file.status === "CHECKING"
                              ? "Перевіряється на віруси"
                              : file.status === "BLOCKED"
                                ? "Заблоковано: знайдено вірус"
                                : fileSize(file.sizeBytes)}
                          </small>
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
              <footer className="ticket-compose">
                {(error || threadError) && (
                  <div className="error-message" role="alert">
                    {error || threadError}
                  </div>
                )}
                {pending && pending.ticketId === ticket.id && !busy && (
                  <div className="ticket-pending" role="alert">
                    <p>
                      Повідомлення збережено, але не завантажено:{" "}
                      {pending.uploads.map(({ file }) => file.name).join(", ")}
                    </p>
                    <button
                      className="text-button"
                      onClick={() => void act(() => sendFiles(pending))}
                    >
                      Повторити
                    </button>
                    <button
                      className="text-button"
                      onClick={() => setPending(null)}
                    >
                      Залишити без файлів
                    </button>
                  </div>
                )}
                {actions.write ? (
                  <form onSubmit={send}>
                    <label className="form-field">
                      <span className="sr-only">
                        {draft?.note ? "Внутрішня нотатка" : "Відповідь клієнту"}
                      </span>
                      <textarea
                        rows={3}
                        maxLength={5000}
                        disabled={busy}
                        value={draft?.text ?? ""}
                        placeholder={
                          draft?.note
                            ? "Нотатка для колег…"
                            : "Відповідь клієнту…"
                        }
                        onChange={(event) => edit({ text: event.target.value })}
                      />
                    </label>
                    {Boolean(draft?.files.length) && (
                      <div className="ticket-files">
                        {draft!.files.map((file, index) => (
                          <span key={`${file.name}-${index}`}>
                            {file.name} · {fileSize(file.size)}
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Прибрати ${file.name}`}
                              disabled={busy}
                              onClick={() =>
                                edit({
                                  files: draft!.files.filter(
                                    (_, i) => i !== index,
                                  ),
                                })
                              }
                            >
                              <Icon name="X" size={13} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="ticket-compose-actions">
                      <label className="text-button ticket-attach">
                        <Icon name="Paperclip" size={16} />
                        Додати файли
                        <input
                          type="file"
                          multiple
                          className="sr-only"
                          disabled={busy}
                          onChange={(event) => {
                            addFiles([...(event.target.files ?? [])]);
                            event.target.value = "";
                          }}
                        />
                      </label>
                      <label className="checkbox-field">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={draft?.note ?? false}
                          onChange={(event) =>
                            edit({ note: event.target.checked })
                          }
                        />
                        <span>Внутрішня нотатка</span>
                      </label>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={busy}
                        onClick={() => setDialog("finish")}
                      >
                        Завершити
                      </button>
                      <button
                        className="button primary"
                        disabled={
                          busy || !draft?.text.trim() || Boolean(pending)
                        }
                      >
                        <Icon name="Send" size={16} />
                        {draft?.note ? "Зберегти нотатку" : "Надіслати"}
                      </button>
                    </div>
                  </form>
                ) : actions.claim ? (
                  <div className="ticket-compose-actions">
                    <span>Щоб відповісти клієнту, візьміть звернення.</span>
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={() => void claim(ticket.id, false)}
                    >
                      Взяти в роботу
                    </button>
                  </div>
                ) : actions.takeOver ? (
                  <div className="ticket-compose-actions">
                    <span>Відповідає {ticket.assignedEmployeeName}.</span>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => setDialog("takeOver")}
                    >
                      Перебрати на себе
                    </button>
                  </div>
                ) : (
                  <p>{closedText(ticket)}</p>
                )}
              </footer>
            </>
          )}
        </section>
      </div>
      {dialog === "takeOver" && ticket && (
        <Dialog
          title="Перебрати звернення?"
          subtitle={ticket.title}
          onClose={closeDialog}
        >
          <div className="confirm-body">
            <p>
              {ticket.assignedEmployeeName} більше не зможе відповідати клієнту в
              цьому зверненні. Далі його ведете ви.
            </p>
          </div>
          <div className="dialog-actions">
            <button className="button secondary" onClick={closeDialog}>
              Не зараз
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void claim(ticket.id, true)}
            >
              Перебрати на себе
            </button>
          </div>
        </Dialog>
      )}
      {dialog === "finish" && ticket && (
        <Finish
          ticket={ticket}
          onClose={closeDialog}
          finish={async (outcome, comment) => {
            await api.finish(ticket.id, outcome, comment);
            closeDialog();
            refresh();
          }}
        />
      )}
    </>
  );
}

function urgent(ticket: Ticket) {
  return ticket.priority === "URGENT"
    ? "Термінове"
    : ticket.priority === "HIGH"
      ? "Високий пріоритет"
      : "";
}
function closedText(ticket: Ticket) {
  if (["NEW", "ASSIGNED", "IN_PROGRESS"].includes(ticket.state))
    return ticket.assignedEmployeeName
      ? `Відповідає ${ticket.assignedEmployeeName}.`
      : "У вас є лише право перегляду.";
  return [
    "Листування завершено.",
    ticket.satisfactionRating &&
      `Оцінка клієнта: ${ticket.satisfactionRating} з 5.`,
    ticket.customerFeedback && `Відгук: «${ticket.customerFeedback}»`,
  ]
    .filter(Boolean)
    .join(" ");
}
function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="text-button ticket-back" onClick={onClick}>
      <Icon name="ArrowLeft" size={15} />
      Усі звернення
    </button>
  );
}

function Finish({
  ticket,
  finish,
  onClose,
}: {
  ticket: Ticket;
  finish: (outcome: Outcome, comment: string) => Promise<void>;
  onClose: () => void;
}) {
  const [outcome, setOutcome] = useState<Outcome>("RESOLVED");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !comment.trim()) return;
    setBusy(true);
    setError("");
    try {
      await finish(outcome, comment.trim());
    } catch (failure) {
      setError(ticketError(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Завершити звернення"
      subtitle={ticket.title}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="form-grid">
            <label className="form-field full">
              <span>Результат</span>
              <select
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as Outcome)}
              >
                <option value="RESOLVED">Вирішено</option>
                <option value="REJECTED">Відхилено</option>
              </select>
            </label>
            <label className="form-field full">
              <span>Останнє повідомлення клієнту</span>
              <textarea
                required
                rows={4}
                maxLength={5000}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </label>
          </div>
          <p className="ticket-finish-note">
            Клієнт побачить цей текст у листуванні. Після завершення писати у
            звернення не можна ні вам, ні клієнту.
          </p>
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Не зараз
          </button>
          <button
            className="button primary"
            disabled={busy || !comment.trim()}
          >
            Завершити
          </button>
        </div>
      </form>
    </Dialog>
  );
}
