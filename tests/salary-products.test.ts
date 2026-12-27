import { describe, expect, it } from "vitest";
import { decimalToMinor, minorToDecimal, productsForCompany, salaryProducts, type SalaryProduct } from "../src/data/salary-products";

describe("salary card and contract product catalog", () => {
  it("offers active general products plus matching company offers", () => {
    expect(productsForCompany(salaryProducts, "demo-company-1").map((product) => product.id)).toEqual(salaryProducts.map((product) => product.id));
    expect(productsForCompany(salaryProducts, "demo-company-2").map((product) => product.id)).toEqual(["demo-salary-standard", "demo-salary-premium"]);
  });

  it("never offers inactive or another company's products", () => {
    const rows: SalaryProduct[] = [
      { ...salaryProducts[0], state: "INACTIVE" },
      { ...salaryProducts[2], clientId: "other-company" },
      salaryProducts[1],
    ];
    expect(productsForCompany(rows, "demo-company-1")).toEqual([salaryProducts[1]]);
    expect(productsForCompany(salaryProducts, "")).toEqual(salaryProducts.slice(0, 2));
  });
});

describe("exact product fee amounts", () => {
  it("keeps fractional fees and large currency amounts exact", () => {
    expect(decimalToMinor("0.29")).toBe("29");
    expect(decimalToMinor("99,90")).toBe("9990");
    expect(decimalToMinor("9007199254740993.07")).toBe("900719925474099307");
    expect(minorToDecimal("900719925474099307")).toBe("9007199254740993.07");
    expect(minorToDecimal("15")).toBe("0.15");
  });

  it("rejects ambiguous, negative, exponent, and over-precise fees", () => {
    for (const value of ["", "-1", "1.001", "1e3", "1,2,3", "NaN", "Infinity"]) {
      expect(decimalToMinor(value), value).toBeNull();
    }
    expect(decimalToMinor(" 12.3 ")).toBe("1230");
    expect(decimalToMinor("0")).toBe("0");
  });
});
