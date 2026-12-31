import { useEffect, useRef, useState, type FormEvent } from "react";
import { resources, type Field, type Row } from "../data/resources";
import {
  productsForCompany,
  type SalaryProduct,
} from "../data/salary-products";
import { ApiError,
  ChangeSubmitted, apiRequest, createIdempotencyKey } from "../lib/api";
import { canManageResource, canReadResource } from "../lib/access";
import { loadResource, readResource, saveResource } from "../lib/data-api";
import {
  companyPermissionRows,
  membershipCompanyId,
  membershipRoles,
  membershipUserId,
  payrollEmployeePayload,
  payrollEmployeeSalary,
  salaryLabel,
  type SalaryArrangement,
} from "../lib/company-access";
import SignatureMatrixCard from "./SignatureMatrixCard";
import {
  Avatar,
  Badge,
  Empty,
  FormField,
  Icon,
  dateLabel,
  displayValue,
} from "./ui";

type Props = {
  company: Row;
  demo: boolean;
  roles: string[];
  grants: string[];
  records: Record<string, Row[]>;
  onRecords: (resourceId: string, rows: Row[]) => void;
  onNotify: (message: string) => void;
  salaryProducts: SalaryProduct[];
};
const resource = (id: string) => resources.find((entry) => entry.id === id)!;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => String(value ?? "");
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Не вдалося виконати дію.";
const personalFields: Field[] = [
  { key: "firstName", label: "Ім’я", required: true },
  { key: "lastName", label: "Прізвище", required: true },
  { key: "middleName", label: "По батькові" },
  { key: "email", label: "Email", type: "email", required: true },
  { key: "phoneNum", label: "Телефон" },
];
const field = (
  key: string,
  label: string,
  type: Field["type"] = "text",
  required = true,
): Field => ({ key, label, type, required });
const emptySalary = (): SalaryArrangement => ({
  mode: "NONE",
  recipientIban: "",
  bankName: "",
  taxId: "",
  employeeNumber: "",
  hiredDate: "",
  rate: "",
  compensationType: "FIXED",
  contributionCategory: "STANDARD",
  primaryEmployment: false,
  fullMonthOrAllScheduledDays: false,
  minimumContributionEligible: false,
});

type PendingPayroll = {
  clientId: string;
  projectId: string;
  body: Record<string, unknown>;
  key: string;
  salary: SalaryArrangement;
  user: Row;
  membership: Row;
};
async function payrollPages(path: string, signal?: AbortSignal): Promise<Row[]> {
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (let page = 0; ; page++) {
    const batch = await apiRequest<Row[]>(path, { query: { size: 100, page }, signal });
    if (!Array.isArray(batch)) throw new Error("API повернув некоректний перелік зарплатних записів.");
    for (const row of batch) {
      if (!row.id || seen.has(row.id)) throw new Error("API повторив зарплатний запис. Оновіть дані.");
      seen.add(row.id);
      rows.push(row);
    }
    if (batch.length < 100) return rows;
  }
}
function containsPayrollBody(actual: unknown, expected: unknown): boolean {
  if (expected && typeof expected === "object" && !Array.isArray(expected))
    return Object.entries(expected).every(([key, value]) => containsPayrollBody(object(actual)[key], value));
  return actual === expected;
}

/** A company keeps employee membership, company permissions and salary enrollment
 * together without confusing a client user with a backoffice administrator. */
