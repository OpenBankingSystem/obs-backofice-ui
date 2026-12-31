import { describe, expect, it } from "vitest";
import { matrixSummary } from "../src/components/SignatureMatrixCard";
import { changeFacts, changeLabels } from "../src/lib/change-requests";

describe("change request review", () => {
  it("shows every submitted value, including ones without a label", () => {
    const facts = changeFacts({
      userId: "user-1",
      policy: {
        roles: ["OWNER", "VIEWER"],
        overrides: [
          { featureCode: "PAYMENTS", action: "CREATE", effect: "PERMISSION_EFFECT_ALLOW" },
        ],
      },
      personal: { phoneNum: "+380501234567" },
      unknownField: false,
    });
    expect(facts).toEqual([
      { label: "Користувач", value: "user-1" },
      { label: "Ролі", value: "OWNER, VIEWER" },
      { label: "Окремі дозволи 1 · Функція", value: "PAYMENTS" },
      { label: "Окремі дозволи 1 · Дія", value: "CREATE" },
      { label: "Окремі дозволи 1 · Рішення", value: "PERMISSION_EFFECT_ALLOW" },
      { label: "Телефон для активації", value: "+380501234567" },
      { label: "unknownField", value: "Ні" },
    ]);
  });

  it("names a reset of the signature rules and its reason", () => {
    expect(changeLabels.SIGNATURE_MATRIX_RESET).toBe("Скидання правил підписання");
    expect(changeFacts({ expectedRevision: 4, reason: "Директор звільнився" })).toEqual([
      { label: "Версія, яку змінюють", value: "4" },
      { label: "Підстава", value: "Директор звільнився" },
    ]);
    expect(matrixSummary({ revision: "4", configured: true, groups: 2, changePending: true })).toContain("чекає підписів");
    expect(matrixSummary({ revision: "5", configured: false, groups: 2, changePending: false })).toContain("не може підписувати");
  });

  it("shows an emptied list, because it removes rights or limits", () => {
    expect(changeFacts({ definition: { limits: [] } })).toEqual([
      { label: "Ліміти", value: "порожньо" },
    ]);
  });
});
