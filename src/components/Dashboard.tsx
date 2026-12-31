import { useState } from "react";
import { type Row } from "../data/resources";
import { Avatar, Badge, Empty, Icon, money } from "./ui";
import { canReadResource } from "../lib/access";

export default function Dashboard({
  records,
  session,
  navigate,
  loading,
  errors,
}: {
  records: Record<string, Row[]>;
  session: { demo: boolean; name: string; roles: string[]; grants: string[] };
  navigate: (page: string, rowId?: string) => void;
  loading: boolean;
  errors: string[];
}) {
  const [period, setPeriod] = useState(7);
  const companies = records.companies || [];
  const payments = records.payments || [];
  const users = records["customer-users"] || [];
  const integrations = records.integrations || [];
  const permitted = (id: string) =>
    canReadResource(id, session.roles, session.grants);
  const executed = payments.filter((p) => p.state === "EXECUTED");
  const pending = payments.filter((p) =>
    ["QUEUED", "IN_BANK", "READY", "OUTCOME_UNKNOWN"].includes(String(p.state)),
  );
  const total = executed
    .filter((p) => p.currency === "UAH")
    .reduce((acc, p) => {
      try {
        return acc + BigInt(String(p.amountMinor));
      } catch {
        return acc;
      }
    }, 0n);
  const date = new Intl.DateTimeFormat("uk-UA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Kyiv",
  }).format(new Date());
  const metric = (value: number, id: string) =>
    loading ? "…" : errors.includes(id) ? "—" : value.toLocaleString("uk-UA");
  const points = Array.from({ length: period }, (_, i) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - (period - 1 - i));
    const day = date.toISOString().slice(0, 10);
    return {
      label: new Intl.DateTimeFormat("uk-UA", {
        day: "2-digit",
        month: "short",
        timeZone: "Europe/Kyiv",
      }).format(date),
      value: payments.filter((p) => String(p.createdAt).slice(0, 10) === day)
        .length,
    };
  });
  const max = Math.max(1, ...points.map((p) => p.value));
  return (
    <div className="dashboard">
      <div className="page-heading dashboard-heading">
        <div>
          <span className="eyebrow">ВАШ РОБОЧИЙ ДЕНЬ</span>
          <h1>
            Вітаємо, {session.name.split(" ")[0]}
            <span className="greeting-dot">.</span>
          </h1>
          <p>Ось що відбувається у вашому робочому просторі.</p>
        </div>
        <div className="date-chip">
          <Icon name="CalendarDays" size={16} />
          {date}
        </div>
      </div>
      {errors.length > 0 && (
        <div className="inline-note">
          <Icon name="AlertCircle" size={17} />
          <span>
            Не вдалося завантажити: {errors.join(", ")}. Відкрийте розділ, щоб
            повторити запит.
          </span>
        </div>
      )}
      <div className="metrics-grid">
        {[
          {
            id: "companies",
            label: "Компанії",
            value: metric(companies.length, "Компанії"),
            detail: `${companies.filter((c) => c.state === "ACTIVE").length} активних`,
            icon: "Building2",
          },
          {
            id: "customer-users",
            label: "Користувачі",
            value: metric(users.length, "Користувачі"),
            detail: "Клієнтські профілі",
            icon: "Users",
          },
          {
            id: "payments",
            label: "Платежі",
            value: metric(payments.length, "Платежі"),
            detail: `${executed.length} виконано`,
            icon: "ArrowDownLeft",
          },
          {
            id: "payments",
            label: "В обробці",
            value: metric(pending.length, "Платежі"),
            detail: "Потребують завершення",
            icon: "Activity",
          },
        ]
          .filter((m) => permitted(m.id))
          .map((m) => (
            <button
              className="metric-card"
              key={m.label}
              onClick={() => navigate(m.id)}
            >
              <div>
                <span>{m.label}</span>
                <Icon name={m.icon} size={19} />
              </div>
              <b>{m.value}</b>
              <p>
                <span className="metric-dot" />
                {m.detail}
                <Icon name="ArrowUpRight" size={14} />
              </p>
            </button>
          ))}
      </div>
      {!session.demo && (
        <p className="data-caption">
          Показники за завантаженою сторінкою даних.
        </p>
      )}
      <div className="dashboard-middle">
        <section className="panel activity-panel">
          <div className="panel-heading">
            <div>
              <h2>Активність платежів</h2>
              <p>Кількість операцій за період</p>
            </div>
            <div className="segmented small">
              <button
                className={period === 7 ? "selected" : ""}
                onClick={() => setPeriod(7)}
              >
                7 днів
              </button>
              <button
                className={period === 30 ? "selected" : ""}
                onClick={() => setPeriod(30)}
              >
                30 днів
              </button>
            </div>
          </div>
          {permitted("payments") ? (
            <>
              <div className="chart-total">
                <b>{money(total.toString())}</b>
                <span>виконано в UAH · завантажені записи</span>
              </div>
              <div className="bar-chart">
                <div className="chart-grid">
                  <span>{max}</span>
                  <span>{Math.round(max / 2)}</span>
                  <span>0</span>
                </div>
                <div className="chart-bars">
                  {points.map((p, i) => (
                    <div
                      className={`chart-bar-column ${i === points.length - 1 ? "latest" : ""}`}
                      key={p.label}
                      title={`${p.label}: ${p.value} платежів`}
                    >
                      <div
                        className="chart-bar"
                        style={{
                          height: `${Math.max(2, (p.value / max) * 100)}%`,
                        }}
                      />
                      <span>{period === 7 || i % 5 === 0 ? p.label : ""}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <Empty
              title="Немає доступу до платежів"
              text="Показники доступні з дозволом на перегляд платежів."
              icon="LockKeyhole"
            />
          )}
        </section>
        <section className="panel quick-panel">
          <div className="panel-heading">
            <div>
              <h2>Швидкі дії</h2>
              <p>Найпотрібніше під рукою</p>
            </div>
            <Icon name="MoreHorizontal" />
          </div>
          {[
            {
              id: "companies",
              icon: "Building2",
              title: "Керування компаніями",
              text: "Клієнти та реквізити",
            },
            {
              id: "customer-users",
              icon: "Users",
              title: "Користувачі й доступ",
              text: "Профілі та повноваження",
            },
            {
              id: "onboarding",
              icon: "FileCheck2",
              title: "Підключення компанії",
              text: "Onboarding та активація",
            },
            {
              id: "audit-log",
              icon: "History",
              title: "Переглянути аудит",
              text: "Історія дій у системі",
            },
          ]
            .filter((a) => permitted(a.id))
            .map((a) => (
              <button
                className="quick-action"
                key={a.id}
                onClick={() => navigate(a.id)}
              >
                <span className="quick-icon">
                  <Icon name={a.icon} size={20} />
                </span>
                <span>
                  <b>{a.title}</b>
                  <small>{a.text}</small>
                </span>
                <Icon name="ChevronRight" size={17} />
              </button>
            ))}
        </section>
      </div>
      <div className="dashboard-bottom">
        <section className="panel recent-companies">
          <div className="panel-heading">
            <div>
              <h2>Останні компанії</h2>
              <p>Нещодавно додані корпоративні клієнти</p>
            </div>
            {permitted("companies") && (
              <button
                className="text-button"
                onClick={() => navigate("companies")}
              >
                Усі компанії
                <Icon name="ArrowRight" size={15} />
              </button>
            )}
          </div>
          {companies.length && permitted("companies") ? (
            <div className="mini-table">
              <div className="mini-table-head">
                <span>Компанія</span>
                <span>ЄДРПОУ / РНОКПП</span>
                <span>Статус</span>
                <span />
              </div>
              {companies.slice(0, 5).map((c) => (
                <button
                  className="mini-table-row"
                  key={c.id}
                  onClick={() => navigate("companies", c.id)}
                >
                  <span className="cell-identity">
                    <Avatar name={c.legalName} square />
                    <span>
                      <b>{String(c.shortName || c.legalName)}</b>
                      <small>{String(c.city || "Корпоративний клієнт")}</small>
                    </span>
                  </span>
                  <span className="mono">{String(c.identifier || "—")}</span>
                  <Badge value={c.state} />
                  <Icon name="ChevronRight" size={16} />
                </button>
              ))}
            </div>
          ) : (
            <Empty
              title={loading ? "Завантаження компаній…" : "Компаній поки немає"}
              text="Корпоративні клієнти з’являться після додавання або підключення сервісу."
              icon="Building2"
            />
          )}
        </section>
        <section className="panel recent-activity">
          <div className="panel-heading">
            <div>
              <h2>Останні події</h2>
              <p>Дії у робочому просторі</p>
            </div>
            <Icon name="History" size={19} />
          </div>
          {(records["audit-log"] || []).slice(0, 4).map((r, i) => (
            <div className="activity-row" key={r.id}>
              <span className="activity-mark">
                <Icon
                  name={
                    ["Building2", "ShieldCheck", "ArrowDownLeft", "Wallet"][i]
                  }
                  size={16}
                />
              </span>
              <div>
                <b>{String(r.action)}</b>
                <p>{String(r.resource || r.employee)}</p>
                <small>{String(r.employee || "")}</small>
              </div>
            </div>
          ))}
          {!(records["audit-log"] || []).length && (
            <Empty
              title="Події недоступні"
              text="Журнал доступний працівникам із правом перегляду аудиту."
              icon="History"
            />
          )}
          {permitted("audit-log") && (
            <button
              className="text-button activity-all"
              onClick={() => navigate("audit-log")}
            >
              Відкрити журнал
              <Icon name="ArrowRight" size={15} />
            </button>
          )}
        </section>
      </div>
      <div className="system-summary">
        <span>
          <Icon name="Plug" size={15} />
          <b>
            {integrations.filter((i) => i.status === "INTEGRATED").length}
          </b>{" "}
          бізнес-інтеграцій
        </span>
        <span>Контракти сервісів та їх конфігурація</span>
        <button
          className="text-button"
          onClick={() => navigate("integrations")}
        >
          Переглянути
          <Icon name="ArrowRight" size={14} />
        </button>
      </div>
    </div>
  );
}
