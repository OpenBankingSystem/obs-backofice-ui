import { useEffect, useRef, useState, type FormEvent } from "react";
import { demoOperationCsv, demoOperations } from "../data/operation-report";
import type { Row } from "../data/resources";
import { activityErrorMessage, kyivDate, recentDates } from "../lib/activity-report";
import {
  fetchOperationCsv,
  fetchOperationReport,
  formatDuration,
  operationKinds,
  operationScopeError,
  saveOperationCsv,
  type OperationKind,
  type OperationReport as Report,
  type OperationScope,
} from "../lib/operation-report";
import { Empty, Icon } from "./ui";

const stages: Record<string, string> = {
  CREATED: "Створено",
  READY: "Підготовлено до підпису",
  AUTHORIZED: "Підписано",
  SUBMITTED: "Подано клієнтом",
  ACCEPTED_BY_BANK: "Прийнято банком",
  EXECUTED: "Виконано",
};
// Codes without the product prefix; a payment names a few steps differently.
const actions: Record<string, string> = {
  CREATED: "Створення",
  REPLACED: "Редагування",
  READY: "Підготовка до підпису",
  SIGNING_REQUESTED: "Запит на підпис",
  AUTHORIZED: "Підписання",
  SUBMITTED: "Подання",
  RETRIED: "Повторне подання",
  CANCELLED: "Скасування",
  DISPATCH_RETRY: "Відправка в банк, буде повтор",
  DISPATCH_POSTPONED: "Відправка в банк, буде повтор",
  DISPATCH_DEFERRED: "Відправка в банк відкладена",
  DISPATCH_FAILED: "Відправка в банк не вдалася",
  BANK_REJECTED: "Відхилено банком",
  REJECTED: "Відхилено банком",
  REVIEW_DECLINED: "Відхилено перевіркою безпеки",
  DISPATCH_UNKNOWN: "Результат у банку невідомий",
  BATCH_CREATED: "Імпорт пакета",
};
const actionName = (code: string) =>
  actions[
    code.replace(/^(PAYMENT|CURRENCY_EXCHANGE|DEPOSIT_INSTRUCTION)_/, "")
  ] ?? code;
const reasons: Record<string, string> = {
  BANK_REJECTED: "Банк відмовив",
  BANK_CONNECTOR_UNAVAILABLE: "Немає зв’язку з банком",
  BANK_UNAVAILABLE: "Банк недоступний",
  BANK_NOT_READY: "Банк ще не готовий відповісти",
  BANK_OUTCOME_UNKNOWN: "Відповідь банку втрачено",
  DISPATCH_ATTEMPTS_EXHAUSTED: "Вичерпано спроби відправки",
  SECURITY_REVIEW_DECLINED: "Відмова служби безпеки",
  SECURITY_REVIEW_EXPIRED: "Строк перевірки минув",
  PAYMENT_UNDER_REVIEW: "Платіж на перевірці",
  PAYMENT_INVALID: "Помилка в реквізитах",
  ORDER_VALIDATION_FAILED: "Помилка в заявці",
  INSTRUCTION_VALIDATION_FAILED: "Помилка в розпорядженні",
  SIGNATURE_REQUIRED: "Ще не зібрано всі підписи",
  INVALID_PAYMENT_STATE: "Дія не відповідає стану платежу",
  ACCESS_DENIED: "Немає прав",
};
const number = (value: number) => value.toLocaleString("uk-UA");
const share = (value: number, total: number) =>
  total ? `${Math.round((value / total) * 100)}%` : "—";
const dateTime = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "Europe/Kyiv",
  dateStyle: "short",
  timeStyle: "short",
});

