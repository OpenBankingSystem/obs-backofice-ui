import { useCallback, useEffect, useRef, useState } from "react";
import type { Row } from "../data/resources";
import {
  changeFacts,
  changeLabels,
  changeRequestsApi,
  changeStates,
  demoChangeRequests,
  type ChangeRequest,
} from "../lib/change-requests";
import { Dialog, Empty, dateLabel } from "./ui";

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Не вдалося виконати операцію.";

/** Changes to company access that wait for a second bank employee. */
export default function ChangeRequests({
  demo,
  employeeId,
  companies,
  canDecide,
  onNotify,
}: {
  demo: boolean;
  employeeId: string;
  companies: Row[];
  canDecide: boolean;
  onNotify: (message: string) => void;
}) {
  const [rows, setRows] = useState<ChangeRequest[]>([]);
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [selected, setSelected] = useState<ChangeRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const demoRows = useRef(demo ? demoChangeRequests() : []);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setBusy(true);
    setError("");
    try {
      const result = demo
        ? {
            content: demoRows.current.filter(
              (row) => !open || row.state === "PENDING",
            ),
            hasNext: false,
          }
        : await changeRequestsApi.list(open, page);
      if (request !== latest.current) return;
      setRows(result.content);
      setHasNext(result.hasNext);
    } catch (failure) {
      if (request === latest.current) setError(message(failure));
    } finally {
      if (request === latest.current) setBusy(false);
    }
  }, [demo, open, page]);
  useEffect(() => {
    void load();
    return () => {
      latest.current += 1;
    };
  }, [load]);

  async function show(row: ChangeRequest) {
    setError("");
    setBusy(true);
    try {
      setSelected(demo ? row : await changeRequestsApi.get(row.changeRequestId));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  async function decide(decision: "approve" | "reject") {
    if (!selected) return;
    const id = selected.changeRequestId;
    setBusy(true);
    setError("");
    try {
      if (demo)
        demoRows.current = demoRows.current.map((row) =>
          row.changeRequestId === id
            ? { ...row, state: decision === "approve" ? "EXECUTED" : "REJECTED", payload: undefined }
            : row,
        );
      else await changeRequestsApi.decide(id, decision);
      setSelected(null);
      onNotify(decision === "approve" ? "Зміну погоджено й виконано" : "Зміну відхилено");
      await load();
    } catch (failure) {
      // An unconfirmed attempt stays open and can be repeated from here.
      if (!demo)
        setSelected(await changeRequestsApi.get(id).catch(() => selected));
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  const company = (id?: string) =>
    id ? String(companies.find((row) => row.id === id)?.legalName || id) : "Нова компанія";
  const mine = selected?.requestedBy === employeeId;
  const repeat = selected?.state === "EXECUTING" && selected.decidedBy === employeeId;

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">БЕЗПЕКА</span>
          <h1>Погодження змін</h1>
          <p>
            Доступ до компаній, ролі, ліміти та підключення діють лише після
            рішення другого працівника.
          </p>
        </div>
      </div>
      <div className="segmented">
        <button className={open ? "selected" : ""} onClick={() => { setOpen(true); setPage(0); }}>
          Чекають рішення
        </button>
        <button className={open ? "" : "selected"} onClick={() => { setOpen(false); setPage(0); }}>
          Усі
        </button>
      </div>
      {error && !selected && <p className="error-message" role="alert">{error}</p>}
      <section className="detail-section">
        {rows.length ? (
          <div className="data-list">
            {rows.map((row) => (
              <div className="operation-list-row" key={row.changeRequestId}>
                <div>
                  <strong>{changeLabels[row.kind] ?? row.kind}</strong>
                  <p className="inline-note">
                    {company(row.companyId)} · {row.requestedByName || row.requestedBy} ·{" "}
                    {dateLabel(row.requestedAt)} · {changeStates[row.state]}
                  </p>
                </div>
                <button className="text-button" disabled={busy} onClick={() => void show(row)}>
                  Переглянути
                </button>
              </div>
            ))}
          </div>
        ) : (
          !busy && !error && (
            <Empty title="Змін на погодженні немає" text="Нові запити з’являться тут." icon="ShieldCheck" />
          )
        )}
        {(page > 0 || hasNext) && (
          <div className="dialog-actions">
            <button className="button secondary" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>
              Назад
            </button>
            <button className="button secondary" disabled={busy || !hasNext} onClick={() => setPage(page + 1)}>
              Далі
            </button>
          </div>
        )}
      </section>
      {selected && (
        <Dialog
          title={changeLabels[selected.kind] ?? selected.kind}
          subtitle={company(selected.companyId)}
          onClose={() => { setSelected(null); setError(""); }}
        >
          <div className="detail-body">
          <dl className="details-grid">
            <div><dt>Стан</dt><dd>{changeStates[selected.state]}</dd></div>
            <div><dt>Подав</dt><dd>{selected.requestedByName || selected.requestedBy}</dd></div>
            <div><dt>Подано</dt><dd>{dateLabel(selected.requestedAt)}</dd></div>
            {selected.target && <div><dt>Об’єкт зміни</dt><dd>{selected.target}</dd></div>}
            {selected.decidedBy && (
              <div><dt>Вирішив</dt><dd>{selected.decidedByName || selected.decidedBy}</dd></div>
            )}
            {changeFacts(selected.payload).map((fact, index) => (
              <div key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
            ))}
          </dl>
          {mine && selected.state === "PENDING" && (
            <p className="inline-note">Рішення має прийняти інший працівник. Ви можете відкликати запит.</p>
          )}
          {!mine && canDecide && selected.state === "PENDING" && (
            <p className="inline-note">
              Перевірте підставу зміни, а для підключення — і номер телефону: на нього прийде ключ активації.
            </p>
          )}
          {error && <p className="error-message" role="alert">{error}</p>}
          </div>
          <div className="dialog-actions">
            {selected.state === "PENDING" && (mine || canDecide) && (
              <button className="button secondary" disabled={busy} onClick={() => void decide("reject")}>
                {mine ? "Відкликати запит" : "Відхилити"}
              </button>
            )}
            {!mine && canDecide && (selected.state === "PENDING" || repeat) && (
              <button className="button primary" disabled={busy} onClick={() => void decide("approve")}>
                {repeat ? "Повторити виконання" : "Погодити"}
              </button>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
