import { useState, type FormEvent } from "react";
import {
  authApi,
  type CurrentEmployee,
  type MfaEnrollment,
  type PendingChallenge,
} from "./lib/api";
import { Icon, Logo } from "./components/ui";

export default function Login({
  onLogin,
  onDemo,
  initialChallenge = null,
}: {
  onLogin: (user: CurrentEmployee) => Promise<void>;
  onDemo: () => void;
  initialChallenge?: PendingChallenge | null;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [enrollmentCode, setEnrollmentCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [method, setMethod] = useState<"LOCAL" | "AD">("LOCAL");
  const [visible, setVisible] = useState(false);
  const [challenge, setChallenge] = useState<PendingChallenge | null>(
    initialChallenge,
  );
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [verifiedUser, setVerifiedUser] = useState<CurrentEmployee | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function clearEnrollment() {
    setEnrollmentCode("");
    setNewPassword("");
    setRepeated("");
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (enrollment && challenge?.newPasswordRequired && newPassword !== repeated) {
      setError("Паролі не збігаються.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!challenge) {
        setChallenge(await authApi.login(email, password, method));
        setPassword("");
      } else {
        const user = verifiedUser || (await authApi.verifyMfa(code, {
          ...(enrollment && challenge.enrollmentCodeRequired
            ? { enrollmentCode }
            : {}),
          ...(enrollment && challenge.newPasswordRequired
            ? { newPassword }
            : {}),
        }));
        setVerifiedUser(user);
        setCode("");
        clearEnrollment();
        setEnrollment(null);
        await onLogin(user);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося виконати вхід.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function setup() {
    setBusy(true);
    setError("");
    try {
      setEnrollment(await authApi.setupMfa());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося налаштувати MFA.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <div className="login-top">
        <Logo />
        <span className="login-environment">
          <span />
          Корпоративний банкінг
        </span>
      </div>
      <main className="login-layout">
        <section className="login-intro">
          <span className="eyebrow">РОБОЧИЙ ПРОСТІР БАНКУ</span>
          <h1>
            Усе під контролем.
            <br />
            <span>В одному місці.</span>
          </h1>
          <p>
            Клієнти, операції та команда.
            <br />
            Єдиний простір для щоденної роботи.
          </p>
          <div className="login-preview" aria-hidden="true">
            <div className="preview-bar">
              <span />
              <span />
              <span />
              <i>OBS / Огляд</i>
            </div>
            <div className="preview-body">
              <div className="preview-nav">
                <i className="selected" />
                <i />
                <i />
                <i />
                <i />
              </div>
              <div className="preview-content">
                <div className="preview-title" />
                <div className="preview-cards">
                  <div>
                    <span>Компанії</span>
                    <b>248</b>
                    <i />
                  </div>
                  <div>
                    <span>Операції</span>
                    <b>1 042</b>
                    <i />
                  </div>
                </div>
                <div className="preview-chart">
                  <svg viewBox="0 0 320 80">
                    <path
                      d="M0 70 H320 M0 40 H320 M0 10 H320"
                      stroke="#e9eaed"
                      fill="none"
                    />
                    <path
                      d="M0 70 L35 62 L70 66 L105 42 L140 48 L175 20 L210 30 L245 12 L280 20 L320 5"
                      stroke="#2d5ce3"
                      strokeWidth="2.5"
                      fill="none"
                    />
                  </svg>
                </div>
                <div className="preview-row" />
                <div className="preview-row" />
              </div>
            </div>
          </div>
          <div className="login-trust">
            <Icon name="ShieldCheck" size={18} />
            <span>Захищений вхід · Підтвердження MFA · Контроль доступу</span>
          </div>
        </section>
        <section className="login-form-panel">
          <div className="login-form-wrap">
            <span className="login-icon">
              <Icon
                name={challenge ? "Fingerprint" : "LockKeyhole"}
                size={25}
              />
            </span>
            <h2>{challenge ? "Підтвердіть вхід" : "Вхід до бекофісу"}</h2>
            <p>
              {challenge
                ? "Введіть 6-значний код із застосунку автентифікації."
                : "Використайте свій робочий обліковий запис."}
            </p>
            {!challenge && (
              <div className="segmented">
                <button
                  className={method === "LOCAL" ? "selected" : ""}
                  onClick={() => setMethod("LOCAL")}
                >
                  Email і пароль
                </button>
                <button
                  className={method === "AD" ? "selected" : ""}
                  onClick={() => setMethod("AD")}
                >
                  Active Directory
                </button>
              </div>
            )}
            <form onSubmit={submit}>
              {!challenge ? (
                <>
                  <label className="form-field">
                    <span>Робочий email</span>
                    <div className="input-icon">
                      <Icon name="Mail" />
                      <input
                        name="email"
                        type="email"
                        placeholder="name@bank.ua"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        autoComplete="username"
                      />
                    </div>
                  </label>
                  <label className="form-field">
                    <span>Пароль</span>
                    <div className="input-icon">
                      <Icon name="KeyRound" />
                      <input
                        name="password"
                        type={visible ? "text" : "password"}
                        placeholder="Введіть пароль"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={
                          visible ? "Приховати пароль" : "Показати пароль"
                        }
                        onClick={() => setVisible(!visible)}
                      >
                        <Icon name={visible ? "EyeOff" : "Eye"} size={17} />
                      </button>
                    </div>
                  </label>
                </>
              ) : (
                <>
                  {!verifiedUser &&
                    challenge.status === "MFA_ENROLLMENT_REQUIRED" && (
                      <div className="enrollment-box">
                        <p>
                          Спочатку додайте обліковий запис у свій застосунок
                          автентифікації.
                        </p>
                        {!enrollment ? (
                          <button
                            type="button"
                            className="button secondary"
                            onClick={setup}
                            disabled={busy}
                          >
                            Налаштувати MFA
                          </button>
                        ) : (
                          <>
                            <span className="field-caption">
                              Ключ налаштування
                            </span>
                            <code>{enrollment.secret}</code>
                            <a
                              className="text-button"
                              href={enrollment.otpauthUri}
                            >
                              Відкрити застосунок{" "}
                              <Icon name="ExternalLink" size={14} />
                            </a>
                          </>
                        )}
                      </div>
                    )}
                  {!verifiedUser &&
                    enrollment &&
                    challenge.enrollmentCodeRequired && (
                      <label className="form-field">
                        <span>Код реєстрації від адміністратора</span>
                        <input
                          name="enrollment-code"
                          placeholder="XXXX-XXXX-XXXX-XXXX"
                          value={enrollmentCode}
                          onChange={(e) => setEnrollmentCode(e.target.value)}
                          maxLength={64}
                          required
                          autoComplete="off"
                        />
                      </label>
                    )}
                  {!verifiedUser &&
                    enrollment &&
                    challenge.newPasswordRequired && (
                      <>
                        <label className="form-field">
                          <span>Новий пароль, від 14 символів</span>
                          <input
                            name="new-password"
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            minLength={14}
                            maxLength={128}
                            required
                            autoComplete="new-password"
                          />
                        </label>
                        <label className="form-field">
                          <span>Повторіть новий пароль</span>
                          <input
                            name="repeat-password"
                            type="password"
                            value={repeated}
                            onChange={(e) => setRepeated(e.target.value)}
                            minLength={14}
                            maxLength={128}
                            required
                            autoComplete="new-password"
                          />
                        </label>
                      </>
                    )}
                  {!verifiedUser && (
                    <label className="form-field">
                      <span>Код підтвердження</span>
                      <input
                        className="otp-input"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        placeholder="000000"
                        value={code}
                        onChange={(e) =>
                          setCode(e.target.value.replace(/\D/g, ""))
                        }
                        required
                        autoComplete="one-time-code"
                        autoFocus
                      />
                    </label>
                  )}
                </>
              )}
              {error && (
                <div className="error-message" role="alert">
                  <Icon name="AlertCircle" size={17} />
                  {error}
                </div>
              )}
              <button
                className="button primary login-submit"
                disabled={
                  busy ||
                  (!verifiedUser &&
                    challenge?.status === "MFA_ENROLLMENT_REQUIRED" &&
                    !enrollment)
                }
              >
                {busy ? (
                  <Icon name="LoaderCircle" className="spin" />
                ) : (
                  <>
                    {verifiedUser
                      ? "Повторити відкриття бекофісу"
                      : challenge
                        ? "Підтвердити"
                        : "Увійти"}
                    <Icon name="ArrowRight" />
                  </>
                )}
              </button>
            </form>
            {!challenge ? (
              <>
                <div className="or-divider">
                  <span>або</span>
                </div>
                <a
                  href={authApi.entraUrl()}
                  className="button secondary entra-button"
                >
                  <span className="microsoft-mark">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  Продовжити з Microsoft
                </a>
                <button className="demo-link" onClick={onDemo}>
                  Переглянути демонстраційний режим
                  <Icon name="ArrowRight" size={15} />
                </button>
              </>
            ) : (
              <button
                className="demo-link"
                onClick={() => {
                  setChallenge(null);
                  setEnrollment(null);
                  clearEnrollment();
                  setVerifiedUser(null);
                  setError("");
                }}
              >
                Повернутися до входу
              </button>
            )}
            <div className="login-support">
              <Icon name="CircleHelp" size={16} />
              <span>Потрібен доступ? Зверніться до адміністратора банку.</span>
            </div>
          </div>
        </section>
      </main>
      <footer className="login-footer">
        <span>© {new Date().getFullYear()} OBS. Корпоративний бекофіс.</span>
        <span>Доступ лише для авторизованих працівників</span>
      </footer>
    </div>
  );
}