export default function OperationReport({
  demo,
  companies,
}: {
  demo: boolean;
  companies: Row[];
}) {
  const [draft, setDraft] = useState<OperationScope>(() => ({
    ...recentDates(30),
    kind: "PAYMENT",
    clientId: "",
  }));
  const [result, setResult] = useState<{ scope: OperationScope; report: Report }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"report" | "csv" | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function edit(change: Partial<OperationScope>) {
    setDraft({ ...draft, ...change });
    setResult(undefined);
    setError("");
  }

  async function run(scope: OperationScope, csv = false) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(csv ? "csv" : "report");
    setError("");
    try {
      if (csv) {
        const file = demo
          ? demoOperationCsv(scope)
          : await fetchOperationCsv(scope, request.signal);
        if (!request.signal.aborted) saveOperationCsv(file, scope);
      } else {
        const report = demo
          ? demoOperations(scope)
          : await fetchOperationReport(scope, request.signal);
        if (!request.signal.aborted) setResult({ scope, report });
      }
    } catch (ex) {
      if (!request.signal.aborted) setError(activityErrorMessage(ex));
    } finally {
      active.current = null;
      if (!request.signal.aborted) setBusy(null);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const scope = {
      ...draft,
      clientId: draft.clientId?.trim().toLowerCase() || undefined,
    };
    const message = operationScopeError(scope, demo);
    if (message) return setError(message);
    void run(scope);
  }

  const report = result?.report;
  const company = companies.find((c) => c.id === draft.clientId)?.legalName;
  const today = kyivDate();

  return (
    <div className="activity-report operation-report">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ЗВІТИ</span>
          <h1>Проходження операцій</h1>
          <p>
            Скільки створених платежів, обмінів валют і дій з депозитами
            виконано, за який час і чому інші зупинилися.
          </p>
        </div>
      </div>
      <form className="panel activity-form" onSubmit={submit} autoComplete="off">
        <fieldset disabled={!!busy}>
          <label className="form-field">
            <span>Операції</span>
            <select
              value={draft.kind}
              onChange={(e) => edit({ kind: e.target.value as OperationKind })}
            >
              {Object.entries(operationKinds).map(([kind, name]) => (
                <option key={kind} value={kind}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Компанія</span>
            <input
              list="operation-report-companies"
              value={draft.clientId}
              placeholder="Усі компанії"
              onChange={(e) => edit({ clientId: e.target.value })}
            />
            <datalist id="operation-report-companies">
              {companies.map((c) => (
                <option
                  key={c.id}
                  value={c.id}
                  label={String(c.legalName || c.id)}
                />
              ))}
            </datalist>
            {company ? <small>{String(company)}</small> : null}
          </label>
          <label className="form-field">
            <span>Створені від</span>
            <input
              type="date"
              required
              max={today}
              value={draft.from}
              onChange={(e) => edit({ from: e.target.value })}
            />
          </label>
          <label className="form-field">
            <span>До включно</span>
            <input
              type="date"
              required
              max={today}
              value={draft.to}
              onChange={(e) => edit({ to: e.target.value })}
            />
          </label>
          <div className="activity-actions">
            <div>
              {[1, 7, 30].map((days) => (
                <button
                  key={days}
                  type="button"
                  className="text-button"
                  onClick={() => edit(recentDates(days))}
                >
                  {days === 1 ? "Сьогодні" : `${days} днів`}
                </button>
              ))}
              <span>
                Київський час · усі компанії до 31 дня, одна компанія до 366
              </span>
            </div>
            <button className="button primary" type="submit">
              {busy === "report" ? (
                <Icon name="LoaderCircle" className="spin" />
              ) : (
                <Icon name="Search" size={16} />
              )}
              Сформувати звіт
            </button>
          </div>
        </fieldset>
      </form>
      {error && (
        <div className="error-message" role="alert">
          <Icon name="AlertCircle" size={16} />
          {error}
        </div>
      )}
      {report && result && (
        <>
          <div className="metrics-grid" aria-label="Результати операцій">
            {(
              [
                ["Створено", report.created, "Banknote", ""],
                ["Виконано", report.executed, "CheckCircle2", share(report.executed, report.created)],
                ["Відхилено", report.rejected, "AlertCircle", share(report.rejected, report.created)],
                [
                  "Ще не завершено",
                  report.processing + report.notSubmitted,
                  "LoaderCircle",
                  `${number(report.processing)} в обробці · ${number(report.notSubmitted)} не подано`,
                ],
              ] as const
            ).map(([label, value, icon, note]) => (
              <div key={label} className="metric-card">
                <div>
                  {label}
                  <Icon name={icon} size={17} />
                </div>
                <b>{number(value)}</b>
                {note && <small>{note}</small>}
              </div>
            ))}
          </div>
          <section className="panel activity-events" aria-busy={!!busy}>
            <div className="panel-heading">
              <div>
                <h2>Етапи · {operationKinds[report.kind]}</h2>
                <p>
                  Час рахується від створення. Скасовано{" "}
                  {number(report.cancelled)}. Стан на{" "}
                  {dateTime.format(new Date(report.observedTo))}.
                </p>
              </div>
              <button
                className="button secondary"
                disabled={!!busy}
                onClick={() => void run(result.scope, true)}
              >
                {busy === "csv" ? (
                  <Icon name="LoaderCircle" className="spin" />
                ) : (
                  <Icon name="Download" size={16} />
                )}
                Завантажити CSV
              </button>
            </div>
            {!report.created ? (
              <Empty
                title="Операцій за цей період немає"
                text="Змініть період, компанію або вид операцій."
              />
            ) : (
              <div className="table-scroll">
                <table aria-label="Етапи операцій">
                  <thead>
                    <tr>
                      <th>Етап</th>
                      <th>Операцій</th>
                      <th>Частка створених</th>
                      <th>Медіана</th>
                      <th>95% швидше ніж</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.stages.map((row) => (
                      <tr key={row.stage}>
                        <td>{stages[row.stage] ?? row.stage}</td>
                        <td>{number(row.operations)}</td>
                        <td>
                          <span className="operation-share">
                            <i aria-hidden="true">
                              <i style={{ width: `${(row.operations / report.created) * 100}%` }} />
                            </i>
                            {share(row.operations, report.created)}
                          </span>
                        </td>
                        <td>{row.stage === "CREATED" ? "—" : formatDuration(row.medianMillis)}</td>
                        <td>{row.stage === "CREATED" ? "—" : formatDuration(row.p95Millis)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {report.kind === "PAYMENT" && (<p className="operation-note">
              Регулярні платежі не проходять підготовку й підпис окремо, тому
              поданих може бути більше, ніж підписаних.
            </p>)}
          </section>
          <section className="panel activity-events">
            <div className="panel-heading">
              <div>
                <h2>Відмови та збої</h2>
                <p>
                  Усі невдалі дії за період, також тимчасові й щодо раніше
                  створених операцій.
                </p>
              </div>
            </div>
            {!report.failures.length ? (
              <Empty title="Відмов і збоїв немає" text="За цей період усі дії успішні." />
            ) : (
              <div className="table-scroll">
                <table aria-label="Відмови та збої">
                  <thead>
                    <tr>
                      <th>Дія</th>
                      <th>Причина</th>
                      <th>Подій</th>
                      <th>Операцій</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.failures.map((row) => (
                      <tr key={`${row.action}:${row.outcome}:${row.reasonCode}`}>
                        <td title={row.action}>{actionName(row.action)}</td>
                        <td title={row.reasonCode}>{reasons[row.reasonCode] ?? row.reasonCode}</td>
                        <td>{number(row.events)}</td>
                        <td>{row.operations ? number(row.operations) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
