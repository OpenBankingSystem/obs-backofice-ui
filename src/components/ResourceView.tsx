import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  resources,
  statusLabels,
  type Column,
  type Field,
  type Resource,
  type Row,
} from "../data/resources";
import {
  apiRequest,
  ChangeSubmitted,
  authApi,
  backofficeApi,
  createIdempotencyKey,
} from "../lib/api";
import {
  loadResource,
  readResource,
  saveResource,
  extractRows,
} from "../lib/data-api";
import { canManageResource } from "../lib/access";
import {
  Avatar,
  Badge,
  Dialog,
  Empty,
  FormField,
  Icon,
  dateLabel,
  displayValue,
  money,
} from "./ui";
import Operations from "./Operations";
import FraudReviews from "./FraudReviews";
import CompanyWorkspace from "./CompanyWorkspace";
import MembershipPermissions from "./MembershipPermissions";
import PaymentFraudActions from "./PaymentFraudActions";
import type { SalaryProduct } from "../data/salary-products";
import {
  demoConfirmedFraudBlock,
  demoFraudBlockRow,
  reviewFromRow,
} from "../lib/payment-risk";

type Props = {
  resource: Resource;
  rows: Row[];
  onRows: (rows: Row[]) => void;
  companies: Row[];
  clientId: string;
  onClientId: (id: string) => void;
  demo: boolean;
  roles: string[];
  grants: string[];
  onNotify: (message: string) => void;
  selectedId: string | null;
  records: Record<string, Row[]>;
  onRecords: (resourceId: string, rows: Row[]) => void;
  salaryProducts: SalaryProduct[];
};
const recipients = ["incomeTax", "militaryLevy", "contribution"] as const;
const recipientNames = ["ПДФО", "Військовий збір", "ЄСВ"];
const onboardingFields: Field[] = [
  {
    key: "loginIdentifier",
    label: "Email для активації",
    type: "email",
    required: true,
  },
  { key: "firstName", label: "Ім’я користувача", required: true },
  { key: "lastName", label: "Прізвище", required: true },
  {
    key: "phoneNum",
    label: "Телефон для активації, +380…",
    required: true,
  },
  { key: "sourceSystem", label: "Система джерела", required: true },
  { key: "sourceSubjectId", label: "ID у системі джерела", required: true },
  { key: "rulesVersion", label: "Версія правил" },
];
function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Не вдалося виконати операцію.";
}
function cell(row: Row, column: Column) {
  const value = row[column.key];
  if (column.kind === "status")
    return value ? <Badge value={value} /> : <span className="muted">—</span>;
  if (column.kind === "money")
    return (
      <span className="amount">
        {money(value, String(row.currency || "UAH"))}
      </span>
    );
  if (column.kind === "date")
    return <span className="table-date">{dateLabel(value)}</span>;
  if (column.kind === "avatar")
    return (
      <span className="cell-identity">
        <Avatar name={value} square />
        <span>
          <b>{displayValue(value)}</b>
          {column.key === "legalName" && (
            <small>
              {row.kind === "SOLE_PROPRIETOR"
                ? "ФОП"
                : row.kind === "JOINT_STOCK_COMPANY"
                  ? "Акціонерне товариство"
                  : "Юридична особа"}
            </small>
          )}
        </span>
      </span>
    );
  return (
    <span className={/identifier|iban|code/.test(column.key) ? "mono" : ""}>
      {displayValue(value)}
    </span>
  );
}
function csvEscape(value: unknown) {
  const text = displayValue(value);
  return `"${(/^[=+@\-\t\r]/.test(text) ? "'" : "") + text.replace(/"/g, '""')}"`;
}

