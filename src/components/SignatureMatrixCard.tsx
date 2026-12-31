import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, ChangeSubmitted, apiRequest, createIdempotencyKey } from "../lib/api";

export interface MatrixStatus {
  revision: string;
  configured: boolean;
  groups: number;
  changePending: boolean;
}

export function matrixSummary(status: MatrixStatus): string {
  if (status.revision === "0") return "Правила підписання ще не налаштовано.";
  if (!status.configured)
    return "Правила не завершено: компанія не може підписувати документи.";
  return (
    `Правила діють, груп підписантів: ${status.groups}.` +
    (status.changePending ? " Зміна чекає підписів чинних підписантів." : "")
  );
}

/** Only for a company whose signers can no longer approve a change themselves. */
export default function SignatureMatrixCard({
  clientId,
  manageable,
  onNotify,
}: {
  clientId: string;
  manageable: boolean;
  onNotify: (message: string) => void;
}) {
  const [status, setStatus] = useState<MatrixStatus | null>(null);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const key = useRef("");
  const path = `/api/backoffice/v1/companies/${encodeURIComponent(clientId)}/signature-matrix`;

  useEffect(() => {
    const controller = new AbortController();
    setStatus(null);
    setError("");
    setAsking(false);
    setReason("");
    apiRequest<MatrixStatus>(path, { signal: controller.signal })
      .then(setStatus)
      .catch((failure: unknown) => {
        if (!controller.signal.aborted)
          setError(failure instanceof ApiError ? failure.message : "Не вдалося прочитати правила підписання.");
      });
    return () => controller.abort();
  }, [path]);

  async function reset(event: FormEvent) {
    event.preventDefault();
    if (!status) return;
    key.current ||= createIdempotencyKey();
    setSaving(true);
    setError("");
    try {
      await apiRequest(`${path}/reset`, {
        method: "POST",
        idempotencyKey: key.current,
        body: { expectedRevision: Number(status.revision), reason: reason.trim() },
      });
    } catch (failure) {
      if (failure instanceof ChangeSubmitted) {
        key.current = "";
        setAsking(false);
        setReason("");
        onNotify(failure.message);
      } else
        setError(failure instanceof Error ? failure.message : "Не вдалося передати запит.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="detail-section">
      <h3>Правила підписання</h3>
      {status && <p className="inline-note">{matrixSummary(status)}</p>}
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {manageable && status?.configured && !asking && (
        <button className="button secondary" onClick={() => setAsking(true)}>
          Скинути правила
        </button>
      )}
      {asking && (
        <form onSubmit={reset}>
          <p className="inline-note">
            Лише якщо чинні підписанти вже не можуть підписати зміну. Після
            погодження іншим працівником компанія не зможе підписувати документи,
            доки не налаштує правила знову.
          </p>
          <label>
            Підстава та перевірені документи
            <textarea
              required
              maxLength={500}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                key.current = "";
              }}
            />
          </label>
          <div className="operation-buttons">
            <button type="button" className="button secondary" disabled={saving} onClick={() => setAsking(false)}>
              Скасувати
            </button>
            <button className="button primary" disabled={saving || !reason.trim()}>
              {saving ? "Передаємо…" : "Передати на погодження"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
