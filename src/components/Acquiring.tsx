import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  acquiringError,
  approve,
  basisPoints,
  changeState,
  merchants,
  reject,
  type Merchant,
  type MerchantPage,
  type MerchantState,
} from "../lib/acquiring";
import { demoMerchants } from "../data/acquiring";
import { Badge, dateLabel, Dialog, Empty, Icon } from "./ui";

const states: [MerchantState, string][] = [
  ["SUBMITTED", "Нові заявки"],
  ["ACTIVE", "Працюють"],
  ["SUSPENDED", "Призупинені"],
  ["REJECTED", "Відхилені"],
  ["CLOSED", "Закриті"],
];
const rejections: [string, string][] = [
  ["DOCUMENTS_REQUIRED", "Потрібні документи"],
  ["ACTIVITY_NOT_SUPPORTED", "Вид діяльності не обслуговується"],
  ["SITE_NOT_READY", "Сайт не готовий або не відповідає вимогам"],
  ["RISK_POLICY", "Ризик-політика банку"],
];
const stateReasons: [string, string][] = [
  ["SUSPICIOUS_SALES", "Підозрілі продажі"],
  ["TOO_MANY_CHARGEBACKS", "Забагато скарг покупців"],
  ["CLIENT_REQUEST", "Прохання компанії"],
  ["REVIEW_PASSED", "Перевірку пройдено"],
];
type Action = "approve" | "reject" | "ACTIVE" | "SUSPENDED" | "CLOSED";
const titles: Record<Action, string> = {
  approve: "Схвалити заявку",
  reject: "Відхилити заявку",
  ACTIVE: "Відновити магазин",
  SUSPENDED: "Призупинити магазин",
  CLOSED: "Закрити магазин",
};
const actionsOf: Partial<Record<MerchantState, Action[]>> = {
  SUBMITTED: ["approve", "reject"],
  ACTIVE: ["SUSPENDED", "CLOSED"],
  SUSPENDED: ["ACTIVE", "CLOSED"],
};
const reasonLabel = (code?: string) =>
  [...rejections, ...stateReasons].find(([id]) => id === code)?.[1] ?? code;
const fee = (item: Merchant) =>
  item.rateBasisPoints === undefined
    ? "—"
    : `${(item.rateBasisPoints / 100).toLocaleString("uk-UA")} %` +
      (item.fixedFeeMinor
        ? ` + ${(item.fixedFeeMinor / 100).toLocaleString("uk-UA")} грн`
        : "");

