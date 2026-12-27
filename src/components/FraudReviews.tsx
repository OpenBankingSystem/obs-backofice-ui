import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Row } from "../data/resources";
import { reviewFromRow } from "../lib/payment-risk";
import {
  ApiError,
  apiRequest,
  backofficeApi,
  type FraudLabel,
  type PaymentReview,
  type PaymentReviewPage,
} from "../lib/api";
import { Badge, Dialog, Empty, FormField, Icon, dateLabel, money } from "./ui";

type Props = {
  demo: boolean;
  canManage: boolean;
  onNotify: (message: string) => void;
  demoRecords?: Row[];
  onDemoRecords?: (rows: Row[]) => void;
  onPaymentChanged?: (
    paymentId: string,
    disposition: "DENY" | "RELEASE",
    review: Row,
  ) => void;
};
type Outcome = "REVIEW_OUTCOME_RELEASE" | "REVIEW_OUTCOME_REJECT";
type Resolution = {
  assessmentId: string;
  outcome: Outcome;
  label: FraudLabel;
  caseReference: string;
};

const reviewLabels: Record<string, string> = {
  REVIEW_STATUS_PENDING: "Очікує рішення",
  REVIEW_STATUS_RELEASED: "Дозволено",
  REVIEW_STATUS_REJECTED: "Відхилено",
  REVIEW_STATUS_EXPIRED: "Строк минув",
};
const outcomeOptions = [
  { value: "REVIEW_OUTCOME_RELEASE", label: "Дозволити платіж" },
  { value: "REVIEW_OUTCOME_REJECT", label: "Відхилити платіж" },
];
const labelOptions = [
  { value: "ASSESSMENT_LABEL_LEGITIMATE", label: "Легітимна операція" },
  { value: "ASSESSMENT_LABEL_SUSPECTED_FRAUD", label: "Підозра на шахрайство" },
  {
    value: "ASSESSMENT_LABEL_CONFIRMED_FRAUD",
    label: "Підтверджене шахрайство",
  },
];
const noRecords: Row[] = [];

function demoReviews(): PaymentReview[] {
  const now = Date.now();
  return [0, 1, 2, 3].map((index) => ({
    assessmentId: `demo-assessment-${index + 1}`,
    clientId: `demo-company-${index + 1}`,
    userId: `demo-user-${index + 1}`,
    paymentId: `demo-held-payment-${index + 1}`,
    paymentRevision: "1",
    amountMinor: ["12850000", "3420000", "8750000", "1245000"][index],
    currency: "UAH",
    paymentType: "DOMESTIC",
    beneficiaryAccount: {
      kind: "COUNTERPARTY_KIND_ACCOUNT",
      hint: `UA…${6001 + index}`,
    },
    beneficiaryTaxId: {
      kind: "COUNTERPARTY_KIND_TAX_ID",
      hint: `•••${101 + index}`,
    },
    newBeneficiary: index < 3,
    signals:
      index % 2
        ? ["NEW_BENEFICIARY_AFTER_SECURITY_CHANGE:HOLD"]
        : ["UNUSUAL_PAYMENT_AMOUNT:HOLD"],
    assessedAt: new Date(now - (index + 1) * 3_600_000).toISOString(),
    reviewDeadline: new Date(now + (index + 1) * 3_600_000).toISOString(),
    status: index === 3 ? "REVIEW_STATUS_REJECTED" : "REVIEW_STATUS_PENDING",
    ...(index === 3
      ? {
          outcome: "REVIEW_OUTCOME_REJECT",
          label: "ASSESSMENT_LABEL_SUSPECTED_FRAUD",
          caseReference: "DEMO-FR-004",
          resolvedAt: new Date(now - 600_000).toISOString(),
        }
      : {}),
  }));
}

function deadline(value: string): string {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return dateLabel(value);
  return `${dateLabel(value)} · ${new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" }).format(instant)}`;
}
function pending(review: PaymentReview): boolean {
  return (
    review.status === "REVIEW_STATUS_PENDING" &&
    new Date(review.reviewDeadline).getTime() > Date.now()
  );
}
function failure(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Не вдалося виконати операцію.";
}

