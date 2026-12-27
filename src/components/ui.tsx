import { useEffect, useRef, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Building2,
  Users,
  ShieldCheck,
  Wallet,
  CreditCard,
  Banknote,
  FileCheck2,
  Shield,
  History,
  Plug,
  LayoutDashboard,
  Settings2,
  Search,
  Bell,
  ChevronDown,
  ChevronRight,
  X,
  Plus,
  Download,
  MoreHorizontal,
  CircleHelp,
  LogOut,
  Menu,
  SlidersHorizontal,
  Check,
  RefreshCw,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  LockKeyhole,
  ExternalLink,
  Copy,
  CalendarDays,
  Activity,
  BriefcaseBusiness,
  Fingerprint,
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  UserRound,
  ChevronsLeft,
  MessageSquare,
  Paperclip,
  Send,
  type LucideIcon,
} from "lucide-react";
import { statusLabels, type Field } from "../data/resources";

const icons: Record<string, LucideIcon> = {
  Building2,
  Users,
  ShieldCheck,
  Wallet,
  CreditCard,
  Banknote,
  FileCheck2,
  Shield,
  History,
  Plug,
  LayoutDashboard,
  Settings2,
  Search,
  Bell,
  ChevronDown,
  ChevronRight,
  X,
  Plus,
  Download,
  MoreHorizontal,
  CircleHelp,
  LogOut,
  Menu,
  SlidersHorizontal,
  Check,
  RefreshCw,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  LockKeyhole,
  ExternalLink,
  Copy,
  CalendarDays,
  Activity,
  BriefcaseBusiness,
  Fingerprint,
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  UserRound,
  ChevronsLeft,
  MessageSquare,
  Paperclip,
  Send,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
};
export function Icon({
  name,
  size = 18,
  className = "",
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const Component = icons[name] || Building2;
  return (
    <Component
      size={size}
      strokeWidth={1.7}
      className={className}
      aria-hidden="true"
    />
  );
}
export function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className={`brand ${small ? "small" : ""}`}>
      <span className="brand-symbol">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span>
        obs<span className="brand-dot">.</span>
      </span>
      {!small && <span className="brand-divider" />}
      {!small && <span className="brand-caption">backoffice</span>}
    </div>
  );
}
export function Badge({ value }: { value: unknown }) {
  const text = String(value || "—");
  const normalized = text.replace(
    /^(CLIENT_STATE_|IDENTITY_STATUS_|MEMBERSHIP_STATUS_|PAYMENT_STATE_|BLOCK_EFFECT_)/,
    "",
  );
  const active =
    /^(ACTIVE|EXECUTED|SUCCESS|AVAILABLE|INTEGRATED|COMPLETED|FINALIZED)$/.test(
      normalized,
    );
  return (
    <span className={`badge ${active ? "badge-blue" : ""}`}>
      <span className="badge-dot" />
      {statusLabels[text] || statusLabels[normalized] || normalized}
    </span>
  );
}
export function Avatar({
  name,
  square = false,
}: {
  name: unknown;
  square?: boolean;
}) {
  const label = String(name || "OBS")
    .replace(/ТОВ|ФОП|ПП|АТ|[«»"]/g, "")
    .trim();
  const initials = label
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span className={`avatar ${square ? "avatar-square" : ""}`}>
      {initials}
    </span>
  );
}
export function Empty({
  title = "Записів поки немає",
  text = "Спробуйте змінити умови пошуку або додати перший запис.",
  icon = "Search",
  children,
}: {
  title?: string;
  text?: string;
  icon?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={26} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}
export function Dialog({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
  className = "",
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const old = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    function handle(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab") return;
      const nodes = Array.from(
        ref.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
        ) || [],
      );
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === ref.current)
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          document.activeElement === ref.current)
      ) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      document.body.style.overflow = oldOverflow;
      old?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`dialog ${wide ? "dialog-wide" : ""} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        tabIndex={-1}
      >
        <div className="dialog-heading">
          <div>
            <h2 id="dialog-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            className="icon-button"
            aria-label="Закрити"
            onClick={onClose}
          >
            <Icon name="X" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export function FormField({
  field,
  value,
  onChange,
  disabled = false,
}: {
  field: Field;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
}) {
  const id = `field-${field.key}`;
  if (field.type === "boolean")
    return (
      <label className="checkbox-field" htmlFor={id}>
        <input
          id={id}
          name={field.key}
          type="checkbox"
          checked={Boolean(value)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{field.label}</span>
      </label>
    );
  return (
    <label
      className={`form-field ${field.type === "textarea" ? "full" : ""}`}
      htmlFor={id}
    >
      <span>
        {field.label}
        {field.required && <span className="required"> *</span>}
      </span>
      {field.type === "select" ? (
        <select
          id={id}
          name={field.key}
          required={field.required}
          value={String(value ?? "")}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Оберіть значення</option>
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : field.type === "textarea" ? (
        <textarea
          id={id}
          name={field.key}
          rows={3}
          value={String(value ?? "")}
          required={field.required}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          name={field.key}
          type={field.type || "text"}
          value={String(value ?? "")}
          required={field.required}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onInput={
            field.type === "date"
              ? (e) => onChange(e.currentTarget.value)
              : undefined
          }
          onBlur={
            field.type === "date"
              ? (e) => onChange(e.currentTarget.value)
              : undefined
          }
          autoComplete="off"
        />
      )}
    </label>
  );
}
export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Так" : "Ні";
  if (Array.isArray(value)) return value.map(displayValue).join(", ");
  if (typeof value === "object")
    return Object.values(value as object)
      .map(displayValue)
      .join(" · ");
  return String(value);
}
export function dateLabel(value: unknown): string {
  if (!value) return "—";
  const d = new Date(String(value));
  return Number.isNaN(d.getTime())
    ? String(value)
    : new Intl.DateTimeFormat("uk-UA", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Europe/Kyiv",
      }).format(d);
}
export function money(value: unknown, currency = "UAH"): string {
  try {
    const n = BigInt(String(value || "0"));
    const sign = n < 0 ? "−" : "";
    const abs = n < 0 ? -n : n;
    return `${sign}${(abs / 100n).toLocaleString("uk-UA")},${(abs % 100n).toString().padStart(2, "0")} ${currency === "UAH" ? "₴" : currency}`;
  } catch {
    return displayValue(value);
  }
}
