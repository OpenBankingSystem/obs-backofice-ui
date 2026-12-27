/** Card and contract offers. This catalog is separate from payroll runs. */
export interface SalaryProduct {
  id: string;
  name: string;
  scope: "ALL" | "COMPANY";
  clientId: string;
  cardKind: "PHYSICAL" | "VIRTUAL";
  cardProductCode: string;
  providerCode: string;
  contractType: string;
  contractNumber: string;
  monthlyFeeMinor: string;
  payrollFeeBps: number;
  minEmployees: number | null;
  terms: string;
  validFrom: string;
  validUntil: string;
  state: "ACTIVE" | "INACTIVE";
  currency: string;
}

export const salaryProducts: SalaryProduct[] = [
  {
    id: "demo-salary-standard",
    name: "Стандарт",
    scope: "ALL",
    clientId: "",
    cardKind: "PHYSICAL",
    cardProductCode: "SALARY_STANDARD",
    providerCode: "DEMO_BANK",
    contractType: "Стандартний договір",
    contractNumber: "ЗП-STD-2026",
    monthlyFeeMinor: "0",
    payrollFeeBps: 30,
    minEmployees: null,
    terms: "Демонстраційні умови. Фізична дебетова картка, без плати за обслуговування. Комісія за зарахування — 0,30 % від суми. Доступний усім компаніям.",
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    state: "ACTIVE",
    currency: "UAH",
  },
  {
    id: "demo-salary-premium",
    name: "Преміум",
    scope: "ALL",
    clientId: "",
    cardKind: "PHYSICAL",
    cardProductCode: "SALARY_PREMIUM",
    providerCode: "DEMO_BANK",
    contractType: "Преміальний договір",
    contractNumber: "ЗП-PRM-2026",
    monthlyFeeMinor: "9900",
    payrollFeeBps: 20,
    minEmployees: null,
    terms: "Демонстраційні умови. Преміальна фізична картка; обслуговування — 99,00 грн на місяць за картку, зарахування — 0,20 %. Послуги та ліміти визначаються договором.",
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    state: "ACTIVE",
    currency: "UAH",
  },
  {
    id: "demo-salary-obrii-team",
    name: "Обрій · Командний",
    scope: "COMPANY",
    clientId: "demo-company-1",
    cardKind: "PHYSICAL",
    cardProductCode: "OBRII_SALARY",
    providerCode: "DEMO_BANK",
    contractType: "Індивідуальний договір компанії",
    contractNumber: "ЗП-ОБР-2026/104",
    monthlyFeeMinor: "0",
    payrollFeeBps: 15,
    minEmployees: 20,
    terms: "Демонстраційні індивідуальні умови ТОВ «Обрій». Фізичні картки без щомісячної плати, зарахування — 0,15 %. У договорі зазначено щонайменше 20 учасників.",
    validFrom: "2026-09-01",
    validUntil: "2027-08-31",
    state: "ACTIVE",
    currency: "UAH",
  },
  {
    id: "demo-salary-obrii-digital",
    name: "Обрій · Digital",
    scope: "COMPANY",
    clientId: "demo-company-1",
    cardKind: "VIRTUAL",
    cardProductCode: "OBRII_VIRTUAL",
    providerCode: "DEMO_BANK",
    contractType: "Додаткова угода",
    contractNumber: "ЗП-ОБР-2026/104-Д1",
    monthlyFeeMinor: "0",
    payrollFeeBps: 10,
    minEmployees: null,
    terms: "Демонстраційні умови для ТОВ «Обрій». Віртуальна картка, обслуговування — 0 грн, зарахування — 0,10 %. Не потребує фізичного випуску картки.",
    validFrom: "2026-10-01",
    validUntil: "2027-08-31",
    state: "ACTIVE",
    currency: "UAH",
  },
];

export function productsForCompany(
  products: SalaryProduct[],
  clientId: string,
): SalaryProduct[] {
  return products.filter(
    (product) =>
      product.state === "ACTIVE" &&
      (product.scope === "ALL" ||
        (Boolean(clientId) && product.clientId === clientId)),
  );
}

/** Parse a non-negative decimal amount without floating-point rounding. */
export function decimalToMinor(value: string): string | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))).toString();
}

export function minorToDecimal(value: string): string {
  if (!/^\d+$/.test(value)) return "";
  const minor = BigInt(value);
  return `${minor / 100n}.${(minor % 100n).toString().padStart(2, "0")}`;
}
