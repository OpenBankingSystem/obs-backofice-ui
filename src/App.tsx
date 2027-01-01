import { useEffect, useState, useRef } from "react";
import Login from "./Login";
import ResourceView from "./components/ResourceView";
import Dashboard from "./components/Dashboard";
import ActivityReport from "./components/ActivityReport";
import OperationReport from "./components/OperationReport";
import ChangeRequests from "./components/ChangeRequests";
import ReviewReport from "./components/ReviewReport";
import Acquiring from "./components/Acquiring";
import Compliance from "./components/Compliance";
import Tickets from "./components/Tickets";
import SalaryProducts from "./components/SalaryProducts";
import {
  salaryProducts as initialSalaryProducts,
  type SalaryProduct,
} from "./data/salary-products";
import { Avatar, Badge, Dialog, Empty, Icon, Logo } from "./components/ui";
import { resources, type Row } from "./data/resources";
import {
  authApi,
  backofficeApi,
  type BackofficeMe,
  type CurrentEmployee,
  type PendingChallenge,
  onSessionExpired,
} from "./lib/api";
import { canReadResource, canManageResource } from "./lib/access";
import { loadResource } from "./lib/data-api";
import { useIdleLimit } from "./lib/idle";

type Session = {
  demo: boolean;
  name: string;
  email: string;
  roles: string[];
  grants: string[];
  employeeId: string;
};
const demoSession: Session = {
  demo: true,
  name: "Олександр Мельник",
  email: "admin@example.com",
  roles: ["SUPER_ADMIN", "SECURITY"],
  grants: [],
  employeeId: "demo-employee-0",
};
const demoKey = "obs-backoffice-demo-v1";
const salaryProductsKey = "obs-backoffice-salary-products-v1";
function demoSalaryProducts(): SalaryProduct[] {
  try {
    const stored = JSON.parse(
      localStorage.getItem(salaryProductsKey) || "null",
    );
    return Array.isArray(stored)
      ? stored
      : structuredClone(initialSalaryProducts);
  } catch {
    return structuredClone(initialSalaryProducts);
  }
}
function demoRecords(): Record<string, Row[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(demoKey) || "{}");
    const data: Record<string, Row[]> = Object.fromEntries(
      Object.entries(saved).filter(([, value]) => Array.isArray(value)),
    ) as Record<string, Row[]>;
    for (const resource of resources) {
      data[resource.id] = Array.isArray(saved[resource.id])
        ? saved[resource.id]
        : structuredClone(resource.rows);
    }
    data.memberships = data.memberships.map((row) => {
      const seed = resources
        .find((r) => r.id === "memberships")!
        .rows.find((r) => r.id === row.id);
      return seed && !row.salary
        ? { ...row, salary: structuredClone(seed.salary) }
        : row;
    });
    const roleSeeds = resources.find((r) => r.id === "company-roles")!.rows;
    for (const company of data.companies) {
      if (!data["company-roles"].some((role) => role.clientId === company.id)) {
        data["company-roles"].push(
          ...structuredClone(
            roleSeeds.filter((role) => role.clientId === company.id),
          ),
        );
      }
    }
    data["company-roles"] = data["company-roles"].map((row) => {
      const seed = resources
        .find((r) => r.id === "company-roles")!
        .rows.find((r) => r.id === row.id);
      return seed &&
        Array.isArray(row.permissions) &&
        !row.permissions.length &&
        Number(row.permissionCount) > 0
        ? {
            ...row,
            permissions: structuredClone(seed.permissions),
            permissionCount: seed.permissionCount,
          }
        : row;
    });
    return data;
  } catch {
    return Object.fromEntries(
      resources.map((r) => [r.id, structuredClone(r.rows)]),
    );
  }
}
function pageFromHash() {
  const id = location.hash.replace("#/", "").split("/")[0];
  return resources.some((r) => r.id === id) || id === "settings"
    ? id
    : "dashboard";
}
export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [initialChallenge, setInitialChallenge] =
    useState<PendingChallenge | null>(null);
  const [page, setPage] = useState(pageFromHash);
  const [records, setRecords] = useState<Record<string, Row[]>>({});
  const [products, setProducts] = useState<SalaryProduct[]>([]);
  const [payrollTab, setPayrollTab] = useState<"products" | "contracts">(
    "products",
  );
  const [clientId, setClientId] = useState("");
  const [mobile, setMobile] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [endedIdle, setEndedIdle] = useState(false);
  const [dashboardErrors, setDashboardErrors] = useState<string[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const resource = resources.find((r) => r.id === page);
  const title =
    resource?.title || (page === "settings" ? "Налаштування" : "Огляд");
  function navigate(id: string, rowId?: string) {
    location.hash = `/${id}`;
    setPage(id);
    window.scrollTo(0, 0);
    setSelectedId(rowId || null);
    setMobile(false);
    setSearchOpen(false);
    setProfileOpen(false);
  }
  function notify(message: string) {
    setToast(message);
  }
  function updateRows(id: string, rows: Row[]) {
    setRecords((prev) => {
      const next = { ...prev, [id]: rows };
      if (session?.demo) localStorage.setItem(demoKey, JSON.stringify(next));
      return next;
    });
  }
  function updateProducts(next: SalaryProduct[]) {
    setProducts(next);
    if (session?.demo)
      localStorage.setItem(salaryProductsKey, JSON.stringify(next));
  }
  async function acceptLive(user: CurrentEmployee) {
    const me: BackofficeMe = await backofficeApi.me();
    setSession({
      demo: false,
      name: me.employee.displayName || user.email,
      email: user.email,
      roles: me.employee.roles,
      grants: me.permissions.map((p) => p.code),
      employeeId: user.employeeId,
    });
    setEndedIdle(false);
    setRecords({});
    setProducts([]);
    setClientId("");
    sessionStorage.removeItem("obs-demo-session");
  }
  function enterDemo() {
    const data = demoRecords();
    setRecords(data);
    setProducts(demoSalaryProducts());
    setClientId(data.companies[0]?.id || "");
    setSession(demoSession);
    sessionStorage.setItem("obs-demo-session", "1");
    navigate("dashboard");
  }
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      if (sessionStorage.getItem("obs-demo-session")) {
        if (!cancelled) {
          const data = demoRecords();
          setRecords(data);
          setProducts(demoSalaryProducts());
          setClientId(data.companies[0]?.id || "");
          setSession(demoSession);
        }
      } else {
        try {
          const user = await authApi.me();
          if (!cancelled) await acceptLive(user);
        } catch {
          try {
            const pending = await authApi.pending();
            if (!cancelled) setInitialChallenge(pending);
          } catch {
            /* No authenticated or pending session. */
          }
        }
      }
      if (!cancelled) setRestoring(false);
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(
    () =>
      onSessionExpired(() => {
        if (sessionRef.current?.demo) return;
        sessionStorage.removeItem("obs-demo-session");
        setSession(null);
        setRecords({});
        setInitialChallenge(null);
      }),
    [],
  );
  useEffect(() => {
    function onHash() {
      setPage(pageFromHash());
    }
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    }
    window.addEventListener("hashchange", onHash);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!session || session.demo) return;
    let cancelled = false;
    setDashboardLoading(true);
    const ids = [
      "companies",
      "customer-users",
      "payments",
      "integrations",
      "audit-log",
    ].filter((id) => canReadResource(id, session.roles, session.grants));
    void Promise.allSettled(
      ids.map((id) => loadResource(resources.find((r) => r.id === id)!)),
    ).then((results) => {
      if (cancelled) return;
      const failures: string[] = [];
      const values: Record<string, Row[]> = {};
      results.forEach((result, index) => {
        if (result.status === "fulfilled")
          values[ids[index]] = result.value.rows;
        else failures.push(resources.find((r) => r.id === ids[index])!.title);
      });
      setRecords((prev) => ({ ...prev, ...values }));
      setClientId((prev) => prev || values.companies?.[0]?.id || "");
      setDashboardErrors(failures);
      setDashboardLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [session]);
  function closeWorkspace() {
    sessionStorage.removeItem("obs-demo-session");
    setSession(null);
    setRecords({});
    setProfileOpen(false);
    setInitialChallenge(null);
    location.hash = "/dashboard";
  }
  // The screen is cleared even when the server does not answer: its own idle limit ends the session there.
  const secondsLeft = useIdleLimit(!!session && !session.demo, () => {
    setEndedIdle(true);
    closeWorkspace();
    void authApi.logout().catch(() => undefined);
  });
  async function logout() {
    if (!session?.demo) {
      try {
        await authApi.logout();
      } catch (error) {
        notify(
          error instanceof Error
            ? error.message
            : "Не вдалося завершити сесію на сервері.",
        );
        return;
      }
    }
    closeWorkspace();
  }
  if (restoring)
    return (
      <div className="boot">
        <Logo />
        <Icon name="LoaderCircle" className="spin" size={24} />
        <p>Відкриваємо робочий простір…</p>
      </div>
    );
  if (!session)
    return (
      <>
        {endedIdle && (
          <p className="idle-ended" role="status">
            Ви вийшли з бекофісу: 15 хвилин не було жодних дій.
          </p>
        )}
        <Login
          onDemo={enterDemo}
          onLogin={acceptLive}
          initialChallenge={initialChallenge}
        />
      </>
    );
  const allowed = resources.filter((r) =>
    canReadResource(r.id, session.roles, session.grants),
  );
  const groups = [...new Set(allowed.map((r) => r.group))];
  const pending = (records.onboarding || []).filter(
    (r) => r.state !== "COMPLETED",
  );
  const reviews = (records.payments || []).filter(
    (r) => r.state === "REJECTED",
  );
  const allSearch = allowed
    .flatMap((r) => [
      { type: "module", resource: r, row: null as Row | null, label: r.title },
      ...(records[r.id] || []).map((row) => ({
        type: "record",
        resource: r,
        row,
        label: String(row[r.columns[0].key] || row.id),
      })),
    ])
    .filter((x) =>
      x.label.toLocaleLowerCase("uk").includes(search.toLocaleLowerCase("uk")),
    )
    .slice(0, 12);
  return (
    <div className="app-shell">
      {mobile && (
        <button
          className="mobile-overlay"
          aria-label="Закрити меню"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={`sidebar ${mobile ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <Logo />
          <button
            className="icon-button sidebar-close"
            aria-label="Закрити меню"
            onClick={() => setMobile(false)}
          >
            <Icon name="X" />
          </button>
        </div>
        <div className="workspace-label">
          <span className="workspace-icon">
            <Icon name="Building2" size={17} />
          </span>
          <div>
            <b>Корпоративний банкінг</b>
            <span>Робочий простір</span>
          </div>
        </div>
        <nav aria-label="Головна навігація">
          <button
            className={`nav-item ${page === "dashboard" ? "active" : ""}`}
            onClick={() => navigate("dashboard")}
          >
            <Icon name="LayoutDashboard" />
            <span>Огляд</span>
          </button>
          {groups.map((group) => (
            <div className="nav-group" key={group}>
              <p>{group}</p>
              {allowed
                .filter((r) => r.group === group)
                .map((r) => (
                  <button
                    key={r.id}
                    className={`nav-item ${page === r.id ? "active" : ""}`}
                    onClick={() => navigate(r.id)}
                  >
                    <Icon name={r.icon} />
                    <span>{r.title}</span>
                    {r.id === "onboarding" && pending.length > 0 && (
                      <span className="nav-count">{pending.length}</span>
                    )}
                  </button>
                ))}
            </div>
          ))}
          <button
            className={`nav-item ${page === "settings" ? "active" : ""}`}
            onClick={() => navigate("settings")}
          >
            <Icon name="Settings2" />
            <span>Налаштування</span>
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setHelpOpen(true)}>
            <Icon name="CircleHelp" />
            <span>Допомога та підтримка</span>
            <Icon name="ArrowUpRight" size={15} />
          </button>
          <div className="sidebar-version">
            <span>OBS Backoffice</span>
            <span>v0.1.0</span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Відкрити меню"
              onClick={() => setMobile(true)}
            >
              <Icon name="Menu" />
            </button>
            <span>Робочий простір</span>
            <Icon name="ChevronRight" size={13} />
            <b>{title}</b>
          </div>
          <div className="topbar-actions">
            <button
              className="global-search"
              aria-label="Швидкий пошук"
              onClick={() => {
                setSearch("");
                setSearchOpen(true);
              }}
            >
              <Icon name="Search" size={16} />
              <span>Швидкий пошук</span>
              <kbd>⌘ K</kbd>
            </button>
            <span className={`environment-chip ${session.demo ? "demo" : ""}`}>
              <span />
              {session.demo ? "Демо" : "Робоче середовище"}
            </span>
            <div className="popover-anchor">
              <button
                className="icon-button notification-button"
                aria-label="Відкрити сповіщення"
                onClick={() => setNoticeOpen(!noticeOpen)}
              >
                <Icon name="Bell" size={20} />
                {pending.length + reviews.length > 0 && <i />}
              </button>
              {noticeOpen && (
                <div className="popover notifications">
                  <div className="popover-title">
                    <b>Потребує уваги</b>
                    <button
                      className="icon-button"
                      aria-label="Закрити сповіщення"
                      onClick={() => setNoticeOpen(false)}
                    >
                      <Icon name="X" size={15} />
                    </button>
                  </div>
                  {pending.length + reviews.length ? (
                    <>
                      {pending.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => {
                            navigate("onboarding");
                            setNoticeOpen(false);
                          }}
                        >
                          <Icon name="FileCheck2" />
                          <span>
                            <b>Підключення компанії</b>
                            <small>{String(r.company)}</small>
                          </span>
                          <Icon name="ChevronRight" size={14} />
                        </button>
                      ))}
                      {reviews.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => {
                            navigate("payments");
                            setNoticeOpen(false);
                          }}
                        >
                          <Icon name="AlertCircle" />
                          <span>
                            <b>Платіж відхилено</b>
                            <small>
                              {String(r.number)} · {String(r.company)}
                            </small>
                          </span>
                          <Icon name="ChevronRight" size={14} />
                        </button>
                      ))}
                    </>
                  ) : (
                    <p className="muted padded">Нових сповіщень немає.</p>
                  )}
                </div>
              )}
            </div>
            <span className="topbar-divider" />
            <div className="popover-anchor">
              <button
                className="profile-trigger"
                aria-label="Меню профілю"
                onClick={() => setProfileOpen(!profileOpen)}
              >
                <Avatar name={session.name} />
                <Icon name="ChevronDown" size={14} />
              </button>
              {profileOpen && (
                <div className="popover profile-popover">
                  <b>{session.name}</b>
                  <p>{session.email}</p>
                  <button onClick={() => navigate("settings")}>
                    <Icon name="Settings2" size={16} />
                    Налаштування профілю
                  </button>
                  <button onClick={() => void logout()}>
                    <Icon name="LogOut" size={16} />
                    Вийти
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="workspace-main">
          {session.demo && (
            <div className="demo-banner">
              <Icon name="Activity" size={15} />
              <span>
                Демонстраційний простір. Дані вигадані; зміни зберігаються лише
                в цьому браузері.
              </span>
              <button onClick={() => void logout()}>
                Перейти до входу
                <Icon name="ArrowRight" size={13} />
              </button>
            </div>
          )}
          {page === "dashboard" ? (
            <Dashboard
              records={records}
              session={session}
              navigate={navigate}
              loading={dashboardLoading}
              errors={dashboardErrors}
            />
          ) : page === "settings" ? (
            <div className="settings-page">
              <div className="page-heading">
                <div>
                  <span className="eyebrow">ОСОБИСТИЙ ПРОСТІР</span>
                  <h1>Налаштування</h1>
                  <p>Ваш профіль, безпека та параметри робочого простору.</p>
                </div>
              </div>
              <section className="panel settings-panel">
                <div className="panel-heading">
                  <h2>Профіль працівника</h2>
                  <Icon name="UserRound" />
                </div>
                <div className="settings-profile">
                  <Avatar name={session.name} />
                  <div>
                    <h3>{session.name}</h3>
                    <p>{session.email}</p>
                  </div>
                  <Badge value="ACTIVE" />
                </div>
                <dl className="details-grid">
                  <div>
                    <dt>Ролі</dt>
                    <dd>{session.roles.join(", ")}</dd>
                  </div>
                  <div>
                    <dt>Мова інтерфейсу</dt>
                    <dd>Українська</dd>
                  </div>
                  <div>
                    <dt>Часовий пояс</dt>
                    <dd>Київ · Europe/Kyiv</dd>
                  </div>
                  <div>
                    <dt>Другий фактор</dt>
                    <dd>
                      {session.demo
                        ? "Демонстраційний вхід"
                        : "TOTP підтверджено"}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="panel settings-panel">
                <div className="panel-heading">
                  <h2>Безпека сесії</h2>
                  <Icon name="ShieldCheck" />
                </div>
                <p className="muted">
                  Дозволи перевіряються сервером для кожної операції. Для
                  повторного входу використовуйте робочий обліковий запис і код
                  автентифікації.
                </p>
                <button
                  className="button secondary"
                  onClick={() => void logout()}
                >
                  <Icon name="LogOut" size={16} />
                  Завершити поточну сесію
                </button>
              </section>
              {session.demo && (
                <section className="panel settings-panel">
                  <div className="panel-heading">
                    <h2>Параметри демонстрації</h2>
                    <Icon name="SlidersHorizontal" />
                  </div>
                  <label className="form-field">
                    <span>Переглянути інтерфейс у ролі</span>
                    <select
                      value={
                        session.roles.length === 2 ? "ALL" : session.roles[0]
                      }
                      onChange={(e) => {
                        setSession({
                          ...session,
                          roles:
                            e.target.value === "ALL"
                              ? ["SUPER_ADMIN", "SECURITY"]
                              : [e.target.value],
                          grants:
                            e.target.value === "MANAGER"
                              ? [
                                  "corporate.clients.read",
                                  "corporate.clients.manage",
                                  "account.limits.read",
                                  "account.limits.manage",
                                  "payments.read",
                                  "reports.activity.read",
                                  "tickets.read",
                                  "tickets.manage",
                                ]
                              : [],
                        });
                        navigate("dashboard");
                      }}
                    >
                      <option value="ALL">
                        Адміністратор і служба безпеки
                      </option>
                      <option value="SUPER_ADMIN">Суперадміністратор</option>
                      <option value="MANAGER">Менеджер</option>
                      <option value="SECURITY">Служба безпеки</option>
                      <option value="REGULATOR">Регулятор</option>
                    </select>
                  </label>
                  <button
                    className="button secondary"
                    onClick={() => {
                      localStorage.removeItem(demoKey);
                      localStorage.removeItem(salaryProductsKey);
                      setRecords(demoRecords());
                      setProducts(demoSalaryProducts());
                      notify("Демонстраційні дані відновлено");
                    }}
                  >
                    Відновити початкові дані
                  </button>
                </section>
              )}
            </div>
          ) : page === "acquiring" &&
            canReadResource(page, session.roles, session.grants) ? (
            <Acquiring
              key={session.employeeId}
              demo={session.demo}
              canManage={canManageResource(page, session.roles, session.grants)}
            />
          ) : page === "compliance" &&
            canReadResource(page, session.roles, session.grants) ? (
            <Compliance
              key={session.employeeId}
              demo={session.demo}
              canManage={canManageResource(page, session.roles, session.grants)}
              companies={records.companies || []}
            />
          ) : page === "tickets" &&
            canReadResource(page, session.roles, session.grants) ? (
            <Tickets
              key={session.employeeId}
              demo={session.demo}
              canManage={canManageResource(page, session.roles, session.grants)}
              administrator={session.roles.some((role) =>
                ["ADMIN", "SUPER_ADMIN"].includes(role),
              )}
              canReadCompanies={canReadResource(
                "companies",
                session.roles,
                session.grants,
              )}
              canReadCustomers={canReadResource(
                "customer-users",
                session.roles,
                session.grants,
              )}
              employeeId={session.employeeId}
              employeeName={session.name}
              companies={records.companies || []}
            />
          ) : page === "change-requests" &&
            canReadResource(page, session.roles, session.grants) ? (
            <ChangeRequests
              key={session.employeeId}
              demo={session.demo}
              employeeId={session.employeeId}
              companies={records.companies || []}
              canDecide={canManageResource(page, session.roles, session.grants)}
              onNotify={notify}
            />
          ) : page === "review-report" &&
            canReadResource(page, session.roles, session.grants) ? (
            <ReviewReport
              key={session.employeeId}
              demo={session.demo}
              companies={records.companies || []}
            />
          ) : page === "operation-report" &&
            canReadResource(page, session.roles, session.grants) ? (
            <OperationReport
              key={session.employeeId}
              demo={session.demo}
              companies={records.companies || []}
            />
          ) : page === "activity-report" &&
            canReadResource(page, session.roles, session.grants) ? (
            <ActivityReport
              key={session.employeeId}
              demo={session.demo}
              companies={records.companies || []}
              users={records["customer-users"] || []}
            />
          ) : resource &&
            canReadResource(resource.id, session.roles, session.grants) ? (
            <>
              {resource.id === "payroll" && payrollTab === "products" && (
                <div className="page-heading">
                  <div>
                    <span className="eyebrow">БАНКІВСЬКІ ПРОДУКТИ</span>
                    <h1>Зарплатні проєкти</h1>
                    <p>
                      Види карток, договори й умови для всіх компаній або
                      окремого клієнта.
                    </p>
                  </div>
                </div>
              )}
              {resource.id === "payroll" && (
                <div className="tabs payroll-workspace-tabs">
                  <button
                    className={payrollTab === "products" ? "active" : ""}
                    onClick={() => setPayrollTab("products")}
                  >
                    Картки та умови договорів
                  </button>
                  <button
                    className={payrollTab === "contracts" ? "active" : ""}
                    onClick={() => setPayrollTab("contracts")}
                  >
                    Договори компаній і нарахування
                  </button>
                </div>
              )}
              {resource.id === "payroll" && payrollTab === "products" ? (
                <>
                  <div className="company-context">
                    <Icon name="Building2" />
                    <label>
                      <span>КОМПАНІЯ ДЛЯ ПЕРЕГЛЯДУ ІНДИВІДУАЛЬНИХ УМОВ</span>
                      <select
                        aria-label="Компанія для зарплатних продуктів"
                        value={clientId}
                        onChange={(event) => setClientId(event.target.value)}
                      >
                        <option value="">Оберіть компанію</option>
                        {(records.companies || []).map((company) => (
                          <option key={company.id} value={company.id}>
                            {String(company.legalName)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <SalaryProducts
                    products={products}
                    onProducts={updateProducts}
                    companies={records.companies || []}
                    clientId={clientId}
                    demo={session.demo}
                    canManage={canManageResource(
                      "payroll",
                      session.roles,
                      session.grants,
                    )}
                    onNotify={notify}
                  />
                </>
              ) : (
                <ResourceView
                  key={resource.id}
                  resource={
                    resource.id === "payroll"
                      ? {
                          ...resource,
                          title: "Договори компаній і нарахування",
                          singular: "Договір компанії",
                          description:
                            "Рахунки списання, податкові реквізити й розрахунки за договорами компаній.",
                        }
                      : resource
                  }
                  rows={records[resource.id] || []}
                  onRows={(rows) => updateRows(resource.id, rows)}
                  companies={records.companies || []}
                  clientId={clientId}
                  onClientId={setClientId}
                  demo={session.demo}
                  roles={session.roles}
                  grants={session.grants}
                  onNotify={notify}
                  selectedId={selectedId}
                  records={records}
                  onRecords={updateRows}
                  salaryProducts={products}
                />
              )}
            </>
          ) : (
            <Empty
              title="Розділ недоступний"
              text="У вашої ролі немає дозволу на перегляд цього розділу."
              icon="LockKeyhole"
            />
          )}
        </main>
        <footer className="workspace-footer">
          <span>OBS · Корпоративний бекофіс</span>
          <span>
            <Icon name="ShieldCheck" size={13} />
            {session.demo ? "Демонстраційні дані" : "Захищена сесія"}
          </span>
        </footer>
      </div>
      {searchOpen && (
        <Dialog
          title="Швидкий пошук"
          subtitle="Знайдіть розділ або запис серед завантажених даних."
          onClose={() => setSearchOpen(false)}
        >
          <div className="search-dialog-input">
            <Icon name="Search" />
            <input
              aria-label="Пошук по робочому простору"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Назва компанії, користувач або розділ…"
            />
          </div>
          <div className="search-results">
            {allSearch.length ? (
              allSearch.map((x, i) => (
                <button
                  key={`${x.resource.id}-${i}`}
                  onClick={() => navigate(x.resource.id, x.row?.id)}
                >
                  <span className="search-result-icon">
                    <Icon name={x.resource.icon} />
                  </span>
                  <span>
                    <b>{x.label}</b>
                    <small>
                      {x.type === "module" ? "Розділ" : x.resource.title}
                    </small>
                  </span>
                  <Icon name="ArrowRight" size={16} />
                </button>
              ))
            ) : (
              <Empty title="Нічого не знайдено" />
            )}
          </div>
        </Dialog>
      )}
      {helpOpen && (
        <Dialog
          title="Робота з бекофісом"
          subtitle="Коротка навігація робочим простором."
          onClose={() => setHelpOpen(false)}
        >
          <div className="help-content">
            <div>
              <Icon name="Building2" />
              <p>
                <b>Оберіть компанію</b>
                <span>
                  Рахунки, картки, корпоративні права та зарплатні проєкти
                  відкриваються в контексті компанії.
                </span>
              </p>
            </div>
            <div>
              <Icon name="Search" />
              <p>
                <b>Знайдіть потрібний запис</b>
                <span>
                  Використовуйте пошук, фільтр статусу або швидкий пошук ⌘ K.
                </span>
              </p>
            </div>
            <div>
              <Icon name="ShieldCheck" />
              <p>
                <b>Керуйте в межах своїх прав</b>
                <span>
                  Доступні дії залежать від ролі й дозволів. За додатковим
                  доступом зверніться до адміністратора банку.
                </span>
              </p>
            </div>
            <div>
              <Icon name="Plug" />
              <p>
                <b>Перевірте інтеграції</b>
                <span>
                  Каталог показує наявні контракти. Сервіси зі статусом
                  «Потрібен API» ще не мають бізнес-підключення.
                </span>
              </p>
            </div>
          </div>
        </Dialog>
      )}
      {secondsLeft !== null && (
        <div className="toast" role="alert">
          <Icon name="LockKeyhole" />
          <span>Через бездіяльність ви вийдете за {secondsLeft} с.</span>
          <button className="text-button">Залишитися</button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Icon name="CheckCircle2" size={18} />
          <span>{toast}</span>
          <button
            className="icon-button"
            aria-label="Закрити повідомлення"
            onClick={() => setToast("")}
          >
            <Icon name="X" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
