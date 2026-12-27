import { useState, type FormEvent } from "react";
import type { Field, Row } from "../data/resources";
import {
  decimalToMinor,
  minorToDecimal,
  type SalaryProduct,
} from "../data/salary-products";
import { Badge, Dialog, Empty, FormField, Icon, dateLabel, money } from "./ui";

type Props = {
  products: SalaryProduct[];
  onProducts: (products: SalaryProduct[]) => void;
  companies: Row[];
  clientId: string;
  demo: boolean;
  canManage: boolean;
  onNotify: (message: string) => void;
};

type ProductDraft = Omit<SalaryProduct, "monthlyFeeMinor" | "payrollFeeBps" | "minEmployees"> & {
  monthlyFee: string;
  payrollFee: string;
  minEmployees: string;
};

const catalogApiNote =
  "API каталогу карткових продуктів та умов договорів ще не підключено. У робочому режимі створення й редагування недоступні. Договори компанії доступні на окремій вкладці.";

function draftFor(product: SalaryProduct | null, clientId: string): ProductDraft {
  if (product) {
    const { monthlyFeeMinor, payrollFeeBps, minEmployees, ...rest } = product;
    return {
      ...rest,
      monthlyFee: minorToDecimal(monthlyFeeMinor),
      payrollFee: minorToDecimal(String(payrollFeeBps)),
      minEmployees: minEmployees === null ? "" : String(minEmployees),
    };
  }
  return {
    id: "",
    name: "",
    scope: "ALL",
    clientId,
    cardKind: "PHYSICAL",
    cardProductCode: "",
    providerCode: "",
    contractType: "Стандартний договір",
    contractNumber: "",
    monthlyFee: "0.00",
    payrollFee: "0.00",
    minEmployees: "",
    terms: "",
    validFrom: "",
    validUntil: "",
    state: "ACTIVE",
    currency: "UAH",
  };
}

