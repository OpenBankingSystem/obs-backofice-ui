import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Row } from "../data/resources";
import { demoReviewCsv, demoReviews } from "../data/review-report";
import { activityErrorMessage, kyivDate, recentDates } from "../lib/activity-report";
import { formatDuration } from "../lib/operation-report";
import {
  fetchReviewCsv,
  fetchReviewReport,
  reviewQueues,
  reviewScopeError,
  saveReviewCsv,
  type ReviewReport as Report,
  type ReviewScope,
} from "../lib/review-report";
import { Icon } from "./ui";

const number = (value: number) => value.toLocaleString("uk-UA");
const dateTime = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "Europe/Kyiv",
  dateStyle: "short",
  timeStyle: "short",
});

export default function ReviewReport({
  demo,
  companies,
}: {
  demo: boolean;
  companies: Row[];
}) {
  const [draft, setDraft] = useState<ReviewScope>(() => ({
    ...recentDates(30),
    clientId: "",
  }));
  const [result, setResult] = useState<{ scope: ReviewScope; report: Report }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"report" | "csv" | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function edit(change: Partial<ReviewScope>) {
    setDraft({ ...draft, ...change });
    setResult(undefined);
    setError("");
  }

  async function run(scope: ReviewScope, csv = false) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(csv ? "csv" : "report");
    setError("");
    try {
      if (csv) {
        const file = demo
          ? demoReviewCsv(scope)
          : await fetchReviewCsv(scope, request.signal);
        if (!request.signal.aborted) saveReviewCsv(file, scope);
      } else {
        const report = demo
          ? demoReviews(scope)
          : await fetchReviewReport(scope, request.signal);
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
    const message = reviewScopeError(scope, demo);
    if (message) return setError(message);
    void run(scope);
  }

  const report = result?.report;
  const company = companies.find((c) => c.id === draft.clientId)?.legalName;
  const today = kyivDate();
  const tickets = report?.queues.find((q) => q.queue === "TICKETS");

  return (
    <div className="activity-report operation-report review-report">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ЗВІТИ</span>
          <h1>Робота банку</h1>
          <p>Скільки клієнти чекають на рішення банку і що ще не розглянуто.</p>
        </div>
      </div>
      <form className="panel activity-form" onSubmit={submit} autoComplete="off">
        <fieldset disabled={!!busy}>
          <label className="form-field">
            <span>Компанія</span>
            <input
              list="review-report-companies"
              value={draft.clientId}
              placeholder="Усі компанії"
              onChange={(e) => edit({ clientId: e.target.value })}
            />
            <datalist id="review-report-companies">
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
            <span>Надійшли від</span>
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
        <section className="panel activity-events" aria-busy={!!busy}>
          <div className="panel-heading">
            <div>
              <h2>Черги</h2>
              <p>
                Стан на {dateTime.format(new Date(report.observedTo))}. Лише
                доступні вам розділи.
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
          <div className="table-scroll">
            <table aria-label="Черги рішень банку">
              <thead>
                <tr>
                  <th>Черга</th>
                  <th>Надійшло</th>
                  <th>Погоджено</th>
                  <th>Відмовлено</th>
                  <th>Без рішення</th>
                  <th>Чекають</th>
                  <th>Час до рішення</th>
                </tr>
              </thead>
              <tbody>
                {report.queues.map((row) => (
                  <tr key={row.queue}>
                    <td className="activity-identity">
                      <b>{reviewQueues[row.queue]?.name ?? row.queue}</b>
                      <small>{reviewQueues[row.queue]?.waits}</small>
                    </td>
                    <td>{number(row.opened)}</td>
                    <td>{number(row.approved)}</td>
                    <td>{number(row.refused)}</td>
                    <td>{number(row.closedWithoutDecision)}</td>
                    <td className="activity-identity">
                      <b>{number(row.open)}</b>
                      {row.oldestOpenAt && (
                        <small>
                          найдавніша з{" "}
                          {dateTime.format(new Date(row.oldestOpenAt))}
                        </small>
                      )}
                    </td>
                    <td className="activity-identity">
                      <b>{formatDuration(row.medianDecisionMillis)}</b>
                      {row.p95DecisionMillis != null && (
                        <small>
                          95% до {formatDuration(row.p95DecisionMillis)}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="operation-note">
            Час до рішення — медіана від надходження. «Без рішення» — клієнт
            відкликав або закрив запит чи минув строк перевірки.
            {tickets &&
              tickets.taken > 0 &&
              ` Звернення беруть у роботу за ${formatDuration(tickets.medianTakenMillis)} (медіана).`}
          </p>
        </section>
      )}
    </div>
  );
}