export default function FraudReviews({
  demo,
  canManage,
  onNotify,
  demoRecords = noRecords,
  onDemoRecords,
  onPaymentChanged,
}: Props) {
  const [demoRows, setDemoRows] = useState(demoReviews);
  const combinedDemoRows = useMemo(() => {
    const rows = new Map(
      demoRows.map((review) => [review.assessmentId, review]),
    );
    for (const row of demoRecords) {
      const review = reviewFromRow(row);
      if (!review) continue;
      const local = rows.get(review.assessmentId);
      if (
        !local?.resolvedAt ||
        Date.parse(local.resolvedAt) <
          Date.parse(review.resolvedAt || review.assessedAt)
      )
        rows.set(review.assessmentId, review);
    }
    return [...rows.values()];
  }, [demoRows, demoRecords]);
  const [reviews, setReviews] = useState<PaymentReview[]>([]);
  const [includeClosed, setIncludeClosed] = useState(false);
  const [tokens, setTokens] = useState<(string | undefined)[]>([undefined]);
  const [page, setPage] = useState(0);
  const [nextToken, setNextToken] = useState<string | undefined>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [listError, setListError] = useState("");
  const [selected, setSelected] = useState<PaymentReview | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("REVIEW_OUTCOME_REJECT");
  const [label, setLabel] = useState<FraudLabel>(
    "ASSESSMENT_LABEL_SUSPECTED_FRAUD",
  );
  const [caseReference, setCaseReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [retryPayload, setRetryPayload] = useState<Resolution | null>(null);
  const requestVersion = useRef(0);
  const listController = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  // Keep uncertain resolutions unchanged when the form is reopened or retried.
  // The owner has no Idempotency-Key contract for this particular operation.
  const uncertainResolutions = useRef(new Map<string, Resolution>());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const version = ++requestVersion.current;
    const controller = new AbortController();
    listController.current = controller;
    setLoading(true);
    setCancelled(false);
    setListError("");
    setNextToken(undefined);
    async function load() {
      try {
        let result: PaymentReviewPage;
        if (demo) {
          const rows = combinedDemoRows.filter(
            (review) =>
              includeClosed || review.status === "REVIEW_STATUS_PENDING",
          );
          const offset = Number(tokens[page] || 0);
          result = {
            reviews: rows.slice(offset, offset + 2),
            nextPageToken:
              offset + 2 < rows.length ? String(offset + 2) : undefined,
          };
        } else {
          result = await apiRequest<PaymentReviewPage>(
            "/api/backoffice/v1/fraud/payment-reviews",
            {
              query: { pageSize: 20, pageToken: tokens[page], includeClosed },
              signal: controller.signal,
            },
          );
        }
        if (requestVersion.current !== version || controller.signal.aborted)
          return;
        setReviews(result.reviews);
        setNextToken(result.nextPageToken || undefined);
      } catch (error) {
        if (requestVersion.current !== version) return;
        if (
          controller.signal.aborted ||
          (error instanceof ApiError && error.code === "REQUEST_ABORTED")
        ) {
          setCancelled(true);
        } else {
          setListError(failure(error));
          setReviews([]);
        }
      } finally {
        if (requestVersion.current === version) setLoading(false);
      }
    }
    void load();
    return () => {
      ++requestVersion.current;
      controller.abort();
    };
  }, [demo, combinedDemoRows, includeClosed, page, tokens, refresh]);

  function open(review: PaymentReview) {
    const previous = uncertainResolutions.current.get(review.assessmentId);
    setSelected(review);
    setFormError("");
    setRetryPayload(previous || null);
    setOutcome(previous?.outcome || "REVIEW_OUTCOME_REJECT");
    setLabel(previous?.label || "ASSESSMENT_LABEL_SUSPECTED_FRAUD");
    setCaseReference(previous?.caseReference || "");
  }

  async function resolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canManage || saving) return;
    const payload = retryPayload || {
      assessmentId: selected.assessmentId,
      outcome,
      label,
      caseReference: caseReference.trim(),
    };
    if (!payload.caseReference || payload.caseReference.length > 128) {
      setFormError("Введіть номер кейсу довжиною до 128 символів.");
      return;
    }
    if (
      payload.outcome === "REVIEW_OUTCOME_RELEASE" &&
      payload.label !== "ASSESSMENT_LABEL_LEGITIMATE"
    ) {
      setFormError(
        "Дозволити платіж можна тільки з міткою «Легітимна операція».",
      );
      return;
    }
    const currentReview = demo
      ? combinedDemoRows.find(
          (review) => review.assessmentId === selected.assessmentId,
        ) || selected
      : selected;
    if (!pending(currentReview)) {
      setFormError(
        "Перевірка вже завершена або її строк минув. Оновіть чергу.",
      );
      return;
    }
    uncertainResolutions.current.set(payload.assessmentId, payload);
    setRetryPayload(payload);
    setSaving(true);
    setFormError("");
    try {
      const updated = demo
        ? {
            ...selected,
            status:
              payload.outcome === "REVIEW_OUTCOME_RELEASE"
                ? "REVIEW_STATUS_RELEASED"
                : "REVIEW_STATUS_REJECTED",
            outcome: payload.outcome,
            label: payload.label,
            caseReference: payload.caseReference,
            resolvedByEmployeeId: "demo-security-employee",
            resolvedAt: new Date().toISOString(),
          }
        : await backofficeApi.resolvePaymentReview(
            payload.assessmentId,
            payload.outcome,
            payload.label,
            payload.caseReference,
          );
      uncertainResolutions.current.delete(payload.assessmentId);
      if (!mounted.current) return;
      if (demo) {
        setDemoRows((rows) => [
          ...rows.filter(
            (review) => review.assessmentId !== updated.assessmentId,
          ),
          updated,
        ]);
        const updatedRow: Row = { ...updated, id: updated.assessmentId };
        onDemoRecords?.([
          ...demoRecords.filter(
            (row) =>
              row.id !== updated.assessmentId &&
              row.assessmentId !== updated.assessmentId,
          ),
          updatedRow,
        ]);
        onPaymentChanged?.(
          updated.paymentId,
          payload.outcome === "REVIEW_OUTCOME_RELEASE" ? "RELEASE" : "DENY",
          updatedRow,
        );
      }
      setSelected(null);
      setRetryPayload(null);
      setRefresh((value) => value + 1);
      onNotify(
        demo
          ? "Рішення застосовано до демонстраційного платежу"
          : "Рішення щодо платежу збережено",
      );
    } catch (error) {
      if (!mounted.current) return;
      // Definitive rejections can be corrected. A network failure/timeout may
      // follow a committed decision, so its next retry retains the same body.
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        uncertainResolutions.current.delete(payload.assessmentId);
        setRetryPayload(null);
      }
      setFormError(
        error instanceof ApiError && error.status === 409
          ? "Перевірка змінилася, завершена або строк минув. Оновіть чергу й перевірте результат."
          : failure(error),
      );
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const locked = saving || Boolean(retryPayload);
  return (
    <section
      className="panel"
      style={{ marginBottom: 22 }}
      aria-labelledby="fraud-reviews-title"
    >
      <div className="panel-heading">
        <div>
          <h2 id="fraud-reviews-title">Утримані платежі</h2>
          <p>Черга перевірок служби безпеки · найтерміновіші першими</p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Оновити чергу перевірок"
          disabled={loading || saving}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <Icon name="RefreshCw" size={17} />
        </button>
      </div>
      <div className="resource-toolbar">
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={includeClosed}
            disabled={loading || saving}
            onChange={(event) => {
              setIncludeClosed(event.target.checked);
              setPage(0);
              setTokens([undefined]);
            }}
          />
          <span>Показати завершені перевірки</span>
        </label>
        {!canManage && (
          <span className="muted">
            <Icon name="LockKeyhole" size={13} /> Рішення приймає служба безпеки
          </span>
        )}
      </div>
      {listError && (
        <div className="error-message" role="alert" style={{ margin: 20 }}>
          <Icon name="AlertCircle" size={17} />
          <span>{listError}</span>
          <button
            className="text-button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Повторити
          </button>
        </div>
      )}
      {cancelled && (
        <div className="inline-note" role="status" style={{ margin: 20 }}>
          <Icon name="CircleHelp" size={17} />
          <span>Завантаження скасовано.</span>
          <button
            className="text-button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Завантажити знову
          </button>
        </div>
      )}
      {loading ? (
        <div className="empty" role="status">
          <Icon name="LoaderCircle" className="spin" size={24} />
          <p>Завантаження перевірок…</p>
          <button
            className="text-button"
            onClick={() => {
              ++requestVersion.current;
              listController.current?.abort();
              setLoading(false);
              setCancelled(true);
            }}
          >
            Скасувати завантаження
          </button>
        </div>
      ) : (
        !listError &&
        !cancelled &&
        (reviews.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Платіж</th>
                  <th>Отримувач</th>
                  <th>Сума</th>
                  <th>Рішення до</th>
                  <th>Статус</th>
                  <th>Сигнали</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {reviews.map((review) => (
                  <tr key={review.assessmentId}>
                    <td>
                      <button
                        className="table-record-link mono"
                        onClick={() => open(review)}
                      >
                        {review.paymentId}
                      </button>
                    </td>
                    <td className="mono">
                      {review.beneficiaryAccount?.hint || "—"}
                    </td>
                    <td>{money(review.amountMinor, review.currency)}</td>
                    <td>{deadline(review.reviewDeadline)}</td>
                    <td>
                      <Badge
                        value={reviewLabels[review.status] || review.status}
                      />
                    </td>
                    <td>
                      <span title={review.signals.join("\n")}>
                        {review.signals.length}{" "}
                        {review.signals.length === 1 ? "сигнал" : "сигнали"}
                      </span>
                    </td>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => open(review)}
                      >
                        {canManage && pending(review) ? "Розглянути" : "Деталі"}
                        <Icon name="ChevronRight" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Черга перевірок порожня"
            text={
              includeClosed
                ? "Перевірок за вибраними умовами немає."
                : "Платежів, що очікують рішення служби безпеки, немає."
            }
            icon="ShieldCheck"
          />
        ))
      )}
      <div className="table-footer">
        <span>
          Сторінка {page + 1} · {loading || cancelled ? "—" : reviews.length}{" "}
          перевірок{demo ? " · демонстрація" : ""}
        </span>
        <div className="server-pagination">
          <button
            className="text-button"
            disabled={page === 0 || loading || saving}
            onClick={() => setPage((value) => value - 1)}
          >
            Попередня сторінка
          </button>
          <button
            className="text-button"
            disabled={!nextToken || loading || saving || cancelled}
            onClick={() => {
              setTokens((values) => {
                const next = values.slice(0, page + 1);
                next[page + 1] = nextToken;
                return next;
              });
              setPage((value) => value + 1);
            }}
          >
            Наступна сторінка
            <Icon name="ArrowRight" size={14} />
          </button>
        </div>
      </div>
      {selected && (
        <Dialog
          wide
          title="Перевірка платежу"
          subtitle={selected.paymentId}
          onClose={() => {
            if (!saving) setSelected(null);
          }}
        >
          <form onSubmit={(event) => void resolve(event)}>
            <div className="detail-body">
              <div className="detail-identity">
                <Icon name="Shield" size={23} />
                <div>
                  <h3>{money(selected.amountMinor, selected.currency)}</h3>
                  <span className="muted mono">
                    {selected.beneficiaryAccount?.hint ||
                      "Рахунок отримувача не вказано"}
                  </span>
                </div>
                <Badge
                  value={reviewLabels[selected.status] || selected.status}
                />
              </div>
              <dl className="details-grid">
                <div>
                  <dt>Рішення до · Київ</dt>
                  <dd>{deadline(selected.reviewDeadline)}</dd>
                </div>
                <div>
                  <dt>Новий отримувач</dt>
                  <dd>{selected.newBeneficiary ? "Так" : "Ні"}</dd>
                </div>
                <div>
                  <dt>ID компанії</dt>
                  <dd>{selected.clientId}</dd>
                </div>
                <div>
                  <dt>Ідентифікатор отримувача</dt>
                  <dd>{selected.beneficiaryTaxId?.hint || "—"}</dd>
                </div>
                <div>
                  <dt>Перевірку створено</dt>
                  <dd>{deadline(selected.assessedAt)}</dd>
                </div>
                {selected.caseReference && (
                  <div>
                    <dt>Номер кейсу</dt>
                    <dd>{selected.caseReference}</dd>
                  </div>
                )}
              </dl>
              <section className="detail-section">
                <h3>Правила, що спрацювали</h3>
                {selected.signals.length ? (
                  <ul>
                    {selected.signals.map((signal, index) => (
                      <li
                        className="mono"
                        key={`${signal}-${index}`}
                        style={{ margin: "8px 0", overflowWrap: "anywhere" }}
                      >
                        {signal}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Сигналів не вказано.</p>
                )}
              </section>
              {canManage && pending(selected) ? (
                <section className="detail-section">
                  <h3>Рішення служби безпеки</h3>
                  <div className="form-grid">
                    <FormField
                      field={{
                        key: "fraud-review-outcome",
                        label: "Рішення",
                        type: "select",
                        required: true,
                        options: outcomeOptions,
                      }}
                      value={outcome}
                      disabled={locked}
                      onChange={(value) => {
                        const next = String(value) as Outcome;
                        setOutcome(next);
                        if (next === "REVIEW_OUTCOME_RELEASE")
                          setLabel("ASSESSMENT_LABEL_LEGITIMATE");
                      }}
                    />
                    <FormField
                      field={{
                        key: "fraud-review-label",
                        label: "Оцінка операції",
                        type: "select",
                        required: true,
                        options:
                          outcome === "REVIEW_OUTCOME_RELEASE"
                            ? labelOptions.slice(0, 1)
                            : labelOptions,
                      }}
                      value={label}
                      disabled={locked}
                      onChange={(value) =>
                        setLabel(String(value) as FraudLabel)
                      }
                    />
                    <label
                      className="form-field full"
                      htmlFor="fraud-review-case"
                    >
                      <span>
                        Номер кейсу <span className="required">*</span>
                      </span>
                      <input
                        id="fraud-review-case"
                        value={caseReference}
                        onChange={(event) =>
                          setCaseReference(event.target.value)
                        }
                        required
                        maxLength={128}
                        disabled={locked}
                        autoComplete="off"
                        placeholder="Наприклад, FR-2026-001"
                      />
                    </label>
                  </div>
                  {label === "ASSESSMENT_LABEL_CONFIRMED_FRAUD" && (
                    <div className="inline-note">
                      <Icon name="AlertCircle" size={17} />
                      <span>
                        Підтверджене шахрайство: рахунок отримувача буде додано
                        до списку спостереження на 90 днів.
                      </span>
                    </div>
                  )}
                  {retryPayload && !saving && (
                    <div className="inline-note">
                      <Icon name="CircleHelp" size={17} />
                      <span>
                        Результат попереднього запиту потребує перевірки.
                        Повторіть те саме рішення та номер кейсу або оновіть
                        чергу.
                      </span>
                    </div>
                  )}
                </section>
              ) : (
                <div className="inline-note">
                  <Icon
                    name={canManage ? "CircleHelp" : "LockKeyhole"}
                    size={17}
                  />
                  <span>
                    {!pending(selected)
                      ? "Перевірка завершена або строк рішення минув."
                      : "Прийняти рішення може працівник служби безпеки."}
                    {selected.label &&
                      ` Оцінка: ${labelOptions.find((option) => option.value === selected.label)?.label || selected.label}.`}
                  </span>
                </div>
              )}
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
                disabled={saving}
                onClick={() => setSelected(null)}
              >
                {canManage && pending(selected) ? "Скасувати" : "Закрити"}
              </button>
              {formError && (
                <button
                  type="button"
                  className="text-button"
                  disabled={saving}
                  onClick={() => {
                    setSelected(null);
                    setRefresh((value) => value + 1);
                  }}
                >
                  Оновити чергу
                </button>
              )}
              {canManage && pending(selected) && (
                <button
                  className="button primary"
                  disabled={saving || !caseReference.trim()}
                >
                  {saving && (
                    <Icon name="LoaderCircle" className="spin" size={16} />
                  )}
                  {saving
                    ? "Зберігаємо рішення…"
                    : retryPayload
                      ? "Повторити те саме рішення"
                      : "Підтвердити рішення"}
                </button>
              )}
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