export default function CompanyWorkspace(props: Props) {
  const {
    company,
    demo,
    roles,
    grants,
    records,
    onRecords,
    onNotify,
    salaryProducts,
  } = props;
  const clientId = company.id;
  const readable = canReadResource("memberships", roles, grants);
  const readableUsers = canReadResource("customer-users", roles, grants);
  const readableRoles = canReadResource("company-roles", roles, grants);
  const readablePayroll = canReadResource("payroll", roles, grants);
  const manageable = canManageResource("memberships", roles, grants);
  const createUsers = canManageResource("customer-users", roles, grants);
  const managePayroll = canManageResource("payroll", roles, grants);
  const [members, setMembers] = useState<Row[]>([]);
  const [catalog, setCatalog] = useState<Row[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Row>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [profileError, setProfileError] = useState("");
  const [roleError, setRoleError] = useState("");
  const [rolesBusy, setRolesBusy] = useState(!demo && readableRoles);
  const [reload, setReload] = useState(0);
  const [page, setPage] = useState(0);
  const [tokens, setTokens] = useState<string[]>([""]);
  const [nextToken, setNextToken] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);
  const [tab, setTab] = useState<"employees" | "permissions">("employees");
  const [adding, setAdding] = useState(false);
  const [userMode, setUserMode] = useState<"existing" | "new">("existing");
  const [userId, setUserId] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [availableUsers, setAvailableUsers] = useState<Row[]>([]);
  const [usersNext, setUsersNext] = useState("");
  const [usersBusy, setUsersBusy] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [role, setRole] = useState("");
  const [position, setPosition] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [salary, setSalary] = useState<SalaryArrangement>(emptySalary);
  const [projects, setProjects] = useState<Row[]>([]);
  const [projectsError, setProjectsError] = useState("");
  const [payrollEmployees, setPayrollEmployees] = useState<{ clientId: string; rows: Row[] }>({ clientId: "", rows: [] });
  const [payrollReadError, setPayrollReadError] = useState<{ clientId: string; message: string }>({ clientId: "", message: "" });
  const [payrollReading, setPayrollReading] = useState(false);
  const [payrollRetry, setPayrollRetry] = useState(false);
  const pendingPayroll = useRef<PendingPayroll | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [savedMembership, setSavedMembership] = useState<Row | null>(null);
  const [createdUser, setCreatedUser] = useState<Row | null>(null);
  const keys = useRef(new Map<string, string>());
  const running = useRef(false);
  const active = useRef(true);
  const currentRecords = useRef(records);
  currentRecords.current = records;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const memberships = demo
    ? (records.memberships ?? []).filter(
        (member) => membershipCompanyId(member) === clientId,
      )
    : members;
  const companyRoles = demo
    ? (records["company-roles"] ?? []).filter(
        (entry) =>
          text(entry.clientId || object(entry._raw).legalEntityId) === clientId,
      )
    : catalog;
  const users = demo ? (records["customer-users"] ?? []) : availableUsers;
  const byUser = (id: string) =>
    demo
      ? users.find((entry) => entry.id === id)
      : profiles[id] || users.find((entry) => entry.id === id);
  const employeeName = (membership: Row) => {
    const user = byUser(membershipUserId(membership));
    return (
      text(user?.name) ||
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
      text(membership.name) ||
      membershipUserId(membership)
    );
  };
  const applicableProducts = productsForCompany(salaryProducts, clientId);
  const chosenProduct = applicableProducts.find(
    (entry) => entry.id === salary.productId,
  );
  const payrollProjects = demo
    ? (records.payroll ?? []).filter(
        (entry) => text(entry.clientId) === clientId,
      )
    : projects;
  const matchingMembers = memberships.filter((member) =>
    [
      employeeName(member),
      member.positionDisplayName,
      ...membershipRoles(member),
    ]
      .join(" ")
      .toLocaleLowerCase("uk")
      .includes(search.toLocaleLowerCase("uk")),
  );
  const selectedUser = createdUser || byUser(userId);
  const selectedEmployeeUser = selected && byUser(membershipUserId(selected));
  const permissionRows = selected
    ? companyPermissionRows(selected, companyRoles)
    : [];
  const employeeSalary = (member: Row) => {
    if (member.salary) return object(member.salary);
    if (!readablePayroll) return {};
    const enrollment = (records["payroll-employees"] || []).find(
      (entry) =>
        text(entry.clientId) === clientId &&
        text(entry.userId || object(entry.details).userId) ===
          membershipUserId(member),
    );
    if (enrollment?.salary) return object(enrollment.salary);
    const persisted = payrollEmployees.clientId === clientId
      ? payrollEmployees.rows.find((entry) => text(entry.userId || object(entry.details).userId) === membershipUserId(member))
      : undefined;
    return persisted ? payrollEmployeeSalary(persisted) : {};
  };
  const selectedSalary = selected ? employeeSalary(selected) : {};
  const selectedProduct = salaryProducts.find(
    (entry) => entry.id === selectedSalary.productId,
  );

  useEffect(() => {
    setPayrollEmployees({ clientId, rows: [] });
    setPayrollReadError({ clientId, message: "" });
    setPayrollReading(false);
    if (demo || !readablePayroll) return;
    const controller = new AbortController();
    setPayrollReading(true);
    void (async () => {
      const base = `/api/backoffice/v1/companies/${encodeURIComponent(clientId)}/payroll/projects`;
      const companyProjects = await payrollPages(base, controller.signal);
      const all: Row[] = [];
      for (const project of companyProjects) {
        const employees = await payrollPages(`${base}/${encodeURIComponent(project.id)}/employees`, controller.signal);
        all.push(...employees.map((entry) => ({ ...entry, projectId: project.id, clientId })));
      }
      if (!controller.signal.aborted) setPayrollEmployees({ clientId, rows: all });
    })().catch((failure) => {
      if (!controller.signal.aborted) setPayrollReadError({ clientId, message: messageOf(failure) });
    }).finally(() => {
      if (!controller.signal.aborted) setPayrollReading(false);
    });
    return () => controller.abort();
  }, [clientId, demo, readablePayroll, reload]);

  useEffect(() => {
    if (demo || !readable) return;
    let cancelled = false;
    setBusy(true);
    setError("");
    setProfileError("");
    void loadResource(resource("memberships"), clientId, tokens[page])
      .then(async (result) => {
        if (cancelled) return;
        setMembers(result.rows);
        setNextToken(result.nextPageToken || "");
        if (!readableUsers) return;
        const ids = [
          ...new Set(result.rows.map(membershipUserId).filter(Boolean)),
        ];
        const loaded: Record<string, Row> = {};
        let cursor = 0;
        let failed = false;
        await Promise.all(
          Array.from({ length: Math.min(4, ids.length) }, async () => {
            while (cursor < ids.length && !cancelled) {
              const id = ids[cursor++];
              try {
                loaded[id] = await readResource(resource("customer-users"), {
                  id,
                });
              } catch {
                failed = true;
              }
            }
          }),
        );
        if (!cancelled) {
          setProfiles((previous) => ({ ...previous, ...loaded }));
          if (failed)
            setProfileError(
              "Частину профілів не вдалося прочитати. Для них показано ID користувача.",
            );
        }
      })
      .catch((failure) => {
        if (!cancelled) setError(messageOf(failure));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, demo, readable, readableUsers, page, reload]);

  useEffect(() => {
    if (demo || !readableRoles) return;
    let cancelled = false;
    setRoleError("");
    setCatalog([]);
    setRolesBusy(true);
    void (async () => {
      const all: Row[] = [];
      const seen = new Set<string>();
      let token = "";
      do {
        if (seen.has(token))
          throw new Error(
            "Не вдалося прочитати наступну сторінку корпоративних ролей.",
          );
        seen.add(token);
        const result = await loadResource(
          resource("company-roles"),
          clientId,
          token,
        );
        all.push(...result.rows);
        token = result.nextPageToken || "";
      } while (token && !cancelled);
      if (!cancelled) setCatalog(all);
    })()
      .catch((failure) => {
        if (!cancelled) setRoleError(messageOf(failure));
      })
      .finally(() => {
        if (!cancelled) setRolesBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, demo, readableRoles, reload]);

  useEffect(() => {
    if (demo || !adding || !readableUsers) return;
    let cancelled = false;
    setUsersBusy(true);
    setUsersError("");
    void loadResource(resource("customer-users"))
      .then((result) => {
        if (!cancelled) {
          setAvailableUsers(result.rows);
          setUsersNext(result.nextPageToken || "");
        }
      })
      .catch((failure) => {
        if (!cancelled) setUsersError(messageOf(failure));
      })
      .finally(() => {
        if (!cancelled) setUsersBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [adding, demo, readableUsers]);

  useEffect(() => {
    if (demo || !adding || !readablePayroll) return;
    let cancelled = false;
    setProjectsError("");
    void (async () => {
      const all: Row[] = [];
      let projectPage = 0;
      let hasNext = true;
      while (hasNext && !cancelled) {
        const result = await loadResource(
          resource("payroll"),
          clientId,
          "",
          projectPage++,
        );
        all.push(...result.rows);
        hasNext = Boolean(result.hasNext);
      }
      if (!cancelled) setProjects(all);
    })().catch((failure) => {
      if (!cancelled) setProjectsError(messageOf(failure));
    });
    return () => {
      cancelled = true;
    };
  }, [adding, demo, readablePayroll, clientId]);

  function keyFor(action: string, payload: unknown) {
    const fingerprint = `${action}:${JSON.stringify(payload)}`;
    if (!keys.current.has(fingerprint))
      keys.current.set(fingerprint, createIdempotencyKey());
    return keys.current.get(fingerprint)!;
  }
  function upsert(resourceId: string, row: Row) {
    const updated = [
      row,
      ...(currentRecords.current[resourceId] || []).filter(
        (entry) => entry.id !== row.id,
      ),
    ];
    currentRecords.current = {
      ...currentRecords.current,
      [resourceId]: updated,
    };
    onRecords(resourceId, updated);
  }
  function startAdd() {
    if (pendingPayroll.current?.clientId === clientId) {
      const pending = pendingPayroll.current;
      setAdding(true);
      setSalary(pending.salary);
      setSavedMembership(pending.membership);
      setCreatedUser(pending.user);
      setUserId(pending.user.id);
      setPayrollRetry(true);
      setFormError("Результат зарплатного запиту ще не підтверджено. Повторіть його з тими самими реквізитами; спочатку перевіримо, чи запис уже збережено.");
      return;
    }
    setAdding(true);
    setSelected(null);
    setTab("employees");
    setUserMode("existing");
    setUserId("");
    setUserSearch("");
    setRole("");
    setPosition("");
    setValidUntil("");
    setSalary(emptySalary());
    setFormError("");
    setSavedMembership(null);
    setCreatedUser(null);
    setPayrollRetry(false);
    setDraft({
      sourceSystem: "BACKOFFICE_UI",
      sourceSubjectId: createIdempotencyKey(),
    });
    keys.current.clear();
  }
  async function loadMoreUsers() {
    if (usersBusy || !usersNext) return;
    setUsersBusy(true);
    setUsersError("");
    try {
      const result = await loadResource(
        resource("customer-users"),
        undefined,
        usersNext,
      );
      if (active.current) {
        setAvailableUsers((previous) => [
          ...previous,
          ...result.rows.filter(
            (row) => !previous.some((entry) => entry.id === row.id),
          ),
        ]);
        setUsersNext(result.nextPageToken || "");
      }
    } catch (failure) {
      if (active.current) setUsersError(messageOf(failure));
    } finally {
      if (active.current) setUsersBusy(false);
    }
  }
  function salaryField(
    key: keyof SalaryArrangement,
    label: string,
    type: Field["type"] = "text",
    required = true,
  ) {
    return (
      <FormField
        key={key}
        field={field(`company-salary-${key}`, label, type, required)}
        value={salary[key]}
        disabled={saving || payrollRetry}
        onChange={(value) =>
          setSalary((previous) => ({ ...previous, [key]: value }))
        }
      />
    );
  }

  async function bindEmployee(event: FormEvent) {
    event.preventDefault();
    const retry = pendingPayroll.current?.clientId === clientId ? pendingPayroll.current : null;
    const submittedForm = new FormData(event.currentTarget as HTMLFormElement);
    const submittedSalary: SalaryArrangement = retry?.salary || {
      ...salary,
      hiredDate: String(submittedForm.get("company-salary-hiredDate") ?? salary.hiredDate ?? ""),
    };
    const submittedValidUntil = String(submittedForm.get("company-member-valid-until") ?? validUntil);
    if (running.current || !manageable) return;
    setFormError("");
    if (
      !savedMembership &&
      !companyRoles.some((entry) => text(entry.name || entry.id) === role)
    ) {
      setFormError("Оберіть роль із переліку ролей цієї компанії.");
      return;
    }
    if (!savedMembership && userMode === "existing" && !selectedUser) {
      setFormError("Оберіть користувача зі списку.");
      return;
    }
    if (!savedMembership && userMode === "existing" && selectedUser) {
      const existing = memberships.find((entry) => membershipUserId(entry) === selectedUser.id);
      if (existing) {
        setSelected(existing);
        setTab("permissions");
        setAdding(false);
        onNotify("Користувач уже має доступ до цієї компанії. Відкрито його картку.");
        return;
      }
    }
    if (!demo && submittedSalary.mode === "PROJECT") {
      setFormError(
        "Каталог видів карток і договорів ще не має API підключення. Зарплатний продукт можна обрати в деморежимі. Для реальної виплати на інший банк оберіть відповідний спосіб та наявний проєкт виплат.",
      );
      return;
    }
    if (
      submittedSalary.mode === "PROJECT" &&
      !applicableProducts.some((entry) => entry.id === submittedSalary.productId)
    ) {
      setFormError("Оберіть зарплатний продукт, доступний цій компанії.");
      return;
    }
    if (submittedSalary.mode !== "NONE" && !demo) {
      if (!managePayroll) {
        setFormError(
          "Для налаштування зарплатних виплат потрібен доступ до керування зарплатою.",
        );
        return;
      }
      if (!retry && !payrollProjects.some((entry) => entry.id === submittedSalary.projectId)) {
        setFormError(
          "Оберіть наявний зарплатний проєкт компанії. Спочатку створіть його в розділі «Зарплатні проєкти».",
        );
        return;
      }
    }
    const pendingUser = selectedUser || {
      ...draft,
      id: "pending",
      name: [draft.firstName, draft.lastName, draft.middleName]
        .filter(Boolean)
        .join(" "),
    };
    try {
      // Validate every salary field before creating a user or membership.
      if (submittedSalary.mode !== "NONE")
        payrollEmployeePayload(submittedSalary, pendingUser, position, "validated");
    } catch (failure) {
      setFormError(messageOf(failure));
      return;
    }
    running.current = true;
    setSaving(true);
    const capturedSalary: SalaryArrangement =
      submittedSalary.mode === "NONE"
        ? { mode: "NONE" }
        : {
            ...submittedSalary,
            recipientIban: text(submittedSalary.recipientIban)
              .replace(/\s/g, "")
              .toUpperCase(),
            bankName: submittedSalary.bankName?.trim(),
          };
    let membership = retry?.membership || savedMembership;
    let user = retry?.user || selectedUser;
    try {
      if (!user) {
        if (!createUsers)
          throw new Error("Немає доступу до створення користувачів.");
        user = demo
          ? {
              ...draft,
              id: `demo-user-${createIdempotencyKey()}`,
              name: [draft.firstName, draft.lastName, draft.middleName]
                .filter(Boolean)
                .join(" "),
              state: "ACTIVE",
              version: "1",
              createdAt: new Date().toISOString(),
            }
          : await saveResource(
              resource("customer-users"),
              draft,
              null,
              "",
              keyFor("user", draft),
            );
        upsert("customer-users", user);
        if (!active.current) return;
        setCreatedUser(user);
        setUserId(user.id);
        setProfiles((previous) => ({ ...previous, [user!.id]: user! }));
      }
      if (!membership) {
        const values = {
          userId: user.id,
          roles: [role],
          positionDisplayName: position,
          validUntil: submittedValidUntil,
        };
        membership = demo
          ? {
              id: `demo-member-${createIdempotencyKey()}`,
              ...values,
              name: user.name,
              clientId,
              role,
              status: "ACTIVE",
              revision: "1",
              createdAt: new Date().toISOString(),
              policy: {
                roles: [role],
                overrides: [],
                positionDisplayName: position,
                ...(submittedValidUntil ? { validUntil: submittedValidUntil } : {}),
              },
              salary: capturedSalary,
            }
          : await saveResource(
              resource("memberships"),
              values,
              null,
              clientId,
              keyFor("membership", values),
            );
        upsert("memberships", membership);
        if (!active.current) return;
        setSavedMembership(membership);
        if (!demo)
          setMembers((previous) => [
            membership!,
            ...previous.filter((entry) => entry.id !== membership!.id),
          ]);
      }
      if (submittedSalary.mode !== "NONE") {
        const body = payrollEmployeePayload(
          submittedSalary,
          user,
          position,
          `membership:${membership.id}`,
        );
        let payrollEmployee: Row;
        if (demo) {
          payrollEmployee = {
              id: `demo-payroll-employee-${createIdempotencyKey()}`,
              clientId,
              projectId: submittedSalary.projectId || "",
              userId: user.id,
              revision: "1",
              details: body,
              salary: capturedSalary,
              membershipId: membership.id,
            };
        } else {
          const attempt = retry || {
            clientId,
            projectId: submittedSalary.projectId!,
            body,
            key: keyFor("payroll", { projectId: submittedSalary.projectId, body }),
            salary: capturedSalary,
            user,
            membership,
          };
          pendingPayroll.current = attempt;
          setPayrollRetry(true);
          const path = `/api/backoffice/v1/companies/${encodeURIComponent(clientId)}/payroll/projects/${encodeURIComponent(attempt.projectId)}/employees`;
          const existing = retry && readablePayroll
            ? (await payrollPages(path)).find((entry) => object(entry.details).externalReference === attempt.body.externalReference)
            : undefined;
          if (!active.current) return;
          if (existing && !containsPayrollBody(existing.details, attempt.body))
            throw new Error("Зарплатний запис уже існує з іншими реквізитами. Перевірте його в проєкті виплат; повторне створення зупинено.");
          if (existing) payrollEmployee = existing;
          else {
            try {
              payrollEmployee = await apiRequest<Row>(path, {
                method: "POST",
                body: attempt.body,
                idempotencyKey: attempt.key,
              });
            } catch (failure) {
              if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && failure.status !== 401) {
                pendingPayroll.current = null;
                if (active.current) setPayrollRetry(false);
              }
              throw failure;
            }
          }
          pendingPayroll.current = null;
          setPayrollRetry(false);
        }
        upsert("payroll-employees", {
          ...payrollEmployee,
          clientId,
          userId: user.id,
          salary: capturedSalary,
        });
        if (demo && submittedSalary.projectId) {
          const project = currentRecords.current.payroll?.find(
            (entry) =>
              entry.id === submittedSalary.projectId && entry.clientId === clientId,
          );
          if (project)
            upsert("payroll", {
              ...project,
              payrollEmployees: [
                payrollEmployee,
                ...(Array.isArray(project.payrollEmployees)
                  ? project.payrollEmployees
                  : []),
              ],
            });
        }
      }
      if (!active.current) return;
      setAdding(false);
      setSelected(membership);
      setTab("permissions");
      setSavedMembership(null);
      setCreatedUser(null);
      onNotify(
        submittedSalary.mode === "NONE"
          ? "Працівника додано до компанії"
          : "Працівника додано. Зарплатні реквізити збережено.",
      );
    } catch (failure) {
      if (failure instanceof ChangeSubmitted) {
        if (!active.current) return;
        setAdding(false);
        setSavedMembership(null);
        setCreatedUser(null);
        onNotify(
          submittedSalary.mode === "NONE"
            ? failure.message
            : `${failure.message} Зарплатні реквізити додайте після погодження.`,
        );
      } else if (active.current)
        setFormError(
          membership && submittedSalary.mode !== "NONE"
            ? pendingPayroll.current
              ? `Доступ до компанії вже надано. Результат зарплатного запиту не підтверджено: ${messageOf(failure)} Повторіть перевірку та той самий запит; реквізити збережено й заблоковано від змін.`
              : `Доступ до компанії вже надано. Зарплатний запис не збережено: ${messageOf(failure)} Повторіть налаштування зарплати; доступ не створюватиметься повторно.`
            : createdUser
              ? `Користувача вже створено. ${messageOf(failure)}`
              : messageOf(failure),
        );
    } finally {
      running.current = false;
      if (active.current) setSaving(false);
    }
  }

  if (!readable)
    return (
      <section className="detail-section">
        <h3>Працівники компанії</h3>
        <p>
          Для перегляду працівників потрібен дозвіл на читання корпоративного
          доступу.
        </p>
      </section>
    );

  return (
    <section className="detail-section company-workspace">
      <div className="company-workspace-heading">
        <div>
          <h3>Працівники компанії</h3>
          <p className="inline-note">
            Доступ, дозволи та зарплатні реквізити в межах{" "}
            {text(company.shortName || company.legalName)}.
          </p>
        </div>
        {manageable && !adding && (
          <button className="button secondary" onClick={startAdd}>
            <Icon name="Plus" size={16} />
            Додати працівника
          </button>
        )}
      </div>
      {!demo && payrollReading && <p className="inline-note" role="status">Завантаження зарплатних реквізитів працівників…</p>}
      {!demo && payrollReadError.clientId === clientId && payrollReadError.message && (
        <p className="error-message" role="alert">Зарплатні реквізити не вдалося прочитати: {payrollReadError.message}. Дані зі збережених проєктів не показано.</p>
      )}
      <div
        className="tabs"
        role="tablist"
        aria-label="Працівники та їхні дозволи"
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
          aria-selected={tab === "permissions"}
          className={tab === "permissions" ? "active" : ""}
          disabled={!selected}
          onClick={() => setTab("permissions")}
        >
          Дозволи {selected ? `· ${employeeName(selected)}` : ""}
        </button>
      </div>
      {adding ? (
        <form onSubmit={bindEmployee} className="company-employee-form">
          <h4>
            {savedMembership
              ? "Завершити налаштування зарплати"
              : "Додати працівника до компанії"}
          </h4>
          {savedMembership && (
            <p className="inline-note" role="status">
              Доступ до компанії надано {employeeName(savedMembership)}.
              Залишилося зберегти зарплатний запис.
            </p>
          )}
          {!savedMembership && (
            <>
              <div className="operation-buttons">
                <button
                  type="button"
                  className={`button ${userMode === "existing" ? "primary" : "secondary"}`}
                  disabled={saving || Boolean(createdUser)}
                  onClick={() => setUserMode("existing")}
                >
                  Обрати користувача
                </button>
                {createUsers && (
                  <button
                    type="button"
                    className={`button ${userMode === "new" ? "primary" : "secondary"}`}
                    disabled={saving || Boolean(createdUser)}
                    onClick={() => setUserMode("new")}
                  >
                    Створити нового
                  </button>
                )}
              </div>
              {createdUser ? (
                <p className="inline-note">
                  Користувача {text(createdUser.name)} створено. Продовжіть
                  надання доступу.
                </p>
              ) : userMode === "new" ? (
                <div className="form-grid">
                  {personalFields.map((entry) => (
                    <FormField
                      key={entry.key}
                      field={{ ...entry, key: `company-user-${entry.key}` }}
                      value={draft[entry.key]}
                      disabled={saving}
                      onChange={(value) =>
                        setDraft((previous) => ({
                          ...previous,
                          [entry.key]: value,
                        }))
                      }
                    />
                  ))}
                </div>
              ) : (
                <>
                  <div className="form-grid">
                    <FormField
                      field={field(
                        "company-user-search",
                        "Пошук користувача за ім’ям або email",
                        "text",
                        false,
                      )}
                      value={userSearch}
                      disabled={saving}
                      onChange={(value) => setUserSearch(text(value))}
                    />
                    <FormField
                      field={{
                        key: "company-existing-user",
                        label: "Користувач",
                        type: "select",
                        required: true,
                        options: users
                          .filter(
                            (entry) =>
                              entry.id === userId ||
                              [entry.name, entry.email, entry.id]
                                .join(" ")
                                .toLocaleLowerCase("uk")
                                .includes(userSearch.toLocaleLowerCase("uk")),
                          )
                          .map((entry) => ({
                            value: entry.id,
                            label: `${entry.name || [entry.firstName, entry.lastName].filter(Boolean).join(" ") || entry.id}${entry.email ? ` · ${entry.email}` : ""}`,
                          })),
                      }}
                      value={userId}
                      disabled={saving || usersBusy}
                      onChange={(value) => {
                        setUserId(text(value));
                        const profile = users.find(
                          (entry) => entry.id === value,
                        );
                        if (profile?.tin)
                          setSalary((previous) => ({
                            ...previous,
                            taxId: text(profile.tin),
                          }));
                      }}
                    />
                  </div>
                  {usersBusy && (
                    <p className="inline-note" role="status">
                      Завантаження користувачів…
                    </p>
                  )}
                  {usersError && (
                    <p className="error-message" role="alert">
                      {usersError}
                    </p>
                  )}
                  {usersNext && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={usersBusy || saving}
                      onClick={() => void loadMoreUsers()}
                    >
                      Завантажити ще користувачів
                    </button>
                  )}
                  {!demo && (
                    <p className="inline-note">
                      Пошук працює серед завантажених користувачів. За потреби
                      завантажте наступну сторінку.
                    </p>
                  )}
                </>
              )}
              <div className="form-grid">
                <FormField
                  field={{
                    key: "company-member-role",
                    label: "Роль у цій компанії",
                    type: "select",
                    required: true,
                    options: companyRoles.map((entry) => ({
                      value: text(entry.name || entry.id),
                      label: text(entry.name || entry.id),
                    })),
                  }}
                  value={role}
                  disabled={saving}
                  onChange={(value) => setRole(text(value))}
                />
                <FormField
                  field={field(
                    "company-member-position",
                    "Посада",
                    "text",
                    false,
                  )}
                  value={position}
                  disabled={saving}
                  onChange={(value) => setPosition(text(value))}
                />
                <FormField
                  field={field(
                    "company-member-valid-until",
                    "Доступ дійсний до",
                    "date",
                    false,
                  )}
                  value={validUntil}
                  disabled={saving}
                  onChange={(value) => setValidUntil(text(value))}
                />
              </div>
              {roleError && (
                <p className="error-message" role="alert">
                  Не вдалося прочитати корпоративні ролі: {roleError}
                </p>
              )}
              {!readableRoles && (
                <p className="inline-note">
                  Для вибору ролі потрібен доступ до корпоративних ролей.
                </p>
              )}
            </>
          )}
          <h4>Зарплатні виплати</h4>
          <div className="form-grid">
            <FormField
              field={{
                key: "company-salary-mode",
                label: "Спосіб отримання зарплати",
                type: "select",
                required: true,
                options: [
                  { value: "NONE", label: "Без зарплатних виплат" },
                  {
                    value: "PROJECT",
                    label: "Зарплатний проєкт — картка та договір",
                  },
                  {
                    value: "EXTERNAL_BANK",
                    label: "Виплата на рахунок іншого банку",
                  },
                ],
              }}
              value={salary.mode}
              disabled={saving || Boolean(savedMembership)}
              onChange={(value) =>
                setSalary((previous) => ({
                  ...previous,
                  mode: value as SalaryArrangement["mode"],
                  productId: "",
                }))
              }
            />
            {salary.mode === "PROJECT" && (
              <FormField
                field={{
                  key: "company-salary-product",
                  label: "Вид картки та договір",
                  type: "select",
                  required: true,
                  options: applicableProducts.map((entry) => ({
                    value: entry.id,
                    label: entry.name,
                  })),
                }}
                value={salary.productId}
                disabled={saving || payrollRetry}
                onChange={(value) =>
                  setSalary((previous) => ({
                    ...previous,
                    productId: text(value),
                  }))
                }
              />
            )}
          </div>
          {salary.mode === "PROJECT" && chosenProduct && (
            <div className="salary-product-selection">
              <strong>
                {chosenProduct.name} ·{" "}
                {chosenProduct.cardKind === "VIRTUAL"
                  ? "Віртуальна картка"
                  : "Фізична картка"}
              </strong>
              <p>
                {chosenProduct.contractType} · {chosenProduct.contractNumber}
              </p>
              <p>{chosenProduct.terms}</p>
            </div>
          )}
          {salary.mode === "PROJECT" && !demo && (
            <p className="inline-note">
              Підключення продукту з каталогу до реального працівника потребує
              API каталогу. Демо зберігає обраний продукт і всі реквізити.
            </p>
          )}
          {salary.mode !== "NONE" && (
            <>
              <div className="form-grid">
                <FormField
                  field={{
                    key: "company-payroll-project",
                    label: "Проєкт для обліку виплат",
                    type: "select",
                    required: !demo,
                    options: payrollProjects.map((entry) => ({
                      value: entry.id,
                      label: `${entry.legalName || object(entry.details).legalName || entry.id} · договір ${entry.contractNumber || object(entry.details).contractNumber || "—"}`,
                    })),
                  }}
                  value={salary.projectId}
                  disabled={saving || payrollRetry}
                  onChange={(value) =>
                    setSalary((previous) => ({
                      ...previous,
                      projectId: text(value),
                    }))
                  }
                />
                {salaryField("bankName", "Банк отримувача")}
                {salaryField("recipientIban", "IBAN зарплатного рахунку")}
                {salaryField("taxId", "РНОКПП працівника")}
                {salaryField("employeeNumber", "Табельний номер")}
                {salaryField("hiredDate", "Дата працевлаштування", "date")}
                <FormField
                  field={{
                    key: "company-compensation-type",
                    label: "Тип оплати",
                    type: "select",
                    required: true,
                    options: [
                      { value: "FIXED", label: "Місячна зарплата" },
                      { value: "HOURLY", label: "Погодинна оплата" },
                    ],
                  }}
                  value={salary.compensationType}
                  disabled={saving || payrollRetry}
                  onChange={(value) =>
                    setSalary((previous) => ({
                      ...previous,
                      compensationType:
                        value as SalaryArrangement["compensationType"],
                    }))
                  }
                />
                {salaryField(
                  "rate",
                  salary.compensationType === "HOURLY"
                    ? "Ставка за годину, грн"
                    : "Місячна зарплата, грн",
                )}
                <FormField
                  field={{
                    key: "company-contribution-category",
                    label: "Категорія ЄСВ",
                    type: "select",
                    required: true,
                    options: [
                      { value: "STANDARD", label: "Стандартна" },
                      { value: "DISABILITY", label: "Особа з інвалідністю" },
                    ],
                  }}
                  value={salary.contributionCategory}
                  disabled={saving || payrollRetry}
                  onChange={(value) =>
                    setSalary((previous) => ({
                      ...previous,
                      contributionCategory:
                        value as SalaryArrangement["contributionCategory"],
                    }))
                  }
                />
                {salaryField(
                  "supportingDocumentReference",
                  "Посилання на підтвердний документ",
                  "text",
                  salary.contributionCategory === "DISABILITY",
                )}
                {salaryField(
                  "primaryEmployment",
                  "Основне місце роботи",
                  "boolean",
                  false,
                )}
                {salaryField(
                  "fullMonthOrAllScheduledDays",
                  "Відпрацьовано повний місяць або всі планові дні",
                  "boolean",
                  false,
                )}
                {salaryField(
                  "minimumContributionEligible",
                  "Застосовувати мінімальний внесок ЄСВ",
                  "boolean",
                  false,
                )}
              </div>
              {!demo && (
                <p className="inline-note">
                  Доступ до компанії та зарплатний запис зберігаються
                  послідовно. Якщо зарплатний запис не вдасться створити, можна
                  повторити лише цей крок.
                </p>
              )}
              {projectsError && (
                <p className="error-message" role="alert">
                  Не вдалося прочитати проєкти виплат: {projectsError}
                </p>
              )}
            </>
          )}
          {formError && (
            <div className="error-message" role="alert">
              {formError}
            </div>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="button secondary"
              disabled={saving}
              onClick={() => {
                setAdding(false);
                if (savedMembership)
                  onNotify(
                    pendingPayroll.current
                      ? "Результат зарплатного запиту не підтверджено. Натисніть «Додати працівника», щоб продовжити перевірку з тими самими реквізитами."
                      : "Доступ до компанії збережено. Зарплатне налаштування залишилося незавершеним.",
                  );
              }}
            >
              Закрити
            </button>
            <button
              className="button primary"
              disabled={
                saving || (!savedMembership && companyRoles.length === 0)
              }
            >
              {saving
                ? "Збереження…"
                : savedMembership
                  ? "Зберегти зарплатні реквізити"
                  : userMode === "new" && !createdUser
                    ? "Створити та додати працівника"
                    : "Додати працівника"}
            </button>
          </div>
        </form>
      ) : tab === "employees" ? (
        <>
          <label className="table-search company-employee-search">
            <Icon name="Search" size={16} />
            <input
              aria-label="Пошук працівників компанії"
              placeholder="Ім’я, посада або роль"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {busy && (
            <p className="inline-note" role="status">
              Завантаження працівників…
            </p>
          )}
          {error && (
            <div className="error-message" role="alert">
              {error}
              <button
                className="text-button"
                onClick={() => setReload((previous) => previous + 1)}
              >
                Спробувати ще раз
              </button>
            </div>
          )}
          {profileError && <p className="inline-note">{profileError}</p>}
          {!busy &&
            !error &&
            (matchingMembers.length ? (
              <div className="table-scroll company-employee-table">
                <table>
                  <thead>
                    <tr>
                      <th>Працівник</th>
                      <th>Посада / ролі</th>
                      <th>Зарплата</th>
                      <th>Доступ</th>
                      <th>
                        <span className="sr-only">Дії</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {matchingMembers.map((member) => (
                      <tr key={member.id}>
                        <td>
                          <button
                            className="text-button employee-name-button"
                            onClick={() => {
                              setSelected(member);
                              setTab("permissions");
                            }}
                          >
                            <Avatar name={employeeName(member)} />
                            <span>
                              {employeeName(member)}
                              <small>
                                {text(byUser(membershipUserId(member))?.email)}
                              </small>
                            </span>
                          </button>
                        </td>
                        <td>
                          <strong>
                            {text(member.positionDisplayName) || "—"}
                          </strong>
                          <br />
                          {membershipRoles(member).join(", ")}
                        </td>
                        <td>
                          {salaryLabel(employeeSalary(member))}
                          {Boolean(employeeSalary(member).recipientIban) && (
                            <small className="salary-iban">
                              {text(employeeSalary(member).recipientIban)}
                            </small>
                          )}
                        </td>
                        <td>
                          <Badge value={member.status} />
                        </td>
                        <td>
                          <button
                            className="text-button"
                            onClick={() => {
                              setSelected(member);
                              setTab("permissions");
                            }}
                          >
                            Дозволи
                            <Icon name="ChevronRight" size={15} />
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
                  search
                    ? "Працівників не знайдено"
                    : "У компанії ще немає працівників"
                }
                text={
                  search
                    ? "Змініть пошук за ім’ям, посадою або роллю."
                    : "Додайте наявного користувача або створіть нового."
                }
                icon="Users"
              />
            ))}
          {!demo && (page > 0 || nextToken) && (
            <div className="dialog-actions">
              <button
                className="button secondary"
                disabled={busy || page === 0}
                onClick={() => setPage((previous) => previous - 1)}
              >
                Попередні
              </button>
              <span>Сторінка {page + 1}</span>
              <button
                className="button secondary"
                disabled={busy || !nextToken}
                onClick={() => {
                  setTokens((previous) => [
                    ...previous.slice(0, page + 1),
                    nextToken,
                  ]);
                  setPage((previous) => previous + 1);
                }}
              >
                Наступні
              </button>
            </div>
          )}
        </>
      ) : (
        selected && (
          <div className="employee-permission-detail">
            <button
              className="text-button"
              onClick={() => {
                setTab("employees");
                setSelected(null);
              }}
            >
              <Icon name="ArrowLeft" size={16} />
              До працівників компанії
            </button>
            <div className="detail-identity">
              <Avatar name={employeeName(selected)} />
              <div>
                <h3>{employeeName(selected)}</h3>
                <p>
                  {text(selectedEmployeeUser?.email) ||
                    text(selected.positionDisplayName) ||
                    "Працівник компанії"}
                </p>
              </div>
              <Badge value={selected.status} />
            </div>
            <dl className="detail-grid">
              <div>
                <dt>Компанія</dt>
                <dd>{text(company.legalName)}</dd>
              </div>
              <div>
                <dt>Ролі в компанії</dt>
                <dd>{membershipRoles(selected).join(", ") || "—"}</dd>
              </div>
              <div>
                <dt>Посада</dt>
                <dd>{displayValue(selected.positionDisplayName)}</dd>
              </div>
              <div>
                <dt>Доступ дійсний до</dt>
                <dd>
                  {dateLabel(
                    selected.validUntil ||
                      object(object(selected._raw).policy).validUntil,
                  )}
                </dd>
              </div>
              <div>
                <dt>Зарплатні виплати</dt>
                <dd>{salaryLabel(selectedSalary)}</dd>
              </div>
              {Boolean(selectedSalary.bankName) && (
                <div>
                  <dt>Банк отримувача</dt>
                  <dd>{text(selectedSalary.bankName)}</dd>
                </div>
              )}
              {Boolean(selectedSalary.recipientIban) && (
                <div>
                  <dt>IBAN отримувача</dt>
                  <dd>{text(selectedSalary.recipientIban)}</dd>
                </div>
              )}
              {selectedProduct && (
                <>
                  <div>
                    <dt>Зарплатний продукт</dt>
                    <dd>{selectedProduct.name}</dd>
                  </div>
                  <div>
                    <dt>Договір</dt>
                    <dd>
                      {selectedProduct.contractType} ·{" "}
                      {selectedProduct.contractNumber}
                    </dd>
                  </div>
                </>
              )}
            </dl>
            <h4>Дозволи працівника в цій компанії</h4>
            <p className="inline-note">
              Налаштовані дозволи ролей та особисті правила. Під час операції
              сервер також враховує стан доступу, його строк дії та обмеження
              для конкретного ресурсу.
            </p>
            {!readableRoles && (
              <p className="inline-note">
                Немає доступу до читання дозволів корпоративних ролей. Показано
                тільки особисті правила працівника.
              </p>
            )}
            {roleError && (
              <p className="error-message" role="alert">
                Дозволи ролей не завантажено: {roleError}
              </p>
            )}
            {rolesBusy && (
              <p className="inline-note" role="status">
                Завантаження дозволів ролей…
              </p>
            )}
            {permissionRows.length ? (
              <div className="table-scroll company-permission-table">
                <table>
                  <thead>
                    <tr>
                      <th>Функція</th>
                      <th>Дія</th>
                      <th>Рішення</th>
                      <th>Ресурс</th>
                      <th>Джерело</th>
                    </tr>
                  </thead>
                  <tbody>
                    {permissionRows.map((permission, index) => (
                      <tr
                        key={`${permission.source}:${permission.featureCode}:${permission.action}:${index}`}
                      >
                        <td className="mono">{permission.featureCode}</td>
                        <td>{permission.action}</td>
                        <td>
                          {permission.effect === "ALLOW"
                            ? "Дозволити"
                            : permission.effect === "DENY"
                              ? "Заборонити"
                              : permission.effect}
                        </td>
                        <td>
                          {permission.resourceType
                            ? `${permission.resourceType}${permission.resourceId ? ` · ${permission.resourceId}` : ""}`
                            : "Уся компанія"}
                        </td>
                        <td>{permission.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              !rolesBusy && (
                <Empty
                  title={
                    readableRoles && !roleError
                      ? "Дозволів не налаштовано"
                      : "Особистих правил немає"
                  }
                  text={
                    readableRoles && !roleError
                      ? "Ролі цього працівника не містять дозволів; особистих правил також немає."
                      : "Повну таблицю можна переглянути після завантаження корпоративних ролей."
                  }
                  icon="KeyRound"
                />
              )
            )}
          </div>
        )
      )}
      {!demo && (
        <SignatureMatrixCard
          clientId={clientId}
          manageable={manageable}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
