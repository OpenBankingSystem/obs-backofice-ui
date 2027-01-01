import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  blockingLists,
  cases,
  complianceError,
  decide,
  listLabel,
  listProblem,
  lists,
  MAX_REASON,
  MIN_REASON,
  roleLabel,
  sanctionsCase,
  validReason,
  type CasePage,
  type CaseState,
  type Decision,
  type SanctionsCase,
  type SanctionsList,
} from "../lib/compliance";
import { demoCases, demoLists } from "../data/compliance";
import type { Row } from "../data/resources";
import { Badge, dateLabel, Dialog, Empty, Icon } from "./ui";

type View = CaseState | "LISTS";
const views: [View, string][] = [
  ["OPEN", "Чекають рішення"],
  ["CLEARED", "Дозволені"],
  ["CONFIRMED", "Заблоковані"],
  ["LISTS", "Санкційні списки"],
];
const states: Record<CaseState, string> = {
  OPEN: "Чекає рішення",
  CLEARED: "Збіг хибний",
  CONFIRMED: "Збіг підтверджено",
};
const decisions: [Decision, string, string][] = [
  [
    "CLEARED",
    "Це інша особа",
    "Збіг хибний. Клієнт зможе відправити платіж знову.",
  ],
  [
    "CONFIRMED",
    "Це особа зі списку",
    "Збіг підтверджено. Платіж лишиться заблокованим.",
  ],
];
const kinds: Record<string, string> = {
  PERSON: "Людина",
  ORGANISATION: "Організація",
};
const names = (item: SanctionsCase) =>
  [...new Set(item.matches.map((match) => match.partyName))].join(", ") ||
  item.parties.map((party) => party.name).join(", ");

