import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  resources,
  type Resource,
  type Row,
  type Field,
} from "../data/resources";
import {
  apiRequest,
  authApi,
  ChangeSubmitted,
  type EnrollmentCode,
  backofficeApi,
  createIdempotencyKey,
  type Permission,
  type EmployeePermission,
  type PaymentHistoryPage,
} from "../lib/api";
import { Badge, Empty, FormField, Icon, dateLabel, money } from "./ui";

type Props = {
  resource: Resource;
  row: Row;
  clientId: string;
  demo: boolean;
  canManage: boolean;
  roles: string[];
  onChanged: (row: Row) => void;
  onNotify: (message: string) => void;
};
const base = "/api/backoffice/v1";
const pathFor = (clientId: string) =>
  `${base}/companies/${encodeURIComponent(clientId)}`;
const messageOf = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Не вдалося виконати дію. Спробуйте ще раз.";
const longValid = (value: string, positive = false) =>
  /^\d+$/.test(value) &&
  BigInt(value) <= 9223372036854775807n &&
  (!positive || BigInt(value) > 0n);
const uuidValid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const nextRevision = (value: unknown) =>
  String(BigInt(String(value ?? "0")) + 1n);
const field = (
  key: string,
  label: string,
  type: Field["type"] = "text",
  required = false,
): Field => ({ key, label, type, required });
const choice = (
  key: string,
  label: string,
  options: Record<string, string>,
): Field => ({
  ...field(key, label, "select", true),
  options: Object.entries(options).map(([value, label]) => ({ value, label })),
});

