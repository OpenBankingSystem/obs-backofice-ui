import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Row } from "../data/resources";
import {
  ApiError,
  apiRequest,
  backofficeApi,
  createIdempotencyKey,
  type FraudBlock,
  type FraudLabel,
  type PaymentReview,
  type PaymentReviewPage,
} from "../lib/api";
import { canManageFraud, canReadResource } from "../lib/access";
import {
  beneficiaryAccount,
  canHoldDemoPayment,
  demoConfirmedFraudBlock,
  demoFraudBlockRow,
  demoPaymentReview,
  matchingReview,
  pendingReview,
  recipientBlockBody,
  reviewFromRow,
  validateCaseReference,
  validateResolution,
  withDemoReview,
  type ReviewOutcome,
} from "../lib/payment-risk";
import { Badge, FormField, Icon, dateLabel } from "./ui";

type Props = {
  row: Row;
  demo: boolean;
  roles: string[];
  onChanged: (row: Row) => void;
  onNotify: (message: string) => void;
  onDemoRecords?: (resourceId: string, rows: Row[]) => void;
  demoReviews?: Row[];
  demoBlocks?: Row[];
};
type Mode = "report" | "block" | "resolve" | "recipient" | "unavailable";
type Mutation =
  | { kind: "report"; review: PaymentReview }
  | {
      kind: "resolve";
      review: PaymentReview;
      body: ReturnType<typeof validateResolution>;
    }
  | {
      kind: "recipient";
      body: ReturnType<typeof recipientBlockBody>;
      key: string;
    };
const noRows: Row[] = [];
const statusLabels: Record<string, string> = {
  REVIEW_STATUS_PENDING: "На перевірці",
  REVIEW_STATUS_RELEASED: "Дозволено антифродом",
  REVIEW_STATUS_REJECTED: "Відхилено антифродом",
  REVIEW_STATUS_EXPIRED: "Строк перевірки минув",
};
const labelOptions = [
  { value: "ASSESSMENT_LABEL_SUSPECTED_FRAUD", label: "Підозра на шахрайство" },
  {
    value: "ASSESSMENT_LABEL_CONFIRMED_FRAUD",
    label: "Підтверджене шахрайство",
  },
];
const messageOf = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Не вдалося виконати дію. Спробуйте ще раз.";