export default function Acquiring({
  canManage,
  demo,
}: {
  canManage: boolean;
  demo: boolean;
}) {
  const [state, setState] = useState<MerchantState>("SUBMITTED");
  const [tokens, setTokens] = useState<string[]>([]);
  const [page, setPage] = useState<MerchantPage | null>(null);
  const [error, setError] = useState("");
  const [turn, setTurn] = useState(0);
  const [open, setOpen] = useState<{ item: Merchant; action: Action } | null>(
    null,
  );
  const [demoRows, setDemoRows] = useState(demoMerchants);
  const token = tokens.at(-1);
  const shown = demo
    ? { merchants: demoRows.filter((item) => item.state === state) }
    : page;
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    setPage(null);
    setError("");
    merchants(state, token, controller.signal)
      .then(setPage)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(acquiringError(failure));
      });
    return () => controller.abort();
  }, [demo, state, token, turn]);
  const close = useCallback(() => setOpen(null), []);

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">БАНКІВСЬКІ ПРОДУКТИ</span>
          <h1>Еквайринг</h1>
          <p>Заявки компаній на приймання карток, комісія та стан магазинів.</p>
        </div>
      </div>
      <section className="panel">
        <div className="activity-form">
          <label className="form-field">
            <span>Показати</span>
            <select
              value={state}
              onChange={(event) => {
                setTokens([]);
                setState(event.target.value as MerchantState);
              }}
            >
              {states.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error ? (
          <div role="alert">
            <Empty title="Не вдалося завантажити" text={error} icon="CircleAlert">
              <button
                className="button secondary"
                onClick={() => setTurn((value) => value + 1)}
              >
                Спробувати ще раз
              </button>
            </Empty>
          </div>
        ) : !shown ? (
          <p role="status" className="empty">
            <Icon name="LoaderCircle" className="spin" /> Завантаження…
          </p>
        ) : !shown.merchants.length ? (
          <Empty
            title="Немає магазинів у цьому стані"
            text="Підписані заявки компаній з’являються тут одразу."
            icon="CreditCard"
          />
        ) : (
          <div className="table-scroll">
            <table aria-label="Магазини">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th>Рахунок для виплат</th>
                  <th>Комісія</th>
                  <th>Стан</th>
                  <th>Оновлено</th>
                </tr>
              </thead>
              <tbody>
                {shown.merchants.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <b>{item.name}</b>
                      <br />
                      <small>
                        {item.siteUrl ?? item.address} · MCC {item.mcc}
                      </small>
                      <br />
                      <small>Компанія {item.clientId}</small>
                      {canManage && actionsOf[item.state] && (
                        <span className="acquiring-actions">
                          {actionsOf[item.state]!.map((action) => (
                            <button
                              key={action}
                              className="text-button"
                              onClick={() => setOpen({ item, action })}
                            >
                              {titles[action].split(" ")[0]}
                            </button>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>{item.settlementIban}</td>
                    <td>{fee(item)}</td>
                    <td>
                      <Badge value={item.state} />
                      {item.reasonCode && (
                        <>
                          <br />
                          <small>{reasonLabel(item.reasonCode)}</small>
                        </>
                      )}
                    </td>
                    <td>{dateLabel(item.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(tokens.length > 0 || page?.nextPageToken) && (
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={!tokens.length}
              onClick={() => setTokens(tokens.slice(0, -1))}
            >
              Попередні
            </button>
            <button
              className="button secondary"
              disabled={!page?.nextPageToken}
              onClick={() =>
                page?.nextPageToken && setTokens([...tokens, page.nextPageToken])
              }
            >
              Наступні
            </button>
          </div>
        )}
      </section>
      {open && (
        <Decision
          {...open}
          onClose={close}
          decide={
            demo
              ? async (next) =>
                  setDemoRows((rows) =>
                    rows.map((row) => (row.id === next.id ? next : row)),
                  )
              : undefined
          }
          onDone={() => {
            close();
            setTurn((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

function Decision({
  item,
  action,
  decide,
  onClose,
  onDone,
}: {
  item: Merchant;
  action: Action;
  /** Replaces the bank in the demo mode. */
  decide?: (next: Merchant) => Promise<void>;
  onClose: () => void;
  onDone: () => void;
}) {
  const reasons = action === "reject" ? rejections : stateReasons;
  const [rate, setRate] = useState("1,5");
  const [fixed, setFixed] = useState("0");
  const [number, setNumber] = useState("");
  const [reason, setReason] = useState(reasons[0][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    const rateBasisPoints = basisPoints(rate);
    // Hryvnias have two digits after the comma, just like percents here.
    const fixedFeeMinor = basisPoints(fixed);
    if (action === "approve" && (rateBasisPoints === null || fixedFeeMinor === null)) {
      setError("Комісія — від 0 до 100, не більше двох знаків після коми.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (decide)
        await decide(
          action === "approve"
            ? {
                ...item,
                state: "ACTIVE",
                rateBasisPoints: rateBasisPoints!,
                fixedFeeMinor: fixedFeeMinor!,
              }
            : {
                ...item,
                state: action === "reject" ? "REJECTED" : action,
                reasonCode: reason,
              },
        );
      else if (action === "approve")
        await approve(item, {
          rateBasisPoints: rateBasisPoints!,
          fixedFeeMinor: fixedFeeMinor!,
          processingMerchantId: number.trim(),
        });
      else if (action === "reject") await reject(item, reason);
      else await changeState(item, action, reason);
      onDone();
    } catch (failure) {
      setError(acquiringError(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog title={titles[action]} subtitle={item.name} onClose={onClose}>
      <form onSubmit={submit} autoComplete="off">
        <div className="form-body">
        <div className="form-grid">
          {action === "approve" ? (
            <>
              <label className="form-field">
                <span>Комісія, %</span>
                <input
                  required
                  inputMode="decimal"
                  value={rate}
                  onChange={(event) => setRate(event.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Плюс за кожну оплату, грн</span>
                <input
                  required
                  inputMode="decimal"
                  value={fixed}
                  onChange={(event) => setFixed(event.target.value)}
                />
              </label>
              <label className="form-field full">
                <span>Номер магазину в процесингу</span>
                <input
                  required
                  maxLength={64}
                  pattern="[A-Za-z0-9._:\-]+"
                  value={number}
                  onChange={(event) => setNumber(event.target.value)}
                />
              </label>
            </>
          ) : (
            <label className="form-field full">
              <span>Причина</span>
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              >
                {reasons.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {action === "CLOSED" && (
          <p>Закритий магазин не можна відновити: компанія подасть нову заявку.</p>
        )}
        {error && (
          <div className="error-message" role="alert">
            {error}
          </div>
        )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Не зараз
          </button>
          <button className="button primary" disabled={busy}>
            {titles[action]}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
