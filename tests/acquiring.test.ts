import { describe, expect, it } from "vitest";
import { basisPoints } from "../src/lib/acquiring";
import { canManageResource, canReadResource } from "../src/lib/access";

describe("acquiring", () => {
  it("reads a fee exactly and refuses impossible ones", () => {
    expect(basisPoints("1,5")).toBe(150);
    expect(basisPoints("0.05")).toBe(5);
    expect(basisPoints("100")).toBe(10_000);
    for (const wrong of ["", "-1", "100,01", "1,555", "abc"]) expect(basisPoints(wrong)).toBeNull();
  });
  it("lets readers see applications and only administrators decide", () => {
    for (const role of ["ADMIN", "SECURITY", "REGULATOR"]) expect(canReadResource("acquiring", [role], [])).toBe(true);
    expect(canManageResource("acquiring", ["ADMIN"], [])).toBe(true);
    expect(canManageResource("acquiring", ["SECURITY"], [])).toBe(false);
    expect(canReadResource("acquiring", ["MANAGER"], [])).toBe(false);
  });
});