export default function ResourceView(props: Props) {
  const {
    resource,
    rows,
    onRows,
    companies,
    clientId,
    onClientId,
    demo,
    roles,
    grants,
    onNotify,
    selectedId,
    records,
    onRecords,
    salaryProducts,
  } = props;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState({ key: "", asc: true });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [nextToken, setNextToken] = useState<string | undefined>();
  const [serverNext, setServerNext] = useState(false);
  const [serverPage, setServerPage] = useState(0);
  const [tokens, setTokens] = useState<(string | undefined)[]>([undefined]);
  const [detail, setDetail] = useState<Row | null>(null);
  const [editing, setEditing] = useState(false);
  const [original, setOriginal] = useState<Row | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [action, setAction] = useState<{ state: string; title: string } | null>(
    null,
  );
  const [lookupId, setLookupId] = useState("");
  const [lookupType, setLookupType] = useState<
    "onboarding" | "company-migrations"
  >("onboarding");
  const [catalog, setCatalog] = useState<
    { featureCode: string; action: string }[]
  >([]);
  const mutation = useRef<{ payload: string; key: string } | null>(null);
  const requestVersion = useRef(0);
  const canManage = canManageResource(resource.id, roles, grants);
  const company = companies.find((c) => c.id === clientId);
  const scoped = resource.scope === "company";
  const statusKey =
    resource.columns.find(
      (c) => c.kind === "status" && ["status", "state"].includes(c.key),
    )?.key || resource.columns.find((c) => c.kind === "status")?.key;
  const scopedRows =
    demo && scoped
      ? rows.filter((r) => !r.clientId || r.clientId === clientId)
      : rows;
  const filtered = scopedRows.filter(
    (row) =>
      (!status || String(row[statusKey || "state"]) === status) &&
      resource.columns.some((c) =>
        displayValue(row[c.key])
          .toLocaleLowerCase("uk")
          .includes(search.toLocaleLowerCase("uk")),
      ),
  );
  const sorted = [...filtered].sort((a, b) =>
    sort.key
      ? displayValue(a[sort.key]).localeCompare(
          displayValue(b[sort.key]),
          "uk",
          { numeric: true },
        ) * (sort.asc ? 1 : -1)
      : 0,
  );
  const pageSize = 8;
  const visible = sorted.slice(page * pageSize, (page + 1) * pageSize);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const statuses = [
    ...new Set(
      scopedRows
        .map((r) => String(r[statusKey || "state"] || ""))
        .filter(Boolean),
    ),
  ];
  useEffect(() => {
    setPage(0);
    setSelected([]);
    setDetail(null);
    setStatus("");
    setServerPage(0);
    setTokens([undefined]);
  }, [clientId, resource.id]);
  useEffect(() => {
    setPage(0);
    setSelected([]);
  }, [search, status]);
  useEffect(() => {
    if (demo || !resource.endpoint || (scoped && !clientId)) return;
    let cancelled = false;
    setBusy(true);
    setError("");
    const request =
      resource.id === "employees" && canManage
        ? authApi.employees({ page: serverPage, size: 50 }).then((data) => ({
            rows: extractRows(data, "employees"),
            hasNext: !data.last,
            nextPageToken: undefined,
          }))
        : loadResource(resource, clientId, tokens[serverPage], serverPage);
    void request
      .then((result) => {
        if (cancelled) return;
        onRows(result.rows);
        setNextToken(result.nextPageToken);
        setServerNext(Boolean(result.hasNext));
        setPage(0);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorText(err));
          onRows([]);
        }
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [resource.id, clientId, demo, retry, serverPage]);
  useEffect(() => {
    if (selectedId && rows.some((r) => r.id === selectedId))
      void openDetail(rows.find((r) => r.id === selectedId)!);
  }, [selectedId, rows.length]);
  async function openDetail(row: Row) {
    const version = ++requestVersion.current;
    setDetail(row);
    setFormError("");
    if (demo) return;
    try {
      let current = await readResource(resource, row, clientId);
      if (resource.id === "customer-users") {
        const identity = await backofficeApi.customerIdentity(row.id);
        current = {
          ...current,
          state: identity.status.replace("IDENTITY_STATUS_", ""),
          securityVersion: identity.securityVersion,
        };
      }
      if (version === requestVersion.current) setDetail(current);
    } catch (err) {
      if (version === requestVersion.current) setFormError(errorText(err));
    }
  }
  async function edit(row: Row | null) {
    const initialValues: Record<string, unknown> = row ? { ...row } : {};
    if (row)
      for (const field of resource.fields)
        if (
          field.type === "date" &&
          typeof initialValues[field.key] === "string"
        )
          initialValues[field.key] = String(initialValues[field.key]).slice(
            0,
            10,
          );
    if (row && resource.id === "payroll")
      for (const prefix of recipients) {
        const recipient = row[`${prefix}Recipient`] as
          | Record<string, unknown>
          | undefined;
        if (recipient)
          for (const [key, value] of Object.entries(recipient))
            initialValues[
              `${prefix}Recipient${key[0].toUpperCase()}${key.slice(1)}`
            ] = value;
      }
    setOriginal(row);
    setValues(
      row
        ? initialValues
        : {
            resident: true,
            kind: "LIMITED_LIABILITY_COMPANY",
            role: resource.id === "memberships" ? "VIEWER" : "MANAGER",
            authMethod: "LOCAL",
            form: "PHYSICAL",
            effect: "BLOCK_EFFECT_DENY",
            roles: [],
            permissions: [],
            ...(resource.id === "customer-users"
              ? {
                  sourceSystem: "BACKOFFICE_UI",
                  sourceSubjectId: crypto.randomUUID(),
                }
              : {}),
          },
    );
    setFormError("");
    setEditing(true);
    mutation.current = null;
    if (resource.id === "company-roles") {
      try {
        const data = demo
          ? {
              permissions: [
                { featureCode: "PAYMENTS", action: "READ" },
                { featureCode: "PAYMENTS", action: "CREATE" },
                { featureCode: "ACCOUNTS", action: "READ" },
                { featureCode: "CORPORATE", action: "READ" },
              ],
            }
          : await apiRequest<{
              permissions: { featureCode: string; action: string }[];
            }>("/api/backoffice/v1/corporate-permissions");
        setCatalog(data.permissions || []);
      } catch (err) {
        setFormError(errorText(err));
      }
    }
  }
  function changed(row: Row) {
    const next = rows.some((r) => r.id === row.id)
      ? rows.map((r) =>
          r.id === row.id
            ? row
            : demo && resource.id === "accounts" && r.clientId === row.clientId
              ? {
                  ...r,
                  paymentLimits: row.paymentLimits,
                  policyRevision: row.policyRevision,
                }
              : r,
        )
      : [row, ...rows];
    onRows(next);
    if (detail?.id === row.id) setDetail(row);
  }
  function stableKey(payload: unknown) {
    const serialized = JSON.stringify(payload);
    if (!mutation.current || mutation.current.payload !== serialized)
      mutation.current = { payload: serialized, key: createIdempotencyKey() };
    return mutation.current.key;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      let saved: Row;
      if (demo) {
        const safe = { ...values };
        delete safe.password;
        delete safe._raw;
        saved = {
          ...safe,
          id: original?.id || `demo-${crypto.randomUUID()}`,
          clientId: scoped ? clientId : undefined,
          state: original?.state || "PENDING",
          revision: (BigInt(String(original?.revision || "0")) + 1n).toString(),
          createdAt: original?.createdAt || new Date().toISOString(),
        };
        if (resource.id === "customer-users")
          saved.name = `${values.firstName} ${values.lastName}`;
        if (resource.id === "employees") {
          saved.roles = values.role;
          saved.active = true;
        }
        if (resource.id === "memberships") {
          saved.roles = values.role;
          saved.status = original?.status || "ACTIVE";
          saved.name = String(values.userId);
        }
        if (resource.id === "company-roles")
          saved.permissionCount = (
            (values.permissions as unknown[]) || []
          ).length;
        if (resource.id === "cards") {
          saved.maskedPan = "•••• 0000";
          saved.expiry = "10/29";
          saved.state = "PENDING";
        }
        if (resource.id === "onboarding") {
          saved.company = company?.legalName;
          saved.step = "Створення профілю";
          saved.state = "IN_PROGRESS";
        }
        if (resource.id === "antifraud") {
          saved.subject = `Користувач · ${values.userId}`;
          saved.status = "ACTIVE";
        }
      } else if (resource.id === "onboarding") {
        const body = {
          loginIdentifier: values.loginIdentifier,
          sourceSystem: values.sourceSystem,
          sourceSubjectId: values.sourceSubjectId,
          personal: {
            firstName: values.firstName,
            lastName: values.lastName,
            email: values.loginIdentifier,
            phoneNum: String(values.phoneNum || "").replace(/[\s()-]/g, ""),
          },
          ...(values.rulesVersion ? { rulesVersion: values.rulesVersion } : {}),
        };
        const result = await apiRequest<Record<string, unknown>>(
          `/api/backoffice/v1/companies/${encodeURIComponent(clientId)}/onboarding`,
          { method: "POST", body, idempotencyKey: stableKey(body) },
        );
        saved = {
          ...extractRows([result], "onboarding")[0],
          company: company?.legalName || clientId,
          clientId,
        };
      } else
        saved = await saveResource(
          resource,
          values,
          original,
          clientId,
          stableKey(values),
        );
      if (demo && resource.id === "companies" && !original) {
        const defaults = resources
          .find((entry) => entry.id === "company-roles")!
          .rows.filter((role) => role.clientId === "demo-company-1");
        onRecords("company-roles", [
          ...(records["company-roles"] || []),
          ...defaults.map((role) => ({
            ...structuredClone(role),
            id: `${saved.id}:${role.name}`,
            clientId: saved.id,
          })),
        ]);
      }
      changed(saved);
      setEditing(false);
      onNotify(
        original
          ? "Зміни збережено"
          : resource.id === "cards"
            ? "Команду випуску картки прийнято"
            : "Запис створено",
      );
    } catch (err) {
      if (err instanceof ChangeSubmitted) {
        mutation.current = null;
        setEditing(false);
        onNotify(err.message);
      } else setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }
  async function changeState() {
    if (!detail || !action) return;
    setSaving(true);
    setFormError("");
    try {
      let next: Row;
      if (demo)
        next = {
          ...detail,
          state: action.state,
          revision: (BigInt(String(detail.revision || "0")) + 1n).toString(),
        };
      else if (resource.id === "companies") {
        const result = await backofficeApi.changeCompanyState(
          detail.id,
          String(detail.revision),
          action.state,
          stableKey({
            id: detail.id,
            state: action.state,
            revision: detail.revision,
          }),
        );
        next = extractRows([result], resource.id)[0];
      } else {
        const identity = await backofficeApi.customerIdentity(detail.id);
        const result = await backofficeApi.changeCustomerIdentity(
          detail.id,
          identity.securityVersion,
          `IDENTITY_STATUS_${action.state}`,
          stableKey({
            id: detail.id,
            state: action.state,
            version: identity.securityVersion,
          }),
        );
        next = {
          ...detail,
          state: result.status.replace("IDENTITY_STATUS_", ""),
        };
      }
      changed(next);
      setAction(null);
      onNotify("Стан оновлено");
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }
  function exportCsv() {
    const exportRows = selected.length
      ? sorted.filter((r) => selected.includes(r.id))
      : sorted;
    const csv =
      "\uFEFF" +
      [
        resource.columns.map((c) => csvEscape(c.label)).join(";"),
        ...exportRows.map((r) =>
          resource.columns.map((c) => csvEscape(r[c.key])).join(";"),
        ),
      ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `obs-${resource.id}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Експортовано ${exportRows.length} записів`);
  }
  async function lookup() {
    if (!lookupId.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (demo) {
        const found = rows.find((r) => r.id === lookupId.trim());
        if (found) setDetail(found);
        else setError("Процес із таким ID не знайдено.");
      } else {
        const result = await apiRequest<Record<string, unknown>>(
          `/api/backoffice/v1/${lookupType}/${encodeURIComponent(lookupId.trim())}`,
        );
        const id = String(result.onboardingId || result.migrationId);
        changed({
          ...result,
          id,
          state: String(result.state)
            .replace("ONBOARDING_STATE_", "")
            .replace("MIGRATION_STATE_", ""),
          processType: lookupType,
          company: result.legalEntityId,
          clientId: result.legalEntityId,
          step: result.lastCompletedStep,
        });
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const fields: Field[] =
    resource.id === "onboarding"
      ? onboardingFields
      : resource.id === "memberships" && original
        ? [
            ...resource.fields,
            {
              key: "status",
              label: "Статус членства",
              type: "select",
              required: true,
              options: [
                { value: "ACTIVE", label: "Активний" },
                { value: "BLOCKED", label: "Заблоковано" },
                { value: "REVOKED", label: "Відкликано" },
                { value: "DISMISSED", label: "Звільнено" },
              ],
            },
          ]
        : resource.fields;
  const immutable = (field: Field) =>
    Boolean(
      original &&
        ((resource.id === "companies" &&
          ["kind", "identifier", "providerCode", "bankClientId"].includes(
            field.key,
          )) ||
          (resource.id === "customer-users" &&
            ["sourceSystem", "sourceSubjectId"].includes(field.key)) ||
          (resource.id === "permissions" && field.key === "code") ||
          (resource.id === "memberships" && field.key === "userId") ||
          (resource.id === "company-roles" && field.key === "name") ||
          (resource.id === "employees" && field.key !== "role")),
    );
  const titleValue = detail
    ? displayValue(detail[resource.columns[0].key])
    : "";
  return (
    <div className="resource-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{resource.group}</span>
          <h1>
            {resource.title}
            <span className="heading-count">{scopedRows.length}</span>
          </h1>
          <p>{resource.description}</p>
        </div>
        <div className="heading-actions">
          <button
            className="button secondary"
            onClick={exportCsv}
            disabled={!filtered.length}
          >
            <Icon name="Download" size={16} />
            Експорт
          </button>
          {resource.createLabel && canManage && (
            <button
              className="button primary"
              onClick={() => void edit(null)}
              disabled={scoped && !clientId}
            >
              <Icon name="Plus" size={17} />
              {resource.createLabel}
            </button>
          )}
        </div>
      </div>
      {scoped && (
        <div className="company-context">
          <span className="context-icon">
            <Icon name="Building2" size={18} />
          </span>
          <label>
            <span>КОМПАНІЯ</span>
            <select
              aria-label="Оберіть компанію"
              value={clientId}
              onChange={(e) => onClientId(e.target.value)}
            >
              <option value="">Оберіть компанію</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {String(c.legalName)}
                </option>
              ))}
            </select>
          </label>
          {!demo && !companies.length && (
            <input
              className="context-manual"
              aria-label="ID компанії"
              placeholder="Введіть ID компанії"
              value={clientId}
              onChange={(e) => onClientId(e.target.value)}
            />
          )}
          {company && (
            <>
              <span className="context-separator" />
              <span className="mono">{String(company.identifier)}</span>
              <Badge value={company.state} />
            </>
          )}
        </div>
      )}
      {resource.apiNote && (
        <div className="inline-note">
          <Icon name="CircleHelp" size={17} />
          <span>{resource.apiNote}</span>
        </div>
      )}
      {resource.id === "onboarding" && (
        <div className="onboarding-lookup">
          <select
            aria-label="Тип процесу"
            value={lookupType}
            onChange={(e) => setLookupType(e.target.value as typeof lookupType)}
          >
            <option value="onboarding">Onboarding</option>
            <option value="company-migrations">Міграція компанії</option>
          </select>
          <input
            aria-label="ID процесу"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="ID процесу"
            onKeyDown={(e) => {
              if (e.key === "Enter") void lookup();
            }}
          />
          <button
            className="button secondary"
            disabled={busy || !lookupId.trim()}
            onClick={() => void lookup()}
          >
            <Icon name="Search" size={16} />
            Знайти
          </button>
        </div>
      )}
      {resource.id === "antifraud" && (
        <FraudReviews
          demo={demo}
          canManage={canManage}
          onNotify={onNotify}
          demoRecords={records["payment-reviews"] || []}
          onDemoRecords={(reviews) => onRecords("payment-reviews", reviews)}
          onPaymentChanged={(paymentId, disposition, review) => {
            const payment = (records.payments || []).find(
              (row) => row.id === paymentId,
            );
            const decision = reviewFromRow(review);
            const block =
              demo && decision
                ? demoConfirmedFraudBlock(decision, payment)
                : null;
            if (block)
              onRecords("antifraud", [
                ...(records.antifraud || []).filter(
                  (row) => row.id !== block.blockId,
                ),
                demoFraudBlockRow(block),
              ]);
            onRecords(
              "payments",
              (records.payments || []).map((row) =>
                row.id === paymentId
                  ? {
                      ...row,
                      fraudDisposition: disposition,
                      fraudReview: review,
                      ...(block ? { recipientFraudBlock: block } : {}),
                    }
                  : row,
              ),
            );
          }}
        />
      )}
      <section className="panel resource-panel">
        <div className="resource-toolbar">
          <div className="table-tabs">
            <button
              className={!status ? "active" : ""}
              onClick={() => setStatus("")}
            >
              Усі записи <span>{scopedRows.length}</span>
            </button>
            {statuses.includes("ACTIVE") && (
              <button
                className={status === "ACTIVE" ? "active" : ""}
                onClick={() => setStatus("ACTIVE")}
              >
                Активні
              </button>
            )}
            {statuses.includes("PENDING") && (
              <button
                className={status === "PENDING" ? "active" : ""}
                onClick={() => setStatus("PENDING")}
              >
                Очікують
              </button>
            )}
          </div>
          <div className="table-controls">
            <label className="table-search">
              <Icon name="Search" size={16} />
              <input
                aria-label="Пошук у таблиці"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Пошук у завантажених записах…"
              />
            </label>
            {statusKey && (
              <label className="filter-select">
                <Icon name="SlidersHorizontal" size={15} />
                <select
                  aria-label="Фільтр за статусом"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">Усі статуси</option>
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {statusLabels[s] || s}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!demo && resource.endpoint && (
              <button
                className="icon-button"
                aria-label="Оновити дані"
                onClick={() => setRetry((v) => v + 1)}
                disabled={busy}
              >
                <Icon
                  name="RefreshCw"
                  size={17}
                  className={busy ? "spin" : ""}
                />
              </button>
            )}
          </div>
        </div>
        {selected.length > 0 && (
          <div className="selection-bar">
            <span>Обрано: {selected.length}</span>
            <button className="text-button" onClick={exportCsv}>
              Експортувати обрані
              <Icon name="Download" size={14} />
            </button>
            <button className="text-button" onClick={() => setSelected([])}>
              Скасувати вибір
            </button>
          </div>
        )}
        {error ? (
          <div className="resource-error">
            <Empty
              title="Не вдалося завантажити дані"
              text={error}
              icon="AlertCircle"
            >
              <button
                className="button secondary"
                onClick={() => setRetry((v) => v + 1)}
              >
                Спробувати ще раз
              </button>
            </Empty>
          </div>
        ) : busy ? (
          <div className="table-loading">
            <Icon name="LoaderCircle" size={25} className="spin" />
            <p>Завантаження даних…</p>
          </div>
        ) : scoped && !clientId ? (
          <Empty
            title="Оберіть компанію"
            text="Дані цього розділу відображаються в контексті корпоративного клієнта."
            icon="Building2"
          />
        ) : visible.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th className="checkbox-cell">
                    <input
                      type="checkbox"
                      aria-label="Обрати всі записи на сторінці"
                      checked={visible.every((r) => selected.includes(r.id))}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [
                                ...new Set([
                                  ...selected,
                                  ...visible.map((r) => r.id),
                                ]),
                              ]
                            : selected.filter(
                                (id) => !visible.some((r) => r.id === id),
                              ),
                        )
                      }
                    />
                  </th>
                  {resource.columns.map((c) => (
                    <th key={c.key}>
                      <button
                        onClick={() =>
                          setSort({
                            key: c.key,
                            asc: sort.key === c.key ? !sort.asc : true,
                          })
                        }
                      >
                        {c.label}
                        <Icon
                          name={
                            sort.key === c.key && sort.asc
                              ? "ArrowUpRight"
                              : "ChevronDown"
                          }
                          size={12}
                        />
                      </button>
                    </th>
                  ))}
                  <th className="row-action" />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.id}
                    className={selected.includes(row.id) ? "row-selected" : ""}
                  >
                    <td className="checkbox-cell">
                      <input
                        type="checkbox"
                        aria-label={`Обрати ${displayValue(row[resource.columns[0].key])}`}
                        checked={selected.includes(row.id)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, row.id]
                              : selected.filter((id) => id !== row.id),
                          )
                        }
                      />
                    </td>
                    {resource.columns.map((c, i) => (
                      <td key={c.key}>
                        {i === 0 ? (
                          <button
                            className="table-record-link"
                            onClick={() => void openDetail(row)}
                          >
                            {cell(row, c)}
                          </button>
                        ) : (
                          cell(row, c)
                        )}
                      </td>
                    ))}
                    <td className="row-action">
                      <button
                        className="icon-button"
                        aria-label={`Відкрити ${displayValue(row[resource.columns[0].key])}`}
                        onClick={() => void openDetail(row)}
                      >
                        <Icon name="MoreHorizontal" size={19} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={
              search || status ? "Записів не знайдено" : "Записів поки немає"
            }
            text={
              search || status
                ? "Спробуйте інші умови пошуку або скиньте фільтр."
                : "Додайте перший запис або перевірте підключення відповідного сервісу."
            }
            icon={resource.icon}
          >
            {(search || status) && (
              <button
                className="button secondary"
                onClick={() => {
                  setSearch("");
                  setStatus("");
                }}
              >
                Скинути фільтри
              </button>
            )}
          </Empty>
        )}
        <div className="table-footer">
          <span>
            {sorted.length
              ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, sorted.length)} із ${sorted.length} записів`
              : "0 записів"}
            {!demo && <small> · завантажена сторінка</small>}
          </span>
          <div className="pagination">
            <button
              className="icon-button"
              aria-label="Попередня сторінка"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
            >
              <Icon name="ChevronRight" className="rotate" size={17} />
            </button>
            {Array.from({ length: pages }, (_, i) => i)
              .slice(Math.max(0, page - 2), Math.max(0, page - 2) + 5)
              .map((i) => (
                <button
                  key={i}
                  className={`page-button ${page === i ? "active" : ""}`}
                  onClick={() => setPage(i)}
                >
                  {i + 1}
                </button>
              ))}
            <button
              className="icon-button"
              aria-label="Наступна сторінка"
              disabled={page >= pages - 1}
              onClick={() => setPage((p) => p + 1)}
            >
              <Icon name="ChevronRight" size={17} />
            </button>
          </div>
          {!demo && (nextToken || serverNext || serverPage > 0) && (
            <div className="server-pagination">
              <button
                className="text-button"
                disabled={serverPage === 0 || busy}
                onClick={() => setServerPage((p) => p - 1)}
              >
                Попередній пакет
              </button>
              <button
                className="text-button"
                disabled={(!nextToken && !serverNext) || busy}
                onClick={() => {
                  setTokens((t) => {
                    const next = [...t];
                    next[serverPage + 1] = nextToken;
                    return next;
                  });
                  setServerPage((p) => p + 1);
                }}
              >
                Наступний пакет
                <Icon name="ArrowRight" size={14} />
              </button>
            </div>
          )}
        </div>
      </section>
      {!canManage && !resource.readOnly && (
        <p className="data-caption">
          <Icon name="LockKeyhole" size={13} />У вашій ролі цей розділ доступний
          для перегляду.
        </p>
      )}
      {detail && !editing && !action && (
        <Dialog
          wide
          className={resource.id === "companies" ? "company-dialog" : ""}
          title={resource.singular}
          subtitle={titleValue}
          onClose={() => {
            requestVersion.current++;
            setDetail(null);
            setFormError("");
          }}
        >
          <div className="detail-body">
            <div className="detail-identity">
              <Avatar name={detail[resource.columns[0].key]} square />
              <div>
                <h3>{titleValue}</h3>
                <span className="muted mono">{detail.id}</span>
              </div>
              {statusKey && <Badge value={detail[statusKey]} />}
            </div>
            {formError && (
              <div className="error-message" role="alert">
                {formError}
              </div>
            )}
            {resource.id === "companies" && (
              <CompanyWorkspace
                key={detail.id}
                company={detail}
                demo={demo}
                roles={roles}
                grants={grants}
                records={records}
                onRecords={onRecords}
                onNotify={onNotify}
                salaryProducts={salaryProducts}
              />
            )}
            <details
              className="record-requisites"
              open={resource.id !== "companies"}
            >
              <summary>
                {resource.id === "companies"
                  ? "Реквізити компанії"
                  : "Деталі запису"}
              </summary>
              <dl className="details-grid">
                {resource.fields
                  .filter(
                    (f) => !["password", "sourceSubjectId"].includes(f.key),
                  )
                  .map((f) => (
                    <div key={f.key}>
                      <dt>{f.label}</dt>
                      <dd>
                        {f.options?.find((o) => o.value === detail[f.key])
                          ?.label || displayValue(detail[f.key])}
                      </dd>
                    </div>
                  ))}
                {Boolean(detail.revision) && (
                  <div>
                    <dt>Версія запису</dt>
                    <dd>{String(detail.revision)}</dd>
                  </div>
                )}
              </dl>
            </details>
            {resource.id === "payments" && (
              <PaymentFraudActions
                row={detail}
                demo={demo}
                roles={roles}
                onChanged={changed}
                onNotify={onNotify}
                onDemoRecords={onRecords}
                demoReviews={records["payment-reviews"] || []}
                demoBlocks={records.antifraud || []}
              />
            )}
            {resource.id === "onboarding" &&
              canManage &&
              detail.state === "COMPLETED" &&
              detail.processType !== "company-migrations" && (
                <div className="inline-note">
                  <Icon name="KeyRound" />
                  <div>
                    <b>Ключ активації</b>
                    <span>
                      Надсилається лише клієнту, на телефон із погодженої
                      заявки.
                    </span>
                    <button
                      className="text-button"
                      disabled={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          const sent = demo
                            ? { maskedPhone: "•••4567" }
                            : await apiRequest<{ maskedPhone: string }>(
                                `/api/backoffice/v1/onboarding/${encodeURIComponent(detail.id)}/activation-delivery`,
                                {
                                  method: "POST",
                                  idempotencyKey: createIdempotencyKey(),
                                },
                              );
                          onNotify(`Ключ надіслано на ${sent.maskedPhone}`);
                        } catch (err) {
                          onNotify(errorText(err));
                        } finally {
                          setSaving(false);
                        }
                      }}
                    >
                      Надіслати ключ
                    </button>
                  </div>
                </div>
              )}
            <Operations
              resource={resource}
              row={detail}
              clientId={clientId}
              demo={demo}
              canManage={canManage}
              roles={roles}
              onChanged={changed}
              onNotify={onNotify}
            />
            {resource.id === "memberships" && (
              <MembershipPermissions
                membership={detail}
                demo={demo}
                roles={roles}
                grants={grants}
                catalog={records["company-roles"] || []}
                clientId={clientId}
              />
            )}
            {resource.id === "onboarding" &&
              canManage &&
              detail.state !== "COMPLETED" &&
              detail.processType !== "company-migrations" && (
                <button
                  className="button secondary"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const result = demo
                        ? {
                            ...detail,
                            state: "COMPLETED",
                            step: "Компанія підключена",
                          }
                        : await apiRequest<Record<string, unknown>>(
                            `/api/backoffice/v1/onboarding/${encodeURIComponent(detail.id)}/resume`,
                            { method: "POST" },
                          );
                      changed({
                        ...detail,
                        ...result,
                        state: String(result.state).replace(
                          "ONBOARDING_STATE_",
                          "",
                        ),
                        id: detail.id,
                      });
                      onNotify("Процес відновлено");
                    } catch (err) {
                      setFormError(errorText(err));
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  Відновити процес
                </button>
              )}
          </div>
          <div className="dialog-actions">
            <button
              className="button secondary"
              onClick={() => setDetail(null)}
            >
              Закрити
            </button>
            {canManage && !resource.readOnly && detail.state !== "CLOSED" && (
              <button
                className="button primary"
                onClick={() => void edit(detail)}
              >
                <Icon name="Settings2" size={16} />
                Редагувати
              </button>
            )}
            {canManage &&
              ["companies", "customer-users"].includes(resource.id) &&
              detail.state !== "CLOSED" && (
                <div className="state-action-buttons">
                  {resource.id === "companies" ? (
                    <>
                      {detail.state === "PENDING" ||
                      detail.state === "SUSPENDED" ? (
                        <button
                          className="button secondary"
                          onClick={() =>
                            setAction({
                              state: "ACTIVE",
                              title: "Активувати компанію",
                            })
                          }
                        >
                          Активувати
                        </button>
                      ) : (
                        detail.state === "ACTIVE" && (
                          <button
                            className="button secondary"
                            onClick={() =>
                              setAction({
                                state: "SUSPENDED",
                                title: "Призупинити компанію",
                              })
                            }
                          >
                            Призупинити
                          </button>
                        )
                      )}
                      <button
                        className="text-button"
                        onClick={() =>
                          setAction({
                            state: "CLOSED",
                            title: "Закрити компанію",
                          })
                        }
                      >
                        Закрити компанію
                      </button>
                    </>
                  ) : (
                    <button
                      className="button secondary"
                      onClick={() =>
                        setAction({
                          state:
                            detail.state === "BLOCKED" ? "ACTIVE" : "BLOCKED",
                          title:
                            detail.state === "BLOCKED"
                              ? "Розблокувати користувача"
                              : "Заблокувати користувача",
                        })
                      }
                    >
                      {detail.state === "BLOCKED"
                        ? "Розблокувати"
                        : "Заблокувати"}
                    </button>
                  )}
                </div>
              )}
          </div>
        </Dialog>
      )}
      {editing && (
        <Dialog
          wide
          title={
            original
              ? `Редагування: ${resource.singular.toLocaleLowerCase("uk")}`
              : resource.createLabel || `Додати: ${resource.singular}`
          }
          subtitle={
            scoped
              ? String(company?.legalName || clientId)
              : "Заповніть дані. Обов’язкові поля позначено зірочкою."
          }
          onClose={() => {
            if (!saving) setEditing(false);
          }}
        >
          <form onSubmit={save}>
            <div className="form-body">
              <div className="form-grid">
                {fields
                  .filter(
                    (field) =>
                      resource.id !== "customer-users" ||
                      !["sourceSystem", "sourceSubjectId"].includes(field.key),
                  )
                  .map((field) => (
                    <FormField
                      key={field.key}
                      field={{
                        ...field,
                        required: !immutable(field) && field.required,
                      }}
                      value={values[field.key]}
                      disabled={immutable(field) || saving}
                      onChange={(value) =>
                        setValues((prev) => ({ ...prev, [field.key]: value }))
                      }
                    />
                  ))}
              </div>
              {resource.id === "employees" && !original && (
                <p className="field-caption">
                  Для входу через email потрібен початковий пароль із 14–128
                  символів. Для AD або Entra — ID зовнішнього каталогу.
                </p>
              )}
              {resource.id === "company-roles" && (
                <section className="detail-section">
                  <h3>Дозволи ролі</h3>
                  <p className="muted">
                    Оберіть підтримувані операції для цієї компанії.
                  </p>
                  <div className="permissions-grid">
                    {catalog.map((p) => {
                      const checked = (
                        (values.permissions as {
                          featureCode: string;
                          action: string;
                        }[]) || []
                      ).some(
                        (v) =>
                          v.featureCode === p.featureCode &&
                          v.action === p.action,
                      );
                      return (
                        <label
                          className="checkbox-field"
                          key={`${p.featureCode}-${p.action}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setValues((prev) => ({
                                ...prev,
                                permissions: e.target.checked
                                  ? [
                                      ...((prev.permissions as unknown[]) ||
                                        []),
                                      p,
                                    ]
                                  : (
                                      (prev.permissions as typeof catalog) || []
                                    ).filter(
                                      (v) =>
                                        !(
                                          v.featureCode === p.featureCode &&
                                          v.action === p.action
                                        ),
                                    ),
                              }))
                            }
                          />
                          <span>
                            {p.featureCode} · {p.action}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              )}
              {resource.id === "payroll" &&
                recipients.map((prefix, i) => (
                  <section className="detail-section" key={prefix}>
                    <h3>Отримувач податку · {recipientNames[i]}</h3>
                    <div className="form-grid">
                      {[
                        {
                          key: `${prefix}RecipientName`,
                          label: "Назва отримувача",
                          required: true,
                        },
                        {
                          key: `${prefix}RecipientTaxId`,
                          label: "ЄДРПОУ",
                          required: true,
                        },
                        {
                          key: `${prefix}RecipientIban`,
                          label: "IBAN",
                          required: true,
                        },
                        {
                          key: `${prefix}RecipientBankName`,
                          label: "Назва банку",
                          required: true,
                        },
                        {
                          key: `${prefix}RecipientBudgetCode`,
                          label: "Код бюджетної класифікації",
                        },
                      ].map((field) => (
                        <FormField
                          key={field.key}
                          field={field}
                          value={values[field.key]}
                          onChange={(value) =>
                            setValues((prev) => ({
                              ...prev,
                              [field.key]: value,
                            }))
                          }
                        />
                      ))}
                    </div>
                  </section>
                ))}
              {formError && (
                <div className="error-message" role="alert">
                  <Icon name="AlertCircle" size={17} />
                  <span>{formError}</span>
                </div>
              )}
            </div>
            <div className="dialog-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Скасувати
              </button>
              <button className="button primary" disabled={saving}>
                {saving ? (
                  <Icon name="LoaderCircle" className="spin" size={17} />
                ) : (
                  <Icon name="Check" size={16} />
                )}
                {original
                  ? "Зберегти зміни"
                  : resource.id === "cards"
                    ? "Надіслати на випуск"
                    : "Створити"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {action && detail && (
        <Dialog
          title={action.title}
          onClose={() => {
            if (!saving) setAction(null);
          }}
        >
          <div className="confirm-body">
            <p>
              Ви змінюєте стан запису <b>{titleValue}</b>.
            </p>
            <p className="muted">
              {action.state === "CLOSED"
                ? "Закриття компанії остаточне. Після цього редагування та повторна активація недоступні."
                : resource.id === "customer-users"
                  ? "Зміна стану доступу відкличе поточні клієнтські сесії."
                  : "Новий стан застосовується до наступних операцій компанії."}
            </p>
            {formError && (
              <div className="error-message" role="alert">
                {formError}
              </div>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={saving}
              onClick={() => setAction(null)}
            >
              Скасувати
            </button>
            <button
              className="button primary"
              disabled={saving}
              onClick={() => void changeState()}
            >
              {saving ? "Збереження…" : action.title}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