export default function SalaryProducts({
  products,
  onProducts,
  companies,
  clientId,
  demo,
  canManage,
  onNotify,
}: Props) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SalaryProduct | null>(null);
  const [editing, setEditing] = useState(false);
  const [original, setOriginal] = useState<SalaryProduct | null>(null);
  const [values, setValues] = useState<ProductDraft>(() => draftFor(null, clientId));
  const [error, setError] = useState("");
  const canEdit = demo && canManage;

  function companyName(id: string): string {
    const company = companies.find((row) => row.id === id);
    return String(company?.legalName || company?.name || id || "Компанію не обрано");
  }

  const scoped = products.filter((product) =>
    filter === "general"
      ? product.scope === "ALL"
      : filter === "company"
        ? product.scope === "COMPANY" && product.clientId === clientId
        : true,
  );
  const visible = scoped.filter((product) =>
    [product.name, product.cardProductCode, product.providerCode, product.contractNumber, product.terms, product.scope === "ALL" ? "Усі компанії" : companyName(product.clientId)]
      .join(" ")
      .toLocaleLowerCase("uk-UA")
      .includes(query.trim().toLocaleLowerCase("uk-UA")),
  );

  function openForm(product: SalaryProduct | null) {
    if (!canEdit) return;
    setOriginal(product);
    setValues(draftFor(product, clientId));
    setError("");
    setSelected(null);
    setEditing(true);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    const monthlyFeeMinor = decimalToMinor(values.monthlyFee);
    const feeBps = decimalToMinor(values.payrollFee);
    if (monthlyFeeMinor === null || feeBps === null || BigInt(feeBps) > 10000n) {
      setError("Вкажіть невід’ємну суму та комісію від 0 до 100 %. Дозволено до двох знаків після коми.");
      return;
    }
    const minimum = values.minEmployees.trim();
    if (minimum && (!/^\d+$/.test(minimum) || !Number.isSafeInteger(Number(minimum)))) {
      setError("Мінімальна кількість працівників має бути цілим невід’ємним числом або залиште поле порожнім.");
      return;
    }
    if (values.scope === "COMPANY" && !companies.some((company) => company.id === values.clientId)) {
      setError("Оберіть компанію, для якої діятимуть індивідуальні умови.");
      return;
    }
    if (values.validUntil && values.validFrom && values.validUntil < values.validFrom) {
      setError("Дата завершення дії не може бути раніше дати початку.");
      return;
    }
    if (![values.name, values.cardProductCode, values.providerCode, values.contractType, values.contractNumber, values.terms].every((value) => value.trim())) {
      setError("Заповніть назву, продукт картки, банк, договір та умови.");
      return;
    }
    const { monthlyFee: _monthlyFee, payrollFee: _payrollFee, minEmployees: _minimum, ...data } = values;
    const product: SalaryProduct = {
      ...data,
      id: original?.id || `demo-salary-${crypto.randomUUID()}`,
      name: values.name.trim(),
      clientId: values.scope === "COMPANY" ? values.clientId : "",
      cardProductCode: values.cardProductCode.trim(),
      providerCode: values.providerCode.trim(),
      contractType: values.contractType.trim(),
      contractNumber: values.contractNumber.trim(),
      terms: values.terms.trim(),
      monthlyFeeMinor,
      payrollFeeBps: Number(feeBps),
      minEmployees: minimum ? Number(minimum) : null,
    };
    onProducts(original ? products.map((row) => row.id === original.id ? product : row) : [...products, product]);
    setEditing(false);
    onNotify(original ? "Умови демонстраційного зарплатного продукту оновлено" : "Демонстраційний зарплатний продукт додано");
  }

  const fields: Field[] = [
    { key: "name", label: "Назва зарплатного продукту", required: true },
    { key: "scope", label: "Для кого діє", required: true, type: "select", options: [{ value: "ALL", label: "Усі компанії" }, { value: "COMPANY", label: "Конкретна компанія" }] },
    ...(values.scope === "COMPANY" ? [{ key: "clientId", label: "Компанія", required: true, type: "select" as const, options: companies.map((company) => ({ value: company.id, label: companyName(company.id) })) }] : []),
    { key: "cardKind", label: "Вид картки", required: true, type: "select", options: [{ value: "PHYSICAL", label: "Фізична" }, { value: "VIRTUAL", label: "Віртуальна" }] },
    { key: "cardProductCode", label: "Код карткового продукту", required: true },
    { key: "providerCode", label: "Банк / код провайдера", required: true },
    { key: "contractType", label: "Тип договору", required: true },
    { key: "contractNumber", label: "Номер / код договору", required: true },
    { key: "currency", label: "Валюта", required: true, type: "select", options: ["UAH", "EUR", "USD"].map((value) => ({ value, label: value })) },
    { key: "monthlyFee", label: `Обслуговування картки / місяць, ${values.currency}`, required: true },
    { key: "payrollFee", label: "Комісія за зарахування, %", required: true },
    { key: "minEmployees", label: "Мінімум працівників за договором (необов’язково)" },
    { key: "validFrom", label: "Діє з", type: "date" },
    { key: "validUntil", label: "Діє до (необов’язково)", type: "date" },
    { key: "state", label: "Стан продукту", required: true, type: "select", options: [{ value: "ACTIVE", label: "Активний" }, { value: "INACTIVE", label: "Неактивний" }] },
    { key: "terms", label: "Умови картки та договору", type: "textarea", required: true },
  ];

  return (
    <>
      <div className="error-message" role="note">
        <Icon name="FileCheck2" />
        <span>{demo ? "Зарплатний проєкт — це картковий продукт та умови договору. Демонстраційні пропозиції можна створювати для всіх компаній або для окремої компанії." : catalogApiNote}</span>
      </div>
      <section className="panel resource-panel" aria-label="Каталог зарплатних продуктів">
        <div className="resource-toolbar">
          <div className="table-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>Усі продукти <span>{products.length}</span></button>
            <button className={filter === "general" ? "active" : ""} onClick={() => setFilter("general")}>Загальні</button>
            <button className={filter === "company" ? "active" : ""} disabled={!clientId} onClick={() => setFilter("company")}>Для обраної компанії</button>
          </div>
          <div className="table-controls">
            <label className="table-search">
              <Icon name="Search" size={16} />
              <input aria-label="Пошук зарплатних продуктів" placeholder="Назва, банк, договір…" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <button className="button primary" disabled={!canEdit} title={!demo ? catalogApiNote : !canManage ? "Недостатньо прав для керування зарплатними продуктами" : undefined} onClick={() => openForm(null)}><Icon name="Plus" size={16} />Додати продукт</button>
          </div>
        </div>
        {visible.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Продукт та картка</th><th>Доступність</th><th>Договір / банк</th><th>Обслуговування / місяць</th><th>Зарахування</th><th>Стан</th><th>Дії</th></tr></thead>
              <tbody>
                {visible.map((product) => (
                  <tr key={product.id}>
                    <td><button className="table-record-link" onClick={() => setSelected(product)}>{product.name}</button><div className="field-caption">{product.cardKind === "PHYSICAL" ? "Фізична картка" : "Віртуальна картка"} · {product.cardProductCode}</div></td>
                    <td>{product.scope === "ALL" ? "Усі компанії" : companyName(product.clientId)}</td>
                    <td>{product.contractNumber}<div className="field-caption">{product.providerCode}</div></td>
                    <td className="amount">{money(product.monthlyFeeMinor, product.currency)}</td>
                    <td>{minorToDecimal(String(product.payrollFeeBps)).replace(".", ",")} %</td>
                    <td><Badge value={product.state} /></td>
                    <td><button className="text-button" onClick={() => setSelected(product)}>Деталі</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="CreditCard" title={products.length ? "Продуктів за цими умовами не знайдено" : "Каталог продуктів порожній"} text={demo ? "Додайте картковий продукт і визначте його умови та доступність для компаній." : "У робочому режимі каталог буде доступний після підключення відповідного API."} />}
        <div className="table-footer"><span>Продуктів: {visible.length}</span><span>{filter === "company" && clientId ? companyName(clientId) : "Картки та договірні умови"}</span></div>
      </section>
      {selected && (
        <Dialog wide title={selected.name} subtitle={selected.scope === "ALL" ? "Загальний зарплатний продукт" : companyName(selected.clientId)} onClose={() => setSelected(null)}>
          <div className="detail-body">
            <Badge value={selected.state} />
            <dl className="details-grid">
              <div><dt>Вид картки</dt><dd>{selected.cardKind === "PHYSICAL" ? "Фізична" : "Віртуальна"}</dd></div>
              <div><dt>Код карткового продукту</dt><dd>{selected.cardProductCode}</dd></div>
              <div><dt>Банк / провайдер</dt><dd>{selected.providerCode}</dd></div>
              <div><dt>Доступний для</dt><dd>{selected.scope === "ALL" ? "Усіх компаній" : companyName(selected.clientId)}</dd></div>
              <div><dt>Тип договору</dt><dd>{selected.contractType}</dd></div>
              <div><dt>Номер / код договору</dt><dd>{selected.contractNumber}</dd></div>
              <div><dt>Обслуговування картки / місяць</dt><dd>{money(selected.monthlyFeeMinor, selected.currency)}</dd></div>
              <div><dt>Комісія за зарахування</dt><dd>{minorToDecimal(String(selected.payrollFeeBps)).replace(".", ",")} %</dd></div>
              <div><dt>Мінімум працівників за договором</dt><dd>{selected.minEmployees === null ? "Не зазначено" : selected.minEmployees}</dd></div>
              <div><dt>Валюта</dt><dd>{selected.currency}</dd></div>
              <div><dt>Діє з</dt><dd>{dateLabel(selected.validFrom)}</dd></div>
              <div><dt>Діє до</dt><dd>{selected.validUntil ? dateLabel(selected.validUntil) : "Без кінцевої дати"}</dd></div>
            </dl>
            <section className="detail-section"><h3>Умови картки та договору</h3><p style={{ whiteSpace: "pre-wrap" }}>{selected.terms}</p></section>
          </div>
          <div className="dialog-actions"><button className="button secondary" onClick={() => setSelected(null)}>Закрити</button><button className="button primary" disabled={!canEdit} title={!demo ? catalogApiNote : !canManage ? "Недостатньо прав" : undefined} onClick={() => openForm(selected)}>Редагувати умови</button></div>
        </Dialog>
      )}
      {editing && (
        <Dialog wide title={original ? "Редагувати зарплатний продукт" : "Додати зарплатний продукт"} subtitle="Картка, договір та умови. Обов’язкові поля позначено зірочкою." onClose={() => setEditing(false)}>
          <form onSubmit={save}>
            <div className="form-body">
              <div className="form-grid">{fields.map((field) => <FormField key={field.key} field={field} value={values[field.key as keyof ProductDraft]} onChange={(value) => setValues((draft) => ({ ...draft, [field.key]: value }))} />)}</div>
              <p className="field-caption">Суми вводяться у валюті продукту, комісія — у відсотках, до двох знаків після коми. Необов’язковий мінімум працівників описує умови договору.</p>
              {error && <div className="error-message" role="alert"><Icon name="AlertCircle" /><span>{error}</span></div>}
            </div>
            <div className="dialog-actions"><button type="button" className="button secondary" onClick={() => setEditing(false)}>Скасувати</button><button type="submit" className="button primary">{original ? "Зберегти умови" : "Створити продукт"}</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}