export default function PaymentFraudActions({
  row,
  demo,
  roles,
  onChanged,
  onNotify,
  onDemoRecords,
  demoReviews = noRows,
  demoBlocks = noRows,
}: Props) {
  const [review, setReview] = useState<PaymentReview | null>(() =>
    reviewFromRow(row),
  );
  const [mode, setMode] = useState<Mode | null>(null);
  const [caseReference, setCaseReference] = useState("");
  const [label, setLabel] = useState<FraudLabel>(
    "ASSESSMENT_LABEL_SUSPECTED_FRAUD",
  );
  const [outcome, setOutcome] = useState<ReviewOutcome>(
    "REVIEW_OUTCOME_REJECT",
  );
  const [durationDays, setDurationDays] = useState("30");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [accountBlocked, setAccountBlocked] = useState(false);
  const pendingMutation = useRef<Mutation | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  const context = useRef(0);
  const canManage = canManageFraud(roles);
  const canRead = canReadResource("antifraud", roles, []);
  const account = beneficiaryAccount(row);
  const pending = pendingReview(review);
  const canDemoHold = canHoldDemoPayment(row);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    ++context.current;
    setMode(null);
    setError("");
    setAccountBlocked(Boolean(row.recipientFraudBlock));
    pendingMutation.current = null;
    setRetrying(false);
    setReview(reviewFromRow(row));
  }, [row.id, demo]);
  useEffect(() => {
    if (demo)
      setReview(matchingReview(demoReviews, row.id) ?? reviewFromRow(row));
  }, [demo, demoReviews, row.id, row.fraudReview]);

  useEffect(() => {
    if (demo || !canRead) return;
    const controller = new AbortController();
    const version = context.current;
    setLoading(true);
    setLoadError("");
    async function load() {
      try {
        const matches: Row[] = [];
        const seen = new Set<string>();
        let pageToken: string | undefined;
        do {
          const page = await apiRequest<PaymentReviewPage>(
            "/api/backoffice/v1/fraud/payment-reviews",
            {
              query: { includeClosed: true, pageSize: 100, pageToken },
              signal: controller.signal,
            },
          );
          if (!Array.isArray(page.reviews))
            throw new Error("API повернув некоректну чергу перевірок.");
          matches.push(
            ...page.reviews
              .filter((item) => item.paymentId === row.id)
              .map((item) => ({ ...item, id: item.assessmentId })),
          );
          pageToken = page.nextPageToken || undefined;
          if (pageToken && seen.has(pageToken))
            throw new Error("API повторив сторінку черги. Оновіть перевірки.");
          if (pageToken) seen.add(pageToken);
        } while (pageToken && !controller.signal.aborted);
        if (
          !controller.signal.aborted &&
          mounted.current &&
          version === context.current
        )
          setReview(matchingReview(matches, row.id));
      } catch (caught) {
        if (
          !controller.signal.aborted &&
          mounted.current &&
          version === context.current
        )
          setLoadError(messageOf(caught));
      } finally {
        if (
          !controller.signal.aborted &&
          mounted.current &&
          version === context.current
        )
          setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [row.id, demo, canRead, refresh]);

  function open(next: Mode) {
    if (!canManage || busy || retrying) return;
    setMode(next);
    setError("");
    setCaseReference(review?.caseReference || "");
    setLabel("ASSESSMENT_LABEL_SUSPECTED_FRAUD");
    setOutcome("REVIEW_OUTCOME_REJECT");
  }

  function storeReview(updated: PaymentReview, recipientBlock?: FraudBlock) {
    setReview(updated);
    if (demo) {
      onDemoRecords?.("payment-reviews", [
        ...demoReviews.filter(
          (item) =>
            item.id !== updated.assessmentId &&
            item.assessmentId !== updated.assessmentId,
        ),
        { ...updated, id: updated.assessmentId },
      ]);
      onChanged({
        ...withDemoReview(row, updated),
        ...(recipientBlock ? { recipientFraudBlock: recipientBlock } : {}),
      });
    } else {
      onChanged({ ...row, fraudReview: updated });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || running.current || !mode || mode === "unavailable")
      return;
    let mutation = pendingMutation.current;
    if (!mutation) {
      try {
        if (mode === "recipient") {
          mutation = {
            kind: "recipient",
            body: recipientBlockBody(row, caseReference, Number(durationDays)),
            key: createIdempotencyKey(),
          };
        } else if (mode === "report" && demo) {
          mutation = {
            kind: "report",
            review: demoPaymentReview(
              row,
              validateCaseReference(caseReference),
            ),
          };
        } else {
          const selected =
            review && pendingReview(review)
              ? review
              : demo && canDemoHold
                ? demoPaymentReview(row, caseReference)
                : null;
          if (!selected)
            throw new Error(
              "Для цього платежу немає активного утримання. Ручне утримання ще не підтримується API.",
            );
          mutation = {
            kind: "resolve",
            review: selected,
            body: validateResolution(selected, outcome, label, caseReference),
          };
        }
      } catch (caught) {
        setError(messageOf(caught));
        return;
      }
      pendingMutation.current = mutation;
    }
    running.current = true;
    setBusy(true);
    setRetrying(true);
    setError("");
    const version = context.current;
    try {
      if (mutation.kind === "recipient") {
        const block: FraudBlock = demo
          ? {
              blockId: `demo-block-${row.id}`,
              counterparty: {
                kind: "COUNTERPARTY_KIND_ACCOUNT",
                hint: `…${account.slice(-4)}`,
              },
              effect: mutation.body.effect,
              status: "BLOCK_STATUS_ACTIVE",
              caseReference: mutation.body.caseReference,
              placedAt: new Date().toISOString(),
              expiresAt: mutation.body.expiresAt,
            }
          : await apiRequest<FraudBlock>("/api/backoffice/v1/fraud/blocks", {
              method: "POST",
              body: mutation.body,
              idempotencyKey: mutation.key,
            });
        if (!mounted.current || context.current !== version) return;
        if (demo)
          onDemoRecords?.("antifraud", [
            ...demoBlocks.filter((item) => item.id !== block.blockId),
            {
              ...block,
              id: block.blockId,
              subject: block.counterparty?.hint,
              status: "ACTIVE",
              _raw: block,
            },
          ]);
        setAccountBlocked(true);
        onChanged({ ...row, recipientFraudBlock: block });
        onNotify(
          `Рахунок отримувача додано до блокувань${demo ? " · демонстрація" : ""}`,
        );
      } else if (mutation.kind === "report") {
        if (!mounted.current || context.current !== version) return;
        storeReview(mutation.review);
        onNotify(
          canDemoHold
            ? "Платіж передано в антифрод і утримано · демонстрація"
            : "Звернення щодо платежу додано в антифрод · демонстрація",
        );
      } else {
        const updated: PaymentReview = demo
          ? {
              ...mutation.review,
              ...mutation.body,
              status:
                mutation.body.outcome === "REVIEW_OUTCOME_RELEASE"
                  ? "REVIEW_STATUS_RELEASED"
                  : "REVIEW_STATUS_REJECTED",
              resolvedAt: new Date().toISOString(),
              resolvedByEmployeeId: "demo-security-employee",
            }
          : await backofficeApi.resolvePaymentReview(
              mutation.review.assessmentId,
              mutation.body.outcome,
              mutation.body.label,
              mutation.body.caseReference,
            );
        if (!mounted.current || context.current !== version) return;
        const recipientBlock = demo
          ? demoConfirmedFraudBlock(updated, row) ?? undefined
          : undefined;
        if (recipientBlock) {
          onDemoRecords?.("antifraud", [
            ...demoBlocks.filter((item) => item.id !== recipientBlock?.blockId),
            demoFraudBlockRow(recipientBlock),
          ]);
          setAccountBlocked(true);
        }
        storeReview(updated, recipientBlock);
        const reported = demo && !canDemoHold;
        onNotify(
          `${reported ? "Рішення щодо звернення збережено; банківський стан не змінено" : mutation.body.outcome === "REVIEW_OUTCOME_RELEASE" ? "Антифрод дозволив платіж" : "Антифрод відхилив платіж"}${demo ? " · демонстрація" : ""}`,
        );
      }
      pendingMutation.current = null;
      setRetrying(false);
      setMode(null);
    } catch (caught) {
      if (!mounted.current || context.current !== version) return;
      // A timeout may follow a committed operation. Keep the body (and block key)
      // unchanged until a definitive rejection or successful retry.
      if (
        caught instanceof ApiError &&
        caught.status >= 400 &&
        caught.status < 500
      ) {
        pendingMutation.current = null;
        setRetrying(false);
      }
      setError(
        caught instanceof ApiError && caught.status === 409
          ? "Перевірка вже змінилася або завершена. Оновіть статус і перевірте результат."
          : messageOf(caught),
      );
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const formTitle =
    mode === "recipient"
      ? "Заблокувати рахунок отримувача"
      : mode === "report"
        ? "Передати платіж в антифрод"
        : mode === "block"
          ? "Заблокувати платіж"
          : "Рішення служби безпеки";
  const locked = busy || retrying;
  const noManualHold = !demo && !pending;

  return (
    <section className="detail-section" aria-label="Антифрод платежу">
      <div className="operation-list-row">
        <div>
          <h3 style={{ margin: 0 }}>Антифрод платежу</h3>
          <p className="inline-note">Перевірка ризику та дії служби безпеки</p>
        </div>
        <Badge
          value={
            review
              ? statusLabels[review.status] || review.status
              : "Без перевірки"
          }
        />
      </div>
      {demo && (
        <p className="inline-note">
          <Icon name="Info" size={15} /> Демонстрація: рішення антифроду
          зберігаються окремо від банківського стану платежу.
        </p>
      )}
      {loading && (
        <p className="inline-note" role="status">
          <Icon name="LoaderCircle" className="spin" size={16} /> Перевіряємо
          чергу антифроду…
        </p>
      )}
      {loadError && (
        <div className="error-message" role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            className="text-button"
            disabled={busy || retrying}
            onClick={() => setRefresh((value) => value + 1)}
          >
            Повторити
          </button>
        </div>
      )}
      {review && (
        <dl className="details-grid">
          <div>
            <dt>Номер кейсу</dt>
            <dd>{review.caseReference || "—"}</dd>
          </div>
          <div>
            <dt>Рішення до</dt>
            <dd>{dateLabel(review.reviewDeadline)}</dd>
          </div>
          <div>
            <dt>Мітка</dt>
            <dd>
              {review.label === "ASSESSMENT_LABEL_LEGITIMATE"
                ? "Легітимна операція"
                : review.label === "ASSESSMENT_LABEL_CONFIRMED_FRAUD"
                  ? "Підтверджене шахрайство"
                  : review.label === "ASSESSMENT_LABEL_SUSPECTED_FRAUD"
                    ? "Підозра на шахрайство"
                    : "Очікує оцінки"}
            </dd>
          </div>
          <div>
            <dt>Платіж</dt>
            <dd className="mono">{review.paymentId}</dd>
          </div>
        </dl>
      )}
      {accountBlocked && (
        <p className="inline-note" role="status">
          <Icon name="ShieldCheck" size={16} /> Рахунок отримувача додано до
          блокувань.
        </p>
      )}
      {canManage ? (
        <div className="operation-buttons">
          <button
            type="button"
            className="button secondary"
            disabled={
              busy || retrying || loading || pending || Boolean(loadError)
            }
            onClick={() => open(demo ? "report" : "unavailable")}
          >
            <Icon name="Shield" size={16} /> Передати в антифрод
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={
              busy ||
              retrying ||
              loading ||
              Boolean(loadError) ||
              (demo && !canDemoHold)
            }
            onClick={() => open(noManualHold ? "unavailable" : "block")}
          >
            <Icon name="LockKeyhole" size={16} /> Заблокувати платіж
          </button>
          {pending && (
            <button
              type="button"
              className="text-button"
              disabled={busy || retrying || loading}
              onClick={() => open("resolve")}
            >
              Розглянути перевірку <Icon name="ChevronRight" size={14} />
            </button>
          )}
          {account && (
            <button
              type="button"
              className="text-button"
              disabled={busy || retrying || accountBlocked}
              onClick={() => open("recipient")}
            >
              Заблокувати рахунок отримувача
            </button>
          )}
        </div>
      ) : (
        <p className="inline-note">
          <Icon name="LockKeyhole" size={15} /> Блокування та рішення антифроду
          доступні службі безпеки (SECURITY).
        </p>
      )}
      {demo && !canDemoHold && (
        <p className="inline-note">
          Платіж уже передано в банк або завершено. Можна подати звернення в
          антифрод чи заблокувати рахунок отримувача; це не скасовує виконаний
          платіж.
        </p>
      )}
      {!demo && !canRead && (
        <p className="inline-note">
          Для перегляду черги перевірок потрібен доступ до антифроду.
        </p>
      )}
      {mode === "unavailable" && (
        <div className="detail-section" role="status">
          <h4>Ручне утримання платежу</h4>
          <p className="inline-note">
            Ручне утримання та передача нового платежу в антифрод ще не
            підтримуються API. Тут можна відхилити вже утриманий платіж або
            додати рахунок отримувача до блокувань.
          </p>
          <div className="operation-buttons">
            {account && (
              <button
                type="button"
                className="button primary"
                onClick={() => open("recipient")}
              >
                Заблокувати рахунок отримувача
              </button>
            )}
            <button
              type="button"
              className="button secondary"
              onClick={() => setMode(null)}
            >
              Закрити
            </button>
          </div>
        </div>
      )}
      {mode && mode !== "unavailable" && (
        <form
          className="detail-section"
          onSubmit={(event) => void submit(event)}
        >
          <h4>{formTitle}</h4>
          {mode === "recipient" && (
            <p className="inline-note">
              Блокування стосується майбутніх операцій на цей рахунок. Воно не
              скасовує вже виконаний платіж.
            </p>
          )}
          {mode === "report" && (
            <p className="inline-note">
              {canDemoHold
                ? "Платіж буде утримано на час перевірки."
                : "Звернення буде зареєстровано без зміни банківського стану платежу."}
            </p>
          )}
          <div className="form-grid">
            <FormField
              field={{
                key: "payment-risk-case",
                label: "Номер кейсу",
                required: true,
              }}
              value={caseReference}
              onChange={(value) => setCaseReference(String(value))}
              disabled={locked}
            />
            {mode === "recipient" && (
              <FormField
                field={{
                  key: "payment-risk-duration",
                  label: "Строк блокування (1–90 днів)",
                  type: "number",
                  required: true,
                }}
                value={durationDays}
                onChange={(value) => setDurationDays(String(value))}
                disabled={locked}
              />
            )}
            {mode === "resolve" && (
              <FormField
                field={{
                  key: "payment-risk-outcome",
                  label: "Рішення",
                  type: "select",
                  required: true,
                  options: [
                    {
                      value: "REVIEW_OUTCOME_REJECT",
                      label: "Відхилити платіж",
                    },
                    {
                      value: "REVIEW_OUTCOME_RELEASE",
                      label: "Дозволити платіж",
                    },
                  ],
                }}
                value={outcome}
                onChange={(value) => {
                  const next = value as ReviewOutcome;
                  setOutcome(next);
                  setLabel(
                    next === "REVIEW_OUTCOME_RELEASE"
                      ? "ASSESSMENT_LABEL_LEGITIMATE"
                      : "ASSESSMENT_LABEL_SUSPECTED_FRAUD",
                  );
                }}
                disabled={locked}
              />
            )}
            {(mode === "block" || mode === "resolve") && (
              <FormField
                field={{
                  key: "payment-risk-label",
                  label: "Оцінка операції",
                  type: "select",
                  required: true,
                  options:
                    outcome === "REVIEW_OUTCOME_RELEASE"
                      ? [
                          {
                            value: "ASSESSMENT_LABEL_LEGITIMATE",
                            label: "Легітимна операція",
                          },
                        ]
                      : labelOptions,
                }}
                value={label}
                onChange={(value) => setLabel(value as FraudLabel)}
                disabled={locked}
              />
            )}
          </div>
          {(mode === "block" || mode === "resolve") &&
            label === "ASSESSMENT_LABEL_CONFIRMED_FRAUD" && (
              <p className="inline-note">
                Підтверджене шахрайство також додає рахунок отримувача до списку
                блокувань.
              </p>
            )}
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
          {retrying && !busy && (
            <p className="inline-note" role="status">
              Результат запиту не підтверджено. Повтор буде надіслано з тими
              самими даними.
            </p>
          )}
          <div className="operation-buttons">
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? (
                <>
                  <Icon name="LoaderCircle" className="spin" size={15} />{" "}
                  Зберігаємо…
                </>
              ) : retrying ? (
                "Повторити запит"
              ) : mode === "recipient" ? (
                "Підтвердити блокування рахунку"
              ) : mode === "report" ? (
                "Передати в антифрод"
              ) : mode === "block" ? (
                "Підтвердити блокування"
              ) : (
                "Зберегти рішення"
              )}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={locked}
              onClick={() => {
                setMode(null);
                setError("");
              }}
            >
              Скасувати
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