export default function Compliance({
  canManage,
  companies,
  demo,
}: {
  canManage: boolean;
  companies: Row[];
  demo: boolean;
}) {
  const [view, setView] = useState<View>("OPEN");
  const [tokens, setTokens] = useState<string[]>([]);
  const [page, setPage] = useState<CasePage | null>(null);
  const [error, setError] = useState("");
  const [loadedLists, setLoadedLists] = useState<SanctionsList[] | null>(null);
  const [listsError, setListsError] = useState("");
  const [turn, setTurn] = useState(0);
  const [open, setOpen] = useState<SanctionsCase | null>(null);
  const [demoRows, setDemoRows] = useState(demoCases);
  const token = tokens.at(-1);
  const shown = demo
    ? { cases: demoRows.filter((item) => item.state === view) }
    : page;
  const sources = demo ? demoLists : loadedLists;
  const blocking = blockingLists(sources ?? []);

  useEffect(() => {
    if (demo || view === "LISTS") return;
    const controller = new AbortController();
    setPage(null);
    setError("");
    cases(view, token, controller.signal)
      .then(setPage)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(complianceError(failure));
      });
    return () => controller.abort();
  }, [demo, view, token, turn]);
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    setListsError("");
    lists(controller.signal)
      .then(setLoadedLists)
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setLoadedLists(null);
        setListsError(complianceError(failure));
      });
    return () => controller.abort();
  }, [demo, turn]);
  const close = useCallback(() => setOpen(null), []);
  const reload = () => setTurn((value) => value + 1);
  const company = (id: string) =>
    String(companies.find((row) => row.id === id)?.legalName || id);

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">БЕЗПЕКА</span>
          <h1>Санкційні справи</h1>
          <p>
            Платежі, сторони яких схожі на когось із санкційних списків. До
            рішення такий платіж не надсилається.
          </p>
        </div>
      </div>
      {blocking.length > 0 && (
        <p className="error-message" role="alert">
          Перевірка на санкції не працює, тому платежі не надсилаються.{" "}
          {blocking
            .map((list) => `${listLabel(list.code)}: ${listProblem(list)}`)
            .join("; ")}
          .
        </p>
      )}
      <section className="panel">
        <div className="activity-form">
          <label className="form-field">
            <span>Показати</span>
            <select
              value={view}
              onChange={(event) => {
                setTokens([]);
                setView(event.target.value as View);
              }}
            >
              {views.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {view === "LISTS" ? (
          listsError ? (
            <Failure text={listsError} retry={reload} />
          ) : !sources ? (
            <Loading />
          ) : (
            <Lists rows={sources} />
          )
        ) : error ? (
          <Failure text={error} retry={reload} />
        ) : !shown ? (
          <Loading />
        ) : !shown.cases.length ? (
          <Empty
            title={
              view === "OPEN" ? "Немає справ на розгляді" : "Таких справ немає"
            }
            text="Нова справа з’являється, коли сторона платежу схожа на запис у санкційному списку."
            icon="ShieldCheck"
          />
        ) : (
          <div className="table-scroll">
            <table aria-label="Санкційні справи">
              <thead>
                <tr>
                  <th>Хто збігся</th>
                  <th>Списки</th>
                  <th>Схожість</th>
                  <th>Компанія</th>
                  <th>Відкрито</th>
                </tr>
              </thead>
              <tbody>
                {shown.cases.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => setOpen(item)}
                      >
                        {names(item)}
                      </button>
                    </td>
                    <td>
                      {[...new Set(item.matches.map((match) => match.list))]
                        .map(listLabel)
                        .join(", ")}
                    </td>
                    <td>
                      {Math.max(0, ...item.matches.map((match) => match.score))}{" "}
                      %
                    </td>
                    <td>{company(item.clientId)}</td>
                    <td>{dateLabel(item.openedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view !== "LISTS" && (tokens.length > 0 || page?.nextPageToken) && (
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={!tokens.length}
              onClick={() => setTokens(tokens.slice(0, -1))}
            >
              Попередні
            </button>
            <button
              className="button secondary"
              disabled={!page?.nextPageToken}
              onClick={() =>
                page?.nextPageToken && setTokens([...tokens, page.nextPageToken])
              }
            >
              Наступні
            </button>
          </div>
        )}
      </section>
      {open && (
        <CaseDialog
          key={open.id}
          listed={open}
          company={company(open.clientId)}
          canManage={canManage}
          onClose={close}
          decideDemo={
            demo
              ? (next) =>
                  setDemoRows((rows) =>
                    rows.map((row) => (row.id === next.id ? next : row)),
                  )
              : undefined
          }
          onDone={() => {
            close();
            // The decided case leaves this list, so a later page may be gone.
            setTokens([]);
            reload();
          }}
        />
      )}
    </>
  );
}

const Loading = () => (
  <p role="status" className="empty">
    <Icon name="LoaderCircle" className="spin" /> Завантаження…
  </p>
);
const Failure = ({ text, retry }: { text: string; retry: () => void }) => (
  <div role="alert">
    <Empty title="Не вдалося завантажити" text={text} icon="CircleAlert">
      <button className="button secondary" onClick={retry}>
        Спробувати ще раз
      </button>
    </Empty>
  </div>
);

function Lists({ rows }: { rows: SanctionsList[] }) {
  if (!rows.length)
    return (
      <Empty
        title="Списків немає"
        text="Сервіс перевірки ще не отримав жодного списку."
        icon="CircleAlert"
      />
    );
  return (
    <div className="table-scroll">
      <table aria-label="Санкційні списки">
        <thead>
          <tr>
            <th>Список</th>
            <th>Записів</th>
            <th>Отримано</th>
            <th>Версія</th>
            <th>Стан</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((list) => {
            const problem = listProblem(list);
            return (
              <tr key={list.code}>
                <td>
                  <b>{listLabel(list.code)}</b>
                  <br />
                  <small>
                    {list.required ? "Обов’язковий" : "Необов’язковий"}
                  </small>
                </td>
                <td>{list.subjects.toLocaleString("uk-UA")}</td>
                <td>{list.obtainedAt ? dateLabel(list.obtainedAt) : "—"}</td>
                <td>{list.version || "—"}</td>
                <td>
                  <Badge value={problem ? "Потребує уваги" : "Актуальний"} />
                  {problem && (
                    <>
                      <br />
                      <small>{problem}</small>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CaseDialog({
  listed,
  company,
  canManage,
  decideDemo,
  onClose,
  onDone,
}: {
  listed: SanctionsCase;
  company: string;
  canManage: boolean;
  /** Replaces the bank in the demo mode. */
  decideDemo?: (next: SanctionsCase) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const demo = !!decideDemo;
  const [item, setItem] = useState<SanctionsCase | null>(demo ? listed : null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A case may gain matches after the list was loaded: the officer decides on what is there now.
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    sanctionsCase(listed.id, controller.signal)
      .then(setItem)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(complianceError(failure));
      });
    return () => controller.abort();
  }, [demo, listed.id]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || !decision) return;
    if (!validReason(reason)) {
      setError(`Поясніть рішення: щонайменше ${MIN_REASON} символів.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (decideDemo)
        decideDemo({
          ...item,
          state: decision,
          revision: item.revision + 1,
          reason: reason.trim(),
          decidedBy: "Демонстраційний працівник",
          decidedAt: new Date().toISOString(),
        });
      else await decide(item, decision, reason.trim());
      onDone();
    } catch (failure) {
      setError(complianceError(failure));
      setBusy(false);
    }
  }
  const deciding = canManage && item?.state === "OPEN";
  return (
    <Dialog title={names(listed)} subtitle={company} onClose={onClose} wide>
      <form onSubmit={submit} autoComplete="off">
        <div className="detail-body">
          {!item && !error && <Loading />}
          {item && (
            <>
              <dl className="details-grid">
                <div>
                  <dt>Стан</dt>
                  <dd>{states[item.state]}</dd>
                </div>
                <div>
                  <dt>Відкрито</dt>
                  <dd>{dateLabel(item.openedAt)}</dd>
                </div>
                <div>
                  <dt>
                    {item.subjectType === "PAYMENT"
                      ? "Платіж"
                      : item.subjectType}
                  </dt>
                  <dd className="mono">{item.subjectId}</dd>
                </div>
                {item.decidedAt && (
                  <div>
                    <dt>Вирішено</dt>
                    <dd>{dateLabel(item.decidedAt)}</dd>
                  </div>
                )}
                {item.decidedBy && (
                  <div>
                    <dt>Працівник</dt>
                    <dd>{item.decidedBy}</dd>
                  </div>
                )}
                {item.reason && (
                  <div>
                    <dt>Причина рішення</dt>
                    <dd>{item.reason}</dd>
                  </div>
                )}
              </dl>
              <section className="detail-section">
                <h3>Збіги</h3>
                <div className="table-scroll">
                  <table aria-label="Збіги">
                    <thead>
                      <tr>
                        <th>У платежі</th>
                        <th>У списку</th>
                        <th>Дата народження</th>
                        <th>Збіг</th>
                      </tr>
                    </thead>
                    <tbody>
                      {item.matches.map((match, index) => (
                        <tr key={index}>
                          <td>
                            <b>{match.partyName}</b>
                            <br />
                            <small>{roleLabel(match.partyRole)}</small>
                          </td>
                          <td>
                            <b>{match.listedName}</b>
                            <br />
                            <small>
                              {listLabel(match.list)} · № {match.sourceId}
                              {kinds[match.kind] && ` · ${kinds[match.kind]}`}
                            </small>
                            {match.program && (
                              <>
                                <br />
                                <small>{match.program}</small>
                              </>
                            )}
                          </td>
                          <td>{match.birthDates.join(", ") || "—"}</td>
                          <td>
                            {match.matchedBy === "IDENTIFIER"
                              ? "Номер збігається"
                              : `Назва, ${match.score} %`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section className="detail-section">
                <h3>Сторони платежу</h3>
                <dl className="details-grid">
                  {item.parties.map((party, index) => (
                    <div key={index}>
                      <dt>{roleLabel(party.role)}</dt>
                      <dd>
                        {[party.name, party.country, ...party.identifiers]
                          .filter(Boolean)
                          .join(" · ")}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
              {deciding && (
                <section className="detail-section">
                  <h3>Рішення</h3>
                  <div
                    className="data-list"
                    role="radiogroup"
                    aria-label="Рішення"
                  >
                    {decisions.map(([id, label, effect]) => (
                      <div key={id}>
                        <label className="compliance-choice">
                          <input
                            type="radio"
                            name="decision"
                            required
                            checked={decision === id}
                            onChange={() => setDecision(id)}
                          />
                          <span>
                            <b>{label}</b>
                            <br />
                            <small>{effect}</small>
                          </span>
                        </label>
                      </div>
                    ))}
                  </div>
                  <label className="form-field full">
                    <span>Причина, щонайменше {MIN_REASON} символів</span>
                    <textarea
                      required
                      rows={3}
                      maxLength={MAX_REASON}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <p>
                    Рішення остаточне й діє лише для цього платежу. Не
                    повідомляйте клієнту, що платіж зупинено через санкції.
                  </p>
                </section>
              )}
              {item.state === "OPEN" && !canManage && (
                <p className="inline-note">
                  Рішення ухвалює служба безпеки.
                </p>
              )}
            </>
          )}
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Закрити
          </button>
          {deciding && (
            <button className="button primary" disabled={busy || !decision}>
              {decision === "CONFIRMED"
                ? "Підтвердити збіг"
                : decision === "CLEARED"
                  ? "Дозволити платіж"
                  : "Зберегти рішення"}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
