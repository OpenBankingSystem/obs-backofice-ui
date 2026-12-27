import { useEffect, useRef, useState, type FormEvent } from "react";
import { demoActivity, demoActivityCsv } from "../data/activity-report";
import type { Row } from "../data/resources";
import { ApiError } from "../lib/api";
import {
  activityErrorMessage,
  activityScopeError,
  exportLimit,
  fetchActivityCsv,
  fetchActivityReport,
  kyivDate,
  recentDates,
  saveActivityCsv,
  type ActivityReport as Report,
  type ActivityScope,
} from "../lib/activity-report";
import { Badge, Empty, Icon } from "./ui";

type Props = {
  demo: boolean;
  companies: Row[];
  users: Row[];
};
type Result = { scope: ActivityScope; report: Report; tokens: string[] };

const actions: Record<string, string> = {
  USER_LOGIN: "Вхід у систему",
  USER_LOGOUT: "Вихід із системи",
  PROFILE_ACCESS_ISSUED: "Вибір профілю компанії",
  REFRESH_TOKEN_ROTATED: "Оновлення сесії",
  AUTHENTICATION_ATTEMPT_CREATED: "Початок автентифікації",
  MFA_CHALLENGE_ATTACHED: "Запит другого фактора",
  PAYMENT_CREATED: "Створення платежу",
  PAYMENT_REPLACED: "Редагування платежу",
  PAYMENT_SUBMITTED: "Подання платежу",
  PAYMENT_CANCELLED: "Скасування платежу",
  PAYMENT_RETRIED: "Повторне подання платежу",
  PAYMENT_AUTHORIZED: "Підписання платежу",
  CLIENT_LOGO_REPLACED: "Зміна логотипа компанії",
  CLIENT_LOGO_REMOVED: "Видалення логотипа компанії",
  CLIENT_PRESENTATION_REPLACED: "Зміна оформлення компанії",
};
const channels: Record<string, string> = {
  WEB: "Веб",
  MOBILE: "Застосунок",
  BACKOFFICE: "Бекофіс",
  SYSTEM: "Система",
  API: "API",
};
const dateTime = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "Europe/Kyiv",
  dateStyle: "short",
  timeStyle: "medium",
});
const format = (value?: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? dateTime.format(new Date(value))
    : "—";

function Action({ code }: { code: string }) {
  return <span title={code}>{actions[code] ?? code}</span>;
}

function Summary({ report }: { report: Report }) {
  return (
    <>
      <div className="metrics-grid" aria-label="Підсумки за весь період">
        {[
          ["Подій", report.events, "Activity"],
          ["Активних користувачів", report.activeUsers, "Users"],
          ["Виборів профілю компанії", report.profileAccesses, "Building2"],
          report.clientId
            ? ["Остання подія", format(report.lastOccurredAt), "CalendarDays"]
            : ["Успішних входів", report.logins, "KeyRound"],
        ].map(([label, value, icon]) => (
          <div key={label} className="metric-card">
            <div>
              {label}
              <Icon name={String(icon)} size={17} />
            </div>
            <b className={typeof value === "string" ? "activity-time" : ""}>
              {value.toLocaleString("uk-UA")}
            </b>
          </div>
        ))}
      </div>
      {!!report.counts.length && (
        <details className="panel activity-counts">
          <summary>Підсумки за діями та результатами</summary>
          <div className="table-scroll">
            <table aria-label="Підсумки за діями та результатами">
              <thead>
                <tr>
                  <th>Дія</th>
                  <th>Результат</th>
                  <th>Подій</th>
                </tr>
              </thead>
              <tbody>
                {report.counts.map(({ action, outcome, events }) => (
                  <tr key={action + ":" + outcome}>
                    <td>
                      <Action code={action} />
                    </td>
                    <td>
                      <Badge value={outcome} />
                    </td>
                    <td>{events.toLocaleString("uk-UA")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

export default function ActivityReport({ demo, companies, users }: Props) {
  const [draft, setDraft] = useState<ActivityScope>(() => ({
    ...recentDates(30),
    clientId: demo ? "demo-company-1" : "",
    userId: "",
  }));
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"report" | "csv" | null>(null);
  const active = useRef<AbortController | null>(null);
  const table = useRef<HTMLElement>(null);
  useEffect(() => () => active.current?.abort(), []);
  const companyName = (id?: string | null) =>
    companies.find((c) => c.id === id)?.legalName;
  const userName = (id?: string | null) => users.find((u) => u.id === id)?.name;

  function edit(change: Partial<ActivityScope>) {
    setDraft({ ...draft, ...change });
    setResult(undefined);
    setError("");
  }

  async function run(scope: ActivityScope, tokens: string[], csv = false) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(csv ? "csv" : "report");
    setError("");
    try {
      if (csv) {
        const blob = demo
          ? demoActivityCsv(scope)
          : await fetchActivityCsv(scope, request.signal);
        if (!request.signal.aborted) saveActivityCsv(blob, scope);
      } else {
        const report = demo
          ? demoActivity(scope, tokens.at(-1))
          : await fetchActivityReport(scope, tokens.at(-1), request.signal);
        if (request.signal.aborted) return;
        if (result) table.current?.scrollIntoView({ block: "start" });
        setResult({ scope, report, tokens });
      }
    } catch (ex) {
      if (!request.signal.aborted) {
        if (ex instanceof ApiError && ex.status === 403) {
          setResult(undefined);
          window.scrollTo(0, 0);
        } else if (csv || result)
          table.current?.scrollIntoView({ block: "start" });
        setError(activityErrorMessage(ex, csv));
      }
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
      userId: draft.userId?.trim().toLowerCase() || undefined,
    };
    const message = activityScopeError(scope, demo);
    if (message) return setError(message);
    void run(scope, []);
  }

  const report = result?.report;
  const today = kyivDate();
  const failure = error && (
    <div className="error-message" role="alert">
      <Icon name="AlertCircle" size={16} />
      {error}
    </div>
  );

  return (
    <div className="activity-report">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ЗВІТИ</span>
          <h1>Звіт про активність</h1>
          <p>
            Оберіть компанію або користувача. Обидва фільтри разом покажуть дії
            користувача в одній компанії.
          </p>
        </div>
      </div>
      <form
        className="panel activity-form"
        onSubmit={submit}
        autoComplete="off"
      >
        <fieldset disabled={!!busy}>
          <label className="form-field">
            <span>Компанія</span>
            <input
              list="activity-companies"
              value={draft.clientId}
              placeholder={
                companies.length ? "Назва або UUID" : "UUID компанії"
              }
              onChange={(e) => edit({ clientId: e.target.value })}
            />
            <datalist id="activity-companies">
              {companies.map((c) => (
                <option
                  key={c.id}
                  value={c.id}
                  label={String(c.legalName || c.id)}
                />
              ))}
            </datalist>
            {companyName(draft.clientId) ? (
              <small>{String(companyName(draft.clientId))}</small>
            ) : null}
          </label>
          <label className="form-field">
            <span>Користувач</span>
            <input
              list="activity-users"
              value={draft.userId}
              placeholder={users.length ? "Ім’я або UUID" : "UUID користувача"}
              onChange={(e) => edit({ userId: e.target.value })}
            />
            <datalist id="activity-users">
              {users.map((u) => (
                <option
                  key={u.id}
                  value={u.id}
                  label={String(u.name || u.id)}
                />
              ))}
            </datalist>
            {userName(draft.userId) ? (
              <small>{String(userName(draft.userId))}</small>
            ) : null}
          </label>
          <label className="form-field">
            <span>Від</span>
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
              {[7, 30, 90].map((days) => (
                <button
                  key={days}
                  type="button"
                  className="text-button"
                  onClick={() => edit(recentDates(days))}
                >
                  {days} днів
                </button>
              ))}
              <span>Київський час · до 366 днів</span>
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
        <p>
          Входи в систему видно у звіті за користувачем без фільтра компанії.
          Вибір профілю компанії рахується окремо.
        </p>
      </form>
      {!report && failure}
      {report && result && (
        <>
          <Summary report={report} />
          <section
            ref={table}
            className="panel activity-events"
            aria-busy={!!busy}
          >
            <div className="panel-heading">
              <div>
                <h2>Історія подій</h2>
                {report.events > 0 && (
                  <p>
                    Перша подія {format(report.firstOccurredAt)} · остання{" "}
                    {format(report.lastOccurredAt)}
                  </p>
                )}
                {report.events > exportLimit && (
                  <p>
                    Для експорту виберіть період із кількістю подій до 5 000.
                  </p>
                )}
              </div>
              <button
                className="button secondary"
                disabled={
                  !!busy || !report.events || report.events > exportLimit
                }
                onClick={() => void run(result.scope, [], true)}
              >
                {busy === "csv" ? (
                  <Icon name="LoaderCircle" className="spin" />
                ) : (
                  <Icon name="Download" size={16} />
                )}
                Завантажити CSV
              </button>
            </div>
            {failure}
            {!report.events ? (
              <Empty
                title="Подій за цей період немає"
                text="Уточніть фільтри або змініть період."
              />
            ) : (
              <>
                <div className="table-scroll">
                  <table aria-label="Історія подій">
                    <thead>
                      <tr>
                        <th>Час · Київ</th>
                        <th>{report.clientId ? "Користувач" : "Компанія"}</th>
                        <th>Дія</th>
                        <th>Результат</th>
                        <th>Канал</th>
                        <th>IP / пристрій</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.map((row, i) => {
                        const id = report.clientId ? row.userId : row.clientId;
                        const name = report.clientId
                          ? userName(id)
                          : companyName(id);
                        return (
                          <tr key={i}>
                            <td>
                              <time dateTime={row.occurredAt}>
                                {format(row.occurredAt)}
                              </time>
                            </td>
                            <td className="activity-identity">
                              {name ? <b>{String(name)}</b> : null}
                              <small>{id || "—"}</small>
                            </td>
                            <td>
                              <Action code={row.action} />
                            </td>
                            <td>
                              <Badge value={row.outcome} />
                            </td>
                            <td>{channels[row.channel] ?? row.channel}</td>
                            <td className="activity-identity">
                              {row.ipAddress || "—"}
                              {row.deviceId && <small>{row.deviceId}</small>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="table-footer">
                  <span aria-live="polite">
                    Сторінка {result.tokens.length + 1} · {report.rows.length}{" "}
                    із {report.events} подій
                  </span>
                  <div className="pagination">
                    <button
                      className="button secondary"
                      disabled={!!busy || !result.tokens.length}
                      onClick={() =>
                        void run(result.scope, result.tokens.slice(0, -1))
                      }
                    >
                      <Icon name="ArrowLeft" size={16} />
                      Назад
                    </button>
                    <button
                      className="button secondary"
                      disabled={!!busy || !report.nextPageToken}
                      onClick={() =>
                        report.nextPageToken &&
                        void run(result.scope, [
                          ...result.tokens,
                          report.nextPageToken,
                        ])
                      }
                    >
                      Далі
                      <Icon name="ArrowRight" size={16} />
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