/** Aborting reads and ignoring disposed requests keeps details correct when the selected record changes. */
function useRemote<T>(
  path: string | null,
  demo: boolean,
  initial: T,
  query?: Record<string, string | number>,
) {
  const [data, setData] = useState<T>(initial);
  const [busy, setBusy] = useState(!demo && Boolean(path));
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const initialRef = useRef(initial);
  const queryKey = JSON.stringify(query ?? {});
  useEffect(() => {
    if (demo || !path) {
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    setError("");
    apiRequest<T>(path, {
      signal: controller.signal,
      query: JSON.parse(queryKey),
    })
      .then((value) => {
        if (
          !value ||
          (Array.isArray(initialRef.current)
            ? !Array.isArray(value)
            : typeof value !== "object")
        )
          throw new Error(
            "Не вдалося прочитати дані сервера. Спробуйте оновити.",
          );
        if (!controller.signal.aborted) setData(value);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(messageOf(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [path, demo, revision, queryKey]);
  return {
    data,
    setData,
    busy,
    error,
    reload: () => setRevision((value) => value + 1),
    initial: initialRef.current,
  };
}

/** A retry of the same operation retains its key; a different payload receives a different key. */
function useAction(onNotify: Props["onNotify"]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  const running = useRef(false);
  const attempt = useRef({ payload: "", key: "" });
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function keyFor(payload: unknown) {
    const serialized = JSON.stringify(payload);
    if (attempt.current.payload !== serialized)
      attempt.current = { payload: serialized, key: createIdempotencyKey() };
    return attempt.current.key;
  }
  async function run(action: () => Promise<void>, success?: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      if (active.current) {
        attempt.current = { payload: "", key: "" };
        if (success) onNotify(success);
      }
    } catch (error) {
      if (active.current) {
        if (error instanceof ChangeSubmitted) {
          attempt.current = { payload: "", key: "" };
          onNotify(error.message);
        } else setError(messageOf(error));
      }
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }
  return { busy, error, setError, keyFor, run, active };
}

function Feedback({
  busy,
  error,
  retry,
}: {
  busy: boolean;
  error: string;
  retry?: () => void;
}) {
  return (
    <>
      {busy && (
        <p className="inline-note" role="status">
          <Icon name="LoaderCircle" size={16} /> Завантаження…
        </p>
      )}
      {error && (
        <div className="error-message" role="alert">
          {error}
          {retry && (
            <button className="text-button" onClick={retry}>
              Спробувати ще раз
            </button>
          )}
        </div>
      )}
    </>
  );
}

type PaymentLimit = {
  userId?: string | null;
  accountId?: string | null;
  currencyCode: string;
  maxAmountMinor: string;
  enabled: boolean;
};
type AccountPolicy = {
  clientId: string;
  revision: string;
  definition?: { limits: PaymentLimit[] };
  updatedAt?: string;
};
function AccountOperations(props: Props) {
  const { row, demo, canManage, onChanged, onNotify } = props;
  const clientId = String(row.clientId || props.clientId);
  const demoAccounts =
    resources
      .find((item) => item.id === "accounts")
      ?.rows.filter((item) => item.clientId === clientId) ?? [];
  const initial: AccountPolicy = {
    clientId,
    revision: String(row.policyRevision ?? "1"),
    definition: {
      limits: Array.isArray(row.paymentLimits)
        ? (row.paymentLimits as PaymentLimit[])
        : (demoAccounts.length ? demoAccounts : [row]).map((account) => ({
            accountId: account.id,
            currencyCode: String(account.currency || "UAH"),
            maxAmountMinor: "10000000",
            enabled: true,
          })),
    },
  };
  const remote = useRemote<AccountPolicy>(
    `${pathFor(clientId)}/account-policy`,
    demo,
    initial,
  );
  const action = useAction(onNotify);
  const [draft, setDraft] = useState<PaymentLimit[] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [selector, setSelector] = useState("account");
  const [target, setTarget] = useState(row.id);
  const [currency, setCurrency] = useState(String(row.currency || "UAH"));
  const [amount, setAmount] = useState("");
  const [enabled, setEnabled] = useState(true);
  const limits = draft ?? remote.data.definition?.limits ?? [];
  function startEdit(index: number) {
    const item = limits[index];
    setEditing(index);
    setSelector(item.userId ? "user" : "account");
    setTarget(String(item.userId || item.accountId || ""));
    setCurrency(item.currencyCode);
    setAmount(item.maxAmountMinor);
    setEnabled(item.enabled);
  }
  function applyLimit(event: FormEvent) {
    event.preventDefault();
    action.setError("");
    if (!target.trim() || (!demo && !uuidValid(target.trim()))) {
      action.setError(
        "Вкажіть коректний ідентифікатор рахунку або користувача.",
      );
      return;
    }
    if (!/^[A-Z]{3}$/.test(currency) || !longValid(amount)) {
      action.setError(
        "Вкажіть валюту з трьох літер і цілий невід’ємний ліміт у копійках.",
      );
      return;
    }
    if (
      limits.some(
        (item, index) =>
          index !== editing &&
          String(selector === "user" ? item.userId : item.accountId) ===
            target.trim() &&
          item.currencyCode === currency,
      )
    ) {
      action.setError(
        "Ліміт для цього об’єкта й валюти вже існує. Відредагуйте наявний.",
      );
      return;
    }
    const item: PaymentLimit = {
      ...(selector === "user"
        ? { userId: target.trim() }
        : { accountId: target.trim() }),
      currencyCode: currency,
      maxAmountMinor: amount,
      enabled,
    };
    setDraft(
      editing === null
        ? [...limits, item]
        : limits.map((limit, index) => (index === editing ? item : limit)),
    );
    setEditing(null);
    setAmount("");
  }
  async function save() {
    const body = {
      expectedRevision: remote.data.revision,
      definition: { limits },
    };
    await action.run(async () => {
      const result = demo
        ? {
            ...remote.data,
            revision: nextRevision(remote.data.revision),
            definition: { limits },
            updatedAt: new Date().toISOString(),
          }
        : await apiRequest<AccountPolicy>(
            `${pathFor(clientId)}/account-policy`,
            { method: "PUT", body, idempotencyKey: action.keyFor(body) },
          );
      if (!action.active.current) return;
      remote.setData(result);
      setDraft(null);
      onChanged({
        ...row,
        policyRevision: result.revision,
        paymentLimits: result.definition?.limits ?? [],
      });
    }, "Платіжні ліміти компанії збережено");
  }
  return (
    <section className="detail-section">
      <h3>Платіжні ліміти компанії</h3>
      <p className="inline-note">
        Максимальна сума одного платежу. Кожен ліміт діє для одного рахунку або
        одного користувача.
      </p>
      <Feedback busy={remote.busy} error={remote.error} retry={remote.reload} />
      {!remote.busy && !remote.error && (
        <>
          <div className="data-list">
            {limits.length ? (
              limits.map((limit, index) => (
                <div
                  key={`${limit.userId || limit.accountId}-${limit.currencyCode}`}
                  className="operation-list-row"
                >
                  <div>
                    <strong>
                      {money(limit.maxAmountMinor, limit.currencyCode)}
                    </strong>
                    <p className="inline-note">
                      {limit.userId ? "Користувач" : "Рахунок"} ·{" "}
                      {limit.userId || limit.accountId}
                    </p>
                    <Badge value={limit.enabled ? "ACTIVE" : "SUSPENDED"} />
                  </div>
                  {canManage && (
                    <div className="row-actions">
                      <button
                        className="text-button"
                        disabled={action.busy}
                        onClick={() => startEdit(index)}
                      >
                        Редагувати
                      </button>
                      <button
                        className="text-button"
                        disabled={action.busy}
                        onClick={() => {
                          setDraft(limits.filter((_, i) => i !== index));
                          setEditing(null);
                        }}
                      >
                        Видалити
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="inline-note">Ліміти не встановлено.</p>
            )}
          </div>
          {canManage && (
            <>
              <form onSubmit={applyLimit} className="detail-section">
                <h4>
                  {editing === null ? "Додати ліміт" : "Редагувати ліміт"}
                </h4>
                <div className="form-grid">
                  <FormField
                    field={choice("limit-selector", "Для кого", {
                      account: "Для рахунку",
                      user: "Для користувача",
                    })}
                    value={selector}
                    onChange={(v) => {
                      setSelector(String(v));
                      setTarget(v === "account" ? row.id : "");
                    }}
                    disabled={action.busy}
                  />
                  <FormField
                    field={field(
                      "limit-target",
                      selector === "user" ? "ID користувача" : "ID рахунку",
                      "text",
                      true,
                    )}
                    value={target}
                    onChange={(v) => setTarget(String(v))}
                    disabled={action.busy}
                  />
                  <FormField
                    field={field("limit-currency", "Валюта", "text", true)}
                    value={currency}
                    onChange={(v) => setCurrency(String(v).toUpperCase())}
                    disabled={action.busy}
                  />
                  <FormField
                    field={field(
                      "limit-amount",
                      "Ліміт у копійках / центах",
                      "text",
                      true,
                    )}
                    value={amount}
                    onChange={(v) => setAmount(String(v))}
                    disabled={action.busy}
                  />
                  <FormField
                    field={field("limit-enabled", "Ліміт увімкнено", "boolean")}
                    value={enabled}
                    onChange={(v) => setEnabled(Boolean(v))}
                    disabled={action.busy}
                  />
                </div>
                <div className="dialog-actions">
                  {editing !== null && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        setEditing(null);
                        setAmount("");
                      }}
                    >
                      Скасувати редагування
                    </button>
                  )}
                  <button
                    className="button secondary"
                    disabled={action.busy || limits.length >= 1000}
                  >
                    Застосувати до списку
                  </button>
                </div>
              </form>
              {draft !== null && (
                <div className="inline-note">
                  Є незбережені зміни. Збереження застосує весь список лімітів
                  компанії.
                  {limits.length === 0 && " Усі платіжні ліміти буде знято."}
                </div>
              )}
              <div className="dialog-actions">
                {draft !== null && (
                  <button
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() => {
                      setDraft(null);
                      setEditing(null);
                      setAmount("");
                    }}
                  >
                    Відкинути зміни
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={
                    action.busy ||
                    draft === null ||
                    editing !== null ||
                    Boolean(amount.trim())
                  }
                  onClick={save}
                >
                  {action.busy ? "Збереження…" : "Зберегти ліміти"}
                </button>
              </div>
            </>
          )}
          <Feedback busy={false} error={action.error} />
        </>
      )}
    </section>
  );
}

function EmployeeOperations({
  row,
  demo,
  canManage,
  roles,
  onChanged,
  onNotify,
}: Props) {
  const id = String(row.employeeId || row.id);
  const demoCatalog =
    resources
      .find((item) => item.id === "permissions")
      ?.rows.map((item) => ({
        code: String(item.code),
        audience: String(item.audience),
        description: String(item.description),
        createdAt: "",
      })) ?? [];
  const initial = (
    Array.isArray(row.permissions) ? row.permissions : demoCatalog.slice(0, 2)
  ).map((item) =>
    typeof item === "string"
      ? {
          code: item,
          description: item,
          audience: "obs-backoffice-api",
          grantedAt: "",
          grantedBy: "",
        }
      : {
          ...(item as EmployeePermission),
          grantedAt: String((item as EmployeePermission).grantedAt ?? ""),
        },
  );
  const granted = useRemote<EmployeePermission[]>(
    `${base}/employees/${encodeURIComponent(id)}/permissions`,
    demo,
    initial,
  );
  const catalog = useRemote<Permission[]>(
    `${base}/permissions`,
    demo,
    demoCatalog,
  );
  const action = useAction(onNotify);
  const [code, setCode] = useState("");
  const [confirm, setConfirm] = useState<"disable" | "mfa" | null>(null);
  const [enrollmentCode, setEnrollmentCode] = useState<EnrollmentCode | null>(
    null,
  );
  const [confirmed, setConfirmed] = useState(false);
  const canManageAuth =
    canManage && roles.some((role) => ["ADMIN", "SUPER_ADMIN"].includes(role));
  async function changePermission(code: string, grant: boolean) {
    await action.run(
      async () => {
        if (!demo) {
          if (grant) await backofficeApi.grantPermission(id, code);
          else await backofficeApi.revokePermission(id, code);
        }
        if (!action.active.current) return;
        const item = catalog.data.find((item) => item.code === code);
        const permissions = grant
          ? [
              ...granted.data.filter((item) => item.code !== code),
              {
                code,
                description: item?.description ?? code,
                audience: item?.audience ?? "obs-backoffice-api",
                grantedAt: new Date().toISOString(),
                grantedBy: "Поточний працівник",
              },
            ]
          : granted.data.filter((item) => item.code !== code);
        granted.setData(permissions);
        setCode("");
        onChanged({ ...row, permissions });
      },
      grant ? "Персональний дозвіл надано" : "Персональний дозвіл відкликано",
    );
  }
  async function issueEnrollmentCode() {
    await action.run(async () => {
      const issued = demo
        ? {
            code: "DEMO-DEMO-DEMO-DEMO",
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          }
        : await authApi.issueEnrollmentCode(id);
      if (action.active.current) setEnrollmentCode(issued);
    }, "Код реєстрації видано");
  }
  async function confirmAction() {
    if (!confirm || !confirmed) return;
    await action.run(
      async () => {
        const result = demo
          ? {
              ...row,
              ...(confirm === "disable"
                ? { active: false }
                : { mfaEnrolled: false }),
            }
          : confirm === "disable"
            ? await authApi.disableEmployee(id)
            : await authApi.resetEmployeeMfa(id);
        if (!action.active.current) return;
        onChanged({ ...row, ...result, id: row.id });
        setEnrollmentCode(null);
        setConfirm(null);
        setConfirmed(false);
      },
      confirm === "disable"
        ? "Доступ працівника вимкнено"
        : "MFA скинуто. Код для нового налаштування має видати інший адміністратор.",
    );
  }
  const available = catalog.data.filter(
    (item) => !granted.data.some((permission) => permission.code === item.code),
  );
  return (
    <>
      <section className="detail-section">
        <h3>Персональні дозволи</h3>
        <p className="inline-note">
          Ці дозволи доповнюють доступ, наданий ролями працівника.
        </p>
        <Feedback
          busy={granted.busy}
          error={granted.error}
          retry={granted.reload}
        />
        {!granted.busy && !granted.error && (
          <>
            <div className="data-list">
              {granted.data.length ? (
                granted.data.map((item) => (
                  <div className="operation-list-row" key={item.code}>
                    <div>
                      <strong>{item.description || item.code}</strong>
                      <p className="inline-note">
                        {item.code}
                        {item.grantedAt
                          ? ` · ${dateLabel(item.grantedAt)}`
                          : ""}
                      </p>
                    </div>
                    {canManage && (
                      <button
                        className="text-button"
                        disabled={action.busy}
                        onClick={() => changePermission(item.code, false)}
                      >
                        Відкликати
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p className="inline-note">Персональні дозволи відсутні.</p>
              )}
            </div>
            {canManage && (
              <>
                <Feedback
                  busy={catalog.busy}
                  error={catalog.error}
                  retry={catalog.reload}
                />
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (code) void changePermission(code, true);
                  }}
                  className="detail-section"
                >
                  <FormField
                    field={{
                      ...field(
                        "employee-permission",
                        "Надати дозвіл",
                        "select",
                        true,
                      ),
                      options: available.map((item) => ({
                        value: item.code,
                        label: item.description || item.code,
                      })),
                    }}
                    value={code}
                    onChange={(v) => setCode(String(v))}
                    disabled={
                      action.busy || catalog.busy || Boolean(catalog.error)
                    }
                  />
                  <div className="dialog-actions">
                    <button
                      className="button secondary"
                      disabled={action.busy || !code}
                    >
                      Надати дозвіл
                    </button>
                  </div>
                </form>
              </>
            )}
          </>
        )}
      </section>
      {canManageAuth && (
        <section className="detail-section">
          <h3>Безпека облікового запису</h3>
          <div className="row-actions">
            <button
              className="button secondary"
              disabled={action.busy || row.active === false}
              onClick={() => {
                setConfirm("disable");
                setConfirmed(false);
              }}
            >
              Вимкнути доступ
            </button>
            <button
              className="button secondary"
              disabled={action.busy}
              onClick={() => {
                setConfirm("mfa");
                setConfirmed(false);
              }}
            >
              Скинути MFA
            </button>
            {row.mfaEnrolled === false && row.active !== false && (
              <button
                className="button secondary"
                disabled={action.busy}
                onClick={issueEnrollmentCode}
              >
                Видати код реєстрації
              </button>
            )}
          </div>
          {enrollmentCode && (
            <div className="enrollment-box">
              <span className="field-caption">Код реєстрації MFA</span>
              <code>{enrollmentCode.code}</code>
              <p>
                Діє 24 години й один раз. Передайте його особисто працівнику, а не адміністратору, який створив обліковий
                запис. Повторно код не показується.
              </p>
            </div>
          )}
          {confirm && (
            <div className="detail-section">
              <h4>
                {confirm === "disable"
                  ? "Вимкнути доступ працівника"
                  : "Скинути підтвердження входу"}
              </h4>
              <p>
                {String(row.displayName || row.email)} ·{" "}
                {String(row.email ?? "")}
              </p>
              <p className="inline-note">
                {confirm === "disable"
                  ? "Працівник втратить доступ до бекофісу. Його активні сесії буде завершено."
                  : "Налаштований автентифікатор і активні сесії буде скинуто. При наступному вході потрібне нове налаштування MFA."}
              </p>
              <FormField
                field={field(
                  "employee-confirm",
                  "Підтверджую цю дію для вказаного працівника",
                  "boolean",
                )}
                value={confirmed}
                onChange={(v) => setConfirmed(Boolean(v))}
                disabled={action.busy}
              />
              <div className="dialog-actions">
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() => setConfirm(null)}
                >
                  Скасувати
                </button>
                <button
                  className="button primary"
                  disabled={action.busy || !confirmed}
                  onClick={confirmAction}
                >
                  {action.busy ? "Виконання…" : "Підтвердити"}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      <Feedback busy={false} error={action.error} />
    </>
  );
}

type CustomerSettings = {
  language: string;
  theme: string;
  timeZone: string;
  preferredCurrency: string;
  tableSettingsJson?: string;
  lastCompanyId?: string;
};
type SettingsView = {
  userId: string;
  settings: CustomerSettings;
  version: string;
  updatedAt?: string;
};
const editableSettings = [
  "language",
  "theme",
  "timeZone",
  "preferredCurrency",
] as const;
const languageNames: Record<string, string> = {
  uk: "Українська",
  en: "English",
};
const themeNames: Record<string, string> = {
  LIGHT: "Світла",
  DARK: "Темна",
  SYSTEM: "Як у системі",
};
function CustomerOperations({
  row,
  demo,
  canManage,
  onChanged,
  onNotify,
}: Props) {
  const endpoint = `${base}/customer-users/${encodeURIComponent(row.id)}/settings`;
  const initialSettings: CustomerSettings =
    row.settings && typeof row.settings === "object"
      ? (row.settings as CustomerSettings)
      : {
          language: "uk",
          theme: "SYSTEM",
          timeZone: "Europe/Kyiv",
          preferredCurrency: "",
          tableSettingsJson: "{}",
          lastCompanyId: "",
        };
  const remote = useRemote<SettingsView>(endpoint, demo, {
    userId: row.id,
    settings: initialSettings,
    version: String(row.version ?? "1"),
  });
  const action = useAction(onNotify);
  const [draft, setDraft] = useState<CustomerSettings | null>(null);
  const current = draft ?? remote.data.settings;
  const changedFields = editableSettings.filter(
    (key) => current?.[key] !== remote.data.settings?.[key],
  );
  function change(key: (typeof editableSettings)[number], value: unknown) {
    setDraft({ ...current, [key]: String(value) });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!current || !changedFields.length) return;
    if (!longValid(remote.data.version, true)) {
      action.setError("Оновіть налаштування користувача перед збереженням.");
      return;
    }
    if (
      current.preferredCurrency &&
      !/^[A-Z]{3}$/.test(current.preferredCurrency)
    ) {
      action.setError(
        "Вкажіть валюту з трьох літер, наприклад UAH, або залиште поле порожнім.",
      );
      return;
    }
    try {
      new Intl.DateTimeFormat("uk-UA", { timeZone: current.timeZone });
    } catch {
      action.setError("Вкажіть коректний часовий пояс, наприклад Europe/Kyiv.");
      return;
    }
    const settings = Object.fromEntries(
      changedFields.map((key) => [key, current[key]]),
    );
    const body = {
      expectedVersion: remote.data.version,
      settings,
      updateMask: changedFields.join(","),
    };
    await action.run(async () => {
      const result: SettingsView = demo
        ? {
            ...remote.data,
            settings: { ...remote.data.settings, ...settings },
            version: nextRevision(remote.data.version),
            updatedAt: new Date().toISOString(),
          }
        : await apiRequest<SettingsView>(endpoint, {
            method: "PATCH",
            body,
            idempotencyKey: action.keyFor(body),
          });
      if (!action.active.current) return;
      remote.setData(result);
      setDraft(null);
      onChanged({
        ...row,
        settings: result.settings,
        version: result.version,
        updatedAt: result.updatedAt,
      });
    }, "Налаштування користувача збережено");
  }
  return (
    <section className="detail-section">
      <h3>Налаштування користувача</h3>
      <p className="inline-note">
        Мова, вигляд і регіональні параметри клієнтського інтерфейсу.
      </p>
      <Feedback busy={remote.busy} error={remote.error} retry={remote.reload} />
      {!remote.busy &&
        !remote.error &&
        current &&
        (canManage ? (
          <form onSubmit={save}>
            <div className="form-grid">
              <FormField
                field={choice(
                  "customer-language",
                  "Мова інтерфейсу",
                  languageNames,
                )}
                value={current.language}
                onChange={(value) => change("language", value)}
                disabled={action.busy}
              />
              <FormField
                field={choice("customer-theme", "Тема інтерфейсу", themeNames)}
                value={current.theme}
                onChange={(value) => change("theme", value)}
                disabled={action.busy}
              />
              <FormField
                field={field(
                  "customer-time-zone",
                  "Часовий пояс",
                  "text",
                  true,
                )}
                value={current.timeZone}
                onChange={(value) => change("timeZone", value)}
                disabled={action.busy}
              />
              <label className="form-field">
                <span>Валюта за замовчуванням</span>
                <input
                  maxLength={3}
                  value={current.preferredCurrency ?? ""}
                  placeholder="UAH"
                  onChange={(event) =>
                    change(
                      "preferredCurrency",
                      event.target.value.toUpperCase(),
                    )
                  }
                  disabled={action.busy}
                />
              </label>
            </div>
            <p className="inline-note">
              Часовий пояс: наприклад Europe/Kyiv. Порожня валюта означає, що
              користувач обирає її сам.
            </p>
            <div className="dialog-actions">
              {draft && (
                <button
                  className="button secondary"
                  type="button"
                  disabled={action.busy}
                  onClick={() => setDraft(null)}
                >
                  Відкинути зміни
                </button>
              )}
              <button
                className="button primary"
                disabled={action.busy || changedFields.length === 0}
              >
                {action.busy ? "Збереження…" : "Зберегти налаштування"}
              </button>
            </div>
          </form>
        ) : (
          <dl className="details-grid">
            <div>
              <dt>Мова інтерфейсу</dt>
              <dd>{languageNames[current.language] || current.language}</dd>
            </div>
            <div>
              <dt>Тема інтерфейсу</dt>
              <dd>{themeNames[current.theme] || current.theme}</dd>
            </div>
            <div>
              <dt>Часовий пояс</dt>
              <dd>{current.timeZone}</dd>
            </div>
            <div>
              <dt>Валюта за замовчуванням</dt>
              <dd>{current.preferredCurrency || "Користувач обирає сам"}</dd>
            </div>
          </dl>
        ))}
      <Feedback busy={false} error={action.error} />
    </section>
  );
}

function PaymentOperations({ row, clientId, demo }: Props) {
  const [page, setPage] = useState(0);
  const ownClientId = String(row.clientId || clientId || "");
  const states = [
    "DRAFT",
    "READY",
    "AUTHORIZED",
    "QUEUED",
    "IN_BANK",
    "EXECUTED",
  ];
  const last = states.indexOf(String(row.state));
  const sequence =
    last < 0
      ? ["DRAFT", "READY", String(row.state || "UNKNOWN")]
      : states.slice(0, last + 1);
  const historyActions: Record<string, string> = {
    DRAFT: "Створення",
    READY: "Підготовка",
    AUTHORIZED: "Підписання",
    QUEUED: "Передача до банку",
    IN_BANK: "Обробка банком",
    EXECUTED: "Виконання",
    REJECTED: "Відхилення",
    FAILED: "Помилка виконання",
    CANCELLED: "Скасування",
  };
  const initial: PaymentHistoryPage = {
    events: sequence.map((toState, index) => ({
      id: `history-${index}`,
      fromState: index ? sequence[index - 1] : undefined,
      toState,
      revision: String(index + 1),
      occurredAt: String(row.createdAt ?? "2026-10-13T08:15:00Z"),
      operation: historyActions[toState] || "Зміна стану",
    })),
    page: 0,
    size: 20,
    hasNext: false,
  };
  const history = useRemote<PaymentHistoryPage>(
    `${base}/payments/${encodeURIComponent(row.id)}/history`,
    demo,
    initial,
    { clientId: ownClientId, page, size: 20 },
  );
  return (
    <section className="detail-section">
      <h3>Історія платежу</h3>
      <Feedback
        busy={history.busy}
        error={history.error}
        retry={history.reload}
      />
      {!history.busy && !history.error && (
        <>
          {history.data.events?.length ? (
            <div className="data-list">
              {history.data.events.map((event) => (
                <div className="operation-list-row" key={event.id}>
                  <div>
                    <strong>{event.operation || "Зміна стану"}</strong>
                    <p className="inline-note">
                      {dateLabel(event.occurredAt)}
                      {event.caller ? ` · ${event.caller}` : ""}
                      {event.code ? ` · ${event.code}` : ""}
                    </p>
                  </div>
                  <div className="row-actions">
                    {event.fromState && (
                      <>
                        <Badge value={event.fromState} />
                        <Icon name="ArrowRight" size={14} />
                      </>
                    )}
                    <Badge value={event.toState} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="Історія відсутня"
              text="Події з’являться після зміни стану платежу."
              icon="History"
            />
          )}
          {(page > 0 || history.data.hasNext) && (
            <div className="dialog-actions">
              <button
                className="button secondary"
                disabled={page === 0}
                onClick={() => setPage((value) => value - 1)}
              >
                Попередні
              </button>
              <span className="inline-note">Сторінка {page + 1}</span>
              <button
                className="button secondary"
                disabled={!history.data.hasNext}
                onClick={() => setPage((value) => value + 1)}
              >
                Наступні
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

type CardControls = {
  onlinePayments: boolean;
  mailPhoneOrders: boolean;
  verificationRequired: boolean;
};
type CardLimit = {
  category: string;
  period: string;
  currency: string;
  amountMinor: string;
  transactionCount?: number;
};
type Card = Row & {
  revision?: string;
  state?: string;
  controls?: CardControls;
  limits?: CardLimit[];
  pendingCommand?: string | null;
};
type CardCommand = {
  id: string;
  cardId: string;
  action: string;
  status: string;
  rejectionCode?: string;
  createdAt?: string;
  updatedAt?: string;
};
type CardAccepted = { card: Card; command: CardCommand };
const cardActions = {
  ACTIVATE: "Активувати",
  SUSPEND: "Призупинити",
  RESUME: "Відновити",
  CLOSE: "Закрити",
  REPLACE: "Замінити",
  UPDATE_CONTROLS: "Платіжні налаштування",
  UPDATE_LIMITS: "Ліміти картки",
};
const commandBadge = (status: string) =>
  ({
    SUCCEEDED: "SUCCESS",
    IN_FLIGHT: "IN_PROGRESS",
    AWAITING_BANK: "IN_BANK",
    RETRY: "Повторна спроба",
  })[status] || status;
function availableCardActions(state: unknown): Record<string, string> {
  const permitted: Record<string, string[]> = {
    ACTIVE: ["SUSPEND", "CLOSE", "REPLACE", "UPDATE_CONTROLS", "UPDATE_LIMITS"],
    SUSPENDED: [
      "RESUME",
      "CLOSE",
      "REPLACE",
      "UPDATE_CONTROLS",
      "UPDATE_LIMITS",
    ],
    INACTIVE: ["ACTIVATE", "CLOSE", "UPDATE_CONTROLS", "UPDATE_LIMITS"],
    PENDING: ["ACTIVATE", "CLOSE", "UPDATE_CONTROLS", "UPDATE_LIMITS"],
    ORDERED: [],
    CLOSED: [],
    DECLINED: [],
  };
  const actions = permitted[String(state)] ?? Object.keys(cardActions);
  return Object.fromEntries(
    actions.map((action) => [
      action,
      cardActions[action as keyof typeof cardActions],
    ]),
  );
}
function CardOperations(props: Props) {
  const { row, demo, canManage, onChanged, onNotify } = props;
  const endpoint = `${pathFor(String(row.clientId || props.clientId))}/cards/${encodeURIComponent(row.id)}`;
  const card = useRemote<Card>(endpoint, demo, row as Card);
  const action = useAction(onNotify);
  const [command, setCommand] = useState<CardCommand | null>(
    demo && row.cardCommand ? (row.cardCommand as CardCommand) : null,
  );
  const [selected, setSelected] = useState("SUSPEND");
  const [reason, setReason] = useState("");
  const [controls, setControls] = useState<CardControls>({
    onlinePayments: true,
    mailPhoneOrders: false,
    verificationRequired: true,
  });
  const [limits, setLimits] = useState<CardLimit[] | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const pendingBody = useRef<{
    action: string;
    controls?: CardControls;
    limits?: CardLimit[];
  } | null>(
    demo && row.cardMutation
      ? (row.cardMutation as {
          action: string;
          controls?: CardControls;
          limits?: CardLimit[];
        })
      : null,
  );
  const available = availableCardActions(card.data.state);
  useEffect(() => {
    if (card.data.controls) setControls(card.data.controls);
  }, [card.data.controls]);
  useEffect(() => {
    const available = availableCardActions(card.data.state);
    if (!(selected in available)) {
      setSelected(Object.keys(available)[0] ?? "");
      setAcknowledged(false);
    }
  }, [card.data.state, selected]);
  useEffect(() => {
    const pending = card.data.pendingCommand;
    if (!pending || demo || command?.id === pending) return;
    const controller = new AbortController();
    apiRequest<CardCommand>(
      `${endpoint}/commands/${encodeURIComponent(pending)}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted) setCommand(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted) action.setError(messageOf(error));
      });
    return () => controller.abort();
  }, [card.data.pendingCommand, endpoint, demo, command?.id]);
  const draftLimits = limits ?? card.data.limits ?? [];
  const isPending =
    Boolean(card.data.pendingCommand) ||
    Boolean(
      command &&
        !["COMPLETED", "SUCCEEDED", "REJECTED", "FAILED", "CANCELLED"].includes(
          command.status,
        ),
    );
  function selectAction(value: string) {
    setSelected(value);
    setAcknowledged(false);
    action.setError("");
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (isPending || !(selected in available)) return;
    if ((selected === "CLOSE" || selected === "REPLACE") && !acknowledged)
      return;
    if (
      selected === "UPDATE_LIMITS" &&
      draftLimits.some(
        (limit) =>
          !longValid(limit.amountMinor) ||
          !/^[A-Z]{3}$/.test(limit.currency) ||
          (limit.transactionCount !== undefined &&
            (!Number.isInteger(limit.transactionCount) ||
              limit.transactionCount < 0 ||
              limit.transactionCount > 2147483647)),
      )
    ) {
      action.setError(
        "Перевірте суми, валюту та кількість операцій у лімітах.",
      );
      return;
    }
    if (
      selected === "UPDATE_LIMITS" &&
      new Set(
        draftLimits.map(
          (limit) => `${limit.category}:${limit.period}:${limit.currency}`,
        ),
      ).size !== draftLimits.length
    ) {
      action.setError(
        "Для категорії, періоду й валюти можна встановити лише один ліміт.",
      );
      return;
    }
    if (!longValid(String(card.data.revision ?? ""))) {
      action.setError("Оновіть картку перед виконанням команди.");
      return;
    }
    const body = {
      expectedRevision: card.data.revision,
      action: selected,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(selected === "UPDATE_CONTROLS" ? { controls } : {}),
      ...(selected === "UPDATE_LIMITS" ? { limits: draftLimits } : {}),
    };
    await action.run(async () => {
      const result: CardAccepted = demo
        ? {
            card: {
              ...card.data,
              pendingCommand: createIdempotencyKey(),
              revision: nextRevision(card.data.revision),
            },
            command: {
              id: createIdempotencyKey(),
              cardId: row.id,
              action: selected,
              status: "PENDING",
              createdAt: new Date().toISOString(),
            },
          }
        : await apiRequest<CardAccepted>(`${endpoint}/commands`, {
            method: "POST",
            body,
            idempotencyKey: action.keyFor(body),
          });
      if (!action.active.current) return;
      if (demo) result.card.pendingCommand = result.command.id;
      pendingBody.current = body;
      card.setData(result.card);
      setCommand(result.command);
      onChanged({
        ...row,
        ...result.card,
        id: row.id,
        ...(demo ? { cardCommand: result.command, cardMutation: body } : {}),
      });
    }, "Команду прийнято. Очікуємо результат обробки банком.");
  }
  async function refresh() {
    const current =
      command ??
      (card.data.pendingCommand
        ? {
            id: card.data.pendingCommand,
            cardId: row.id,
            action: "",
            status: "QUEUED",
          }
        : null);
    if (!current) return;
    await action.run(async () => {
      let result: CardCommand;
      let updated: Card;
      if (demo) {
        result = {
          ...current,
          status: "SUCCEEDED",
          updatedAt: new Date().toISOString(),
        };
        const states: Record<string, string> = {
          ACTIVATE: "ACTIVE",
          SUSPEND: "SUSPENDED",
          RESUME: "ACTIVE",
          CLOSE: "CLOSED",
          REPLACE: "INACTIVE",
        };
        updated = {
          ...card.data,
          pendingCommand: null,
          revision: nextRevision(card.data.revision),
          ...(states[current.action] ? { state: states[current.action] } : {}),
          ...(pendingBody.current?.controls
            ? { controls: pendingBody.current.controls }
            : {}),
          ...(pendingBody.current?.limits
            ? { limits: pendingBody.current.limits }
            : {}),
        };
      } else {
        result = await apiRequest<CardCommand>(
          `${endpoint}/commands/${encodeURIComponent(current.id)}`,
        );
        updated = await apiRequest<Card>(endpoint);
      }
      if (!action.active.current) return;
      setCommand(result);
      card.setData(updated);
      onChanged({
        ...row,
        ...updated,
        id: row.id,
        ...(demo ? { cardCommand: result } : {}),
      });
    });
  }
  function updateLimit(index: number, patch: Partial<CardLimit>) {
    setLimits(
      draftLimits.map((item, i) =>
        index === i ? { ...item, ...patch } : item,
      ),
    );
  }
  return (
    <section className="detail-section">
      <h3>Керування карткою</h3>
      <Feedback busy={card.busy} error={card.error} retry={card.reload} />
      {!card.busy && !card.error && (
        <>
          <div className="row-actions">
            <Badge value={card.data.state} />
            {isPending && (
              <span className="inline-note">Є команда в обробці</span>
            )}
          </div>
          {isPending && !command && (
            <div className="dialog-actions">
              <button
                className="button secondary"
                disabled={action.busy}
                onClick={refresh}
              >
                <Icon name="RefreshCw" size={16} /> Перевірити команду
              </button>
            </div>
          )}
          {command && (
            <div className="detail-section">
              <div className="operation-list-row">
                <div>
                  <strong>
                    {cardActions[command.action as keyof typeof cardActions] ||
                      "Команда картки"}
                  </strong>
                  <p className="inline-note">
                    {["COMPLETED", "SUCCEEDED"].includes(command.status)
                      ? "Банк підтвердив виконання."
                      : ["REJECTED", "FAILED"].includes(command.status)
                        ? `Команда не виконана${command.rejectionCode ? ` · ${command.rejectionCode}` : ""}.`
                        : "Команду прийнято. Результат банку ще очікується."}
                  </p>
                  <Badge value={commandBadge(command.status)} />
                </div>
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={refresh}
                >
                  <Icon name="RefreshCw" size={16} /> Оновити статус
                </button>
              </div>
            </div>
          )}
          {canManage && Object.keys(available).length > 0 && (
            <form onSubmit={send}>
              <div className="form-grid">
                <FormField
                  field={choice("card-action", "Дія з карткою", available)}
                  value={selected}
                  onChange={(v) => selectAction(String(v))}
                  disabled={action.busy || isPending}
                />
                <label className="form-field">
                  <span>Причина / примітка</span>
                  <input
                    value={reason}
                    maxLength={128}
                    onChange={(event) => setReason(event.target.value)}
                    disabled={action.busy || isPending}
                  />
                </label>
              </div>
              {selected === "UPDATE_CONTROLS" && (
                <div className="detail-section">
                  {(
                    [
                      ["onlinePayments", "Онлайн-платежі"],
                      ["mailPhoneOrders", "Замовлення телефоном / поштою"],
                      ["verificationRequired", "Обов’язкове підтвердження"],
                    ] as const
                  ).map(([key, label]) => (
                    <FormField
                      key={key}
                      field={field(`card-control-${key}`, label, "boolean")}
                      value={controls[key]}
                      onChange={(v) =>
                        setControls({ ...controls, [key]: Boolean(v) })
                      }
                      disabled={action.busy || isPending}
                    />
                  ))}
                </div>
              )}
              {selected === "UPDATE_LIMITS" && (
                <div className="detail-section">
                  <p className="inline-note">
                    Збереження замінить весь список лімітів картки. Суми
                    вводяться в копійках або центах.
                  </p>
                  {draftLimits.map((limit, index) => (
                    <div className="detail-section" key={index}>
                      <div className="form-grid">
                        <FormField
                          field={choice(
                            `card-limit-category-${index}`,
                            "Категорія",
                            {
                              TOTAL: "Усі операції",
                              CASH_ATM: "Зняття готівки",
                              POS: "Термінали",
                              ONLINE: "Онлайн",
                              OTHER: "Інші",
                            },
                          )}
                          value={limit.category}
                          onChange={(v) =>
                            updateLimit(index, { category: String(v) })
                          }
                          disabled={action.busy || isPending}
                        />
                        <FormField
                          field={choice(
                            `card-limit-period-${index}`,
                            "Період",
                            {
                              INSTANT: "Одна операція",
                              DAY: "День",
                              WEEK: "Тиждень",
                              MONTH: "Місяць",
                              QUARTER: "Квартал",
                              YEAR: "Рік",
                            },
                          )}
                          value={limit.period}
                          onChange={(v) =>
                            updateLimit(index, { period: String(v) })
                          }
                          disabled={action.busy || isPending}
                        />
                        <FormField
                          field={field(
                            `card-limit-currency-${index}`,
                            "Валюта",
                            "text",
                            true,
                          )}
                          value={limit.currency}
                          onChange={(v) =>
                            updateLimit(index, {
                              currency: String(v).toUpperCase(),
                            })
                          }
                          disabled={action.busy || isPending}
                        />
                        <FormField
                          field={field(
                            `card-limit-amount-${index}`,
                            "Сума у копійках / центах",
                            "text",
                            true,
                          )}
                          value={limit.amountMinor}
                          onChange={(v) =>
                            updateLimit(index, { amountMinor: String(v) })
                          }
                          disabled={action.busy || isPending}
                        />
                        <label className="form-field">
                          <span>Кількість операцій (необов’язково)</span>
                          <input
                            type="number"
                            min="0"
                            max="2147483647"
                            step="1"
                            value={limit.transactionCount ?? ""}
                            onChange={(event) =>
                              updateLimit(index, {
                                transactionCount:
                                  event.target.value === ""
                                    ? undefined
                                    : Number(event.target.value),
                              })
                            }
                            disabled={action.busy || isPending}
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        className="text-button"
                        disabled={action.busy || isPending}
                        onClick={() =>
                          setLimits(draftLimits.filter((_, i) => i !== index))
                        }
                      >
                        Видалити ліміт
                      </button>
                    </div>
                  ))}
                  <button
                    className="button secondary"
                    type="button"
                    disabled={
                      action.busy || isPending || draftLimits.length >= 32
                    }
                    onClick={() =>
                      setLimits([
                        ...draftLimits,
                        {
                          category: "TOTAL",
                          period: "DAY",
                          currency: "UAH",
                          amountMinor: "1000000",
                        },
                      ])
                    }
                  >
                    <Icon name="Plus" size={16} /> Додати ліміт
                  </button>
                </div>
              )}
              {["CLOSE", "REPLACE"].includes(selected) && (
                <div className="detail-section">
                  <p className="inline-note">
                    {selected === "CLOSE"
                      ? "Картку буде закрито після підтвердження банком."
                      : "Банк розпочне заміну цієї картки."}{" "}
                    {String(row.maskedPan ?? "")} ·{" "}
                    {String(row.holderName ?? "")}
                  </p>
                  <FormField
                    field={field(
                      "card-confirm",
                      "Підтверджую дію для цієї картки",
                      "boolean",
                    )}
                    value={acknowledged}
                    onChange={(v) => setAcknowledged(Boolean(v))}
                    disabled={action.busy || isPending}
                  />
                </div>
              )}
              <div className="dialog-actions">
                <button
                  className="button primary"
                  disabled={
                    action.busy ||
                    isPending ||
                    (["CLOSE", "REPLACE"].includes(selected) && !acknowledged)
                  }
                >
                  {action.busy ? "Надсилання…" : "Надіслати команду"}
                </button>
              </div>
            </form>
          )}
        </>
      )}
      <Feedback busy={false} error={action.error} />
    </section>
  );
}

function FraudOperations({
  row,
  demo,
  canManage,
  roles,
  onChanged,
  onNotify,
}: Props) {
  const action = useAction(onNotify);
  const [caseReference, setCaseReference] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const manageable = canManage && roles.includes("SECURITY");
  if (!manageable || /LIFTED|EXPIRED|INACTIVE/.test(String(row.status)))
    return null;
  async function lift(event: FormEvent) {
    event.preventDefault();
    if (!caseReference.trim() || !acknowledged) return;
    await action.run(async () => {
      const result = demo
        ? {
            ...row,
            status: "LIFTED",
            liftedAt: new Date().toISOString(),
            liftCaseReference: caseReference.trim(),
          }
        : await backofficeApi.liftFraudBlock(
            String(row.blockId || row.id),
            caseReference.trim(),
          );
      if (action.active.current) onChanged({ ...row, ...result, id: row.id });
    }, "Блокування знято");
  }
  return (
    <section className="detail-section">
      <h3>Зняти блокування</h3>
      <p className="inline-note">
        Рішення буде записане в кейс служби безпеки.
      </p>
      <form onSubmit={lift}>
        <label className="form-field">
          <span>
            Номер кейсу <span className="required">*</span>
          </span>
          <input
            value={caseReference}
            required
            maxLength={128}
            onChange={(event) => setCaseReference(event.target.value)}
            disabled={action.busy}
          />
        </label>
        <FormField
          field={field(
            "fraud-confirm",
            `Підтверджую зняття блокування: ${String(row.subject || row.userId || row.network || "обраний об’єкт")}`,
            "boolean",
          )}
          value={acknowledged}
          onChange={(v) => setAcknowledged(Boolean(v))}
          disabled={action.busy}
        />
        <Feedback busy={false} error={action.error} />
        <div className="dialog-actions">
          <button
            className="button primary"
            disabled={action.busy || !acknowledged || !caseReference.trim()}
          >
            {action.busy ? "Виконання…" : "Зняти блокування"}
          </button>
        </div>
      </form>
    </section>
  );
}

type PayrollRecord = Row & {
  revision: string;
  details: Record<string, unknown>;
  createdAt?: string;
};
const detailsOf = (row: PayrollRecord) => row.details ?? {};
function PayrollOperations(props: Props) {
  const { row, demo, canManage, onNotify, onChanged } = props;
  const endpoint = `${pathFor(String(row.clientId || props.clientId))}/payroll/projects/${encodeURIComponent(row.id)}`;
  const [tab, setTab] = useState("employees");
  const [employeePage, setEmployeePage] = useState(0);
  const [runPage, setRunPage] = useState(0);
  const initialEmployees: PayrollRecord[] = Array.isArray(row.payrollEmployees)
    ? (row.payrollEmployees as PayrollRecord[])
    : ["Олександр Мельник", "Ірина Бондар", "Андрій Шевченко"].map(
        (name, index) => ({
          id: `payroll-employee-${index}`,
          revision: "1",
          details: {
            fullName: name,
            employeeNumber: String(100 + index),
            department: "Операційний відділ",
            active: true,
            compensation: { type: "FIXED", rateMinor: "3500000" },
            recipientIban: `UA32000000000000000000000000${index + 1}`,
          },
        }),
      );
  const initialRuns: PayrollRecord[] = Array.isArray(row.payrollRuns)
    ? (row.payrollRuns as PayrollRecord[])
    : [
        {
          id: "demo-run-1",
          revision: "1",
          details: {
            period: "2026-09",
            paymentDate: "2026-10-01",
            documentNumber: "ЗП-2026-09",
            state: "FINALIZED",
            totals: { grossMinor: "10500000", payableNetMinor: "8085000" },
          },
        },
      ];
  const employees = useRemote<PayrollRecord[]>(
    `${endpoint}/employees`,
    demo,
    initialEmployees,
    { size: 20, page: employeePage },
  );
  const runs = useRemote<PayrollRecord[]>(
    `${endpoint}/runs`,
    demo,
    initialRuns,
    { size: 20, page: runPage },
  );
  const action = useAction(onNotify);
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [period, setPeriod] = useState(demo ? "2026-10" : today.slice(0, 7));
  const [paymentDate, setPaymentDate] = useState(demo ? "2026-10-31" : today);
  const [documentNumber, setDocumentNumber] = useState("");
  const [selected, setSelected] = useState<PayrollRecord | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  async function calculate(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      action.setError("Вкажіть місяць розрахунку у форматі РРРР-ММ.");
      return;
    }
    const body = { period, paymentDate, documentNumber: documentNumber.trim() };
    if (!body.documentNumber) return;
    await action.run(async () => {
      const result = demo
        ? {
            id: createIdempotencyKey(),
            revision: "1",
            details: {
              ...body,
              state: "CALCULATED",
              totals: { grossMinor: "10500000", payableNetMinor: "8085000" },
            },
          }
        : await apiRequest<PayrollRecord>(`${endpoint}/runs`, {
            method: "POST",
            body,
            idempotencyKey: action.keyFor(body),
          });
      if (!action.active.current) return;
      const updated = [
        result,
        ...runs.data.filter((item) => item.id !== result.id),
      ];
      runs.setData(updated);
      setSelected(result);
      setAcknowledged(false);
      setDocumentNumber("");
      onChanged({ ...row, payrollRuns: updated });
    }, "Зарплатний розрахунок підготовлено");
  }
  async function finalize() {
    if (!selected || !acknowledged) return;
    if (!longValid(selected.revision, true)) {
      action.setError("Оновіть зарплатний розрахунок перед затвердженням.");
      return;
    }
    const body = { expectedRevision: selected.revision };
    await action.run(async () => {
      const result = demo
        ? {
            ...selected,
            revision: nextRevision(selected.revision),
            details: { ...selected.details, state: "FINALIZED" },
          }
        : await apiRequest<PayrollRecord>(
            `${endpoint}/runs/${encodeURIComponent(selected.id)}/finalize`,
            {
              method: "POST",
              body,
              idempotencyKey: action.keyFor({ runId: selected.id, ...body }),
            },
          );
      if (!action.active.current) return;
      const updated = runs.data.map((item) =>
        item.id === result.id ? result : item,
      );
      runs.setData(updated);
      setSelected(null);
      setAcknowledged(false);
      onChanged({ ...row, payrollRuns: updated });
    }, "Розрахунок затверджено. Виплати передано на підготовку.");
  }
  const active = tab === "employees" ? employees : runs;
  return (
    <section className="detail-section">
      <h3>Управління зарплатним проєктом</h3>
      <div
        className="tabs"
        role="tablist"
        aria-label="Дані зарплатного проєкту"
      >
        <button
          role="tab"
          aria-selected={tab === "employees"}
          className={tab === "employees" ? "active" : ""}
          onClick={() => setTab("employees")}
        >
          Працівники
        </button>
        <button
          role="tab"
          aria-selected={tab === "runs"}
          className={tab === "runs" ? "active" : ""}
          onClick={() => setTab("runs")}
        >
          Розрахунки
        </button>
      </div>
      <Feedback busy={active.busy} error={active.error} retry={active.reload} />
      {!active.busy && !active.error && (
        <>
          {active.data.length ? (
            <div className="data-list">
              {active.data.map((item) => {
                const details = detailsOf(item);
                const compensation = details.compensation as
                  | { rateMinor?: string }
                  | undefined;
                const totals = details.totals as
                  | { payableNetMinor?: string; grossMinor?: string }
                  | undefined;
                return (
                  <div className="operation-list-row" key={item.id}>
                    <div>
                      <strong>
                        {String(
                          tab === "employees"
                            ? details.fullName || "Працівник"
                            : details.documentNumber ||
                                details.period ||
                                "Розрахунок",
                        )}
                      </strong>
                      <p className="inline-note">
                        {tab === "employees"
                          ? `Табельний № ${details.employeeNumber || "—"} · ${details.department || "—"}`
                          : `${details.period || "—"} · Виплата ${dateLabel(details.paymentDate)}`}
                      </p>
                      {tab === "employees" ? (
                        <>
                          <span>{money(compensation?.rateMinor ?? "0")}</span>
                          <p className="inline-note">
                            {String(details.recipientIban || "")}
                          </p>
                          <Badge
                            value={details.active ? "ACTIVE" : "SUSPENDED"}
                          />
                        </>
                      ) : (
                        <>
                          <span>
                            До виплати: {money(totals?.payableNetMinor ?? "0")}
                          </span>
                          <Badge value={details.state} />
                        </>
                      )}
                    </div>
                    {tab === "runs" &&
                      canManage &&
                      details.state === "CALCULATED" && (
                        <button
                          className="button secondary"
                          disabled={action.busy}
                          onClick={() => {
                            setSelected(item);
                            setAcknowledged(false);
                          }}
                        >
                          Затвердити
                        </button>
                      )}
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              title={
                tab === "employees"
                  ? "У проєкті ще немає працівників"
                  : "Розрахунків ще немає"
              }
              text={
                tab === "employees"
                  ? "Додайте працівників у зарплатній системі."
                  : "Підготуйте перший зарплатний розрахунок."
              }
              icon="Banknote"
            />
          )}
          {(tab === "employees" ? employeePage : runPage) > 0 ||
          active.data.length === 20 ? (
            <div className="dialog-actions">
              <button
                className="button secondary"
                disabled={(tab === "employees" ? employeePage : runPage) === 0}
                onClick={() =>
                  tab === "employees"
                    ? setEmployeePage((value) => value - 1)
                    : setRunPage((value) => value - 1)
                }
              >
                Попередні
              </button>
              <button
                className="button secondary"
                disabled={active.data.length < 20}
                onClick={() =>
                  tab === "employees"
                    ? setEmployeePage((value) => value + 1)
                    : setRunPage((value) => value + 1)
                }
              >
                Наступні
              </button>
            </div>
          ) : null}
        </>
      )}
      {tab === "runs" && canManage && !runs.busy && !runs.error && (
        <>
          <form className="detail-section" onSubmit={calculate}>
            <h4>Підготувати розрахунок</h4>
            <div className="form-grid">
              <label className="form-field">
                <span>
                  Місяць <span className="required">*</span>
                </span>
                <input
                  type="month"
                  required
                  value={period}
                  onChange={(event) => setPeriod(event.target.value)}
                  disabled={action.busy}
                />
              </label>
              <FormField
                field={field(
                  "payroll-payment-date",
                  "Дата виплати",
                  "date",
                  true,
                )}
                value={paymentDate}
                onChange={(v) => setPaymentDate(String(v))}
                disabled={action.busy}
              />
              <label className="form-field">
                <span>
                  Номер документа <span className="required">*</span>
                </span>
                <input
                  required
                  maxLength={64}
                  value={documentNumber}
                  onChange={(event) => setDocumentNumber(event.target.value)}
                  disabled={action.busy}
                />
              </label>
            </div>
            <p className="inline-note">
              Розрахунок охопить працівників проєкту за обраний місяць.
            </p>
            <div className="dialog-actions">
              <button className="button primary" disabled={action.busy}>
                {action.busy ? "Розрахунок…" : "Розрахувати"}
              </button>
            </div>
          </form>
          {selected && selected.details.state === "CALCULATED" && (
            <div className="detail-section">
              <h4>Затвердити розрахунок</h4>
              <p>
                {String(selected.details.documentNumber)} ·{" "}
                {String(selected.details.period)} ·{" "}
                {dateLabel(selected.details.paymentDate)}
              </p>
              <p className="inline-note">
                Після затвердження будуть підготовлені зарплатні та податкові
                виплати.
              </p>
              <FormField
                field={field(
                  "payroll-confirm",
                  "Підтверджую затвердження цього розрахунку",
                  "boolean",
                )}
                value={acknowledged}
                onChange={(v) => setAcknowledged(Boolean(v))}
                disabled={action.busy}
              />
              <div className="dialog-actions">
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() => setSelected(null)}
                >
                  Скасувати
                </button>
                <button
                  className="button primary"
                  disabled={action.busy || !acknowledged}
                  onClick={finalize}
                >
                  Затвердити розрахунок
                </button>
              </div>
            </div>
          )}
        </>
      )}
      <Feedback busy={false} error={action.error} />
    </section>
  );
}

export default function Operations(props: Props) {
  const Component = {
    accounts: AccountOperations,
    employees: EmployeeOperations,
    "customer-users": CustomerOperations,
    payments: PaymentOperations,
    cards: CardOperations,
    antifraud: FraudOperations,
    payroll: PayrollOperations,
  }[props.resource.id];
  return Component ? (
    <Component
      key={`${props.resource.id}-${props.row.id}-${props.demo}`}
      {...props}
    />
  ) : null;
}
