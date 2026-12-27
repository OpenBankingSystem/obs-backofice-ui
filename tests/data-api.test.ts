import { beforeEach, describe, expect, it, vi } from "vitest";
import { resources } from "../src/data/resources";
import type { Resource } from "../src/data/resources";
import { apiRequest, authApi } from "../src/lib/api";
import { extractRows, loadResource, saveResource } from "../src/lib/data-api";

vi.mock("../src/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/api")>();
  return {
    ...original,
    apiRequest: vi.fn(),
    authApi: {
      ...original.authApi,
      createEmployee: vi.fn(),
      updateEmployeeRoles: vi.fn(),
    },
  };
});
const resource = (id: string) =>
  resources.find((item) => item.id === id) as Resource;
const request = vi.mocked(apiRequest);
const company = {
  clientId: "company-1",
  revision: "9007199254740993",
  state: "CLIENT_STATE_ACTIVE",
  details: {
    kind: "CLIENT_KIND_LIMITED_LIABILITY",
    legalName: "Компанія",
    shortName: "Назва",
    identifier: {
      countryCode: "UA",
      scheme: "IDENTIFIER_SCHEME_EDRPOU",
      value: "00123456",
    },
    bankReference: { providerCode: "BANK", bankClientId: "00001" },
    resident: false,
    email: "company@example.test",
    registration: { number: "000012", date: { year: 2020, month: 1, day: 2 } },
    taxation: { taxId: "00123456" },
    legalAddress: {
      countryCode: "UA",
      city: "Київ",
      street: "Хрещатик",
      building: "1",
      postalCode: "01001",
    },
    postalAddress: { countryCode: "UA", city: "Львів" },
    additionalActivities: [{ code: "62.01", name: "Програмування" }],
  },
};

beforeEach(() => vi.clearAllMocks());

describe("resource DTO normalization", () => {
  it("keeps exact money, leading zero identifiers and int64 revisions", () => {
    const [row] = extractRows({ clients: [company] }, "companies");
    expect(row.id).toBe("company-1");
    expect(row.identifier).toBe("00123456");
    expect(row.revision).toBe("9007199254740993");
    expect(row.state).toBe("ACTIVE");
    expect(row.resident).toBe(false);
    expect(row._raw).toBe(company);
    const [account] = extractRows(
      {
        accounts: [
          {
            id: "account-1",
            revision: "9007199254740993",
            data: {
              balance: "-9223372036854775808",
              accountNumber: "UA00001",
              currencyCode: "UAH",
            },
          },
        ],
      },
      "accounts",
    );
    expect(account.balanceMinor).toBe("-9223372036854775808");
    expect(account.iban).toBe("UA00001");
  });

  it("chooses each resource identity rather than its associated user identity", () => {
    const [membership] = extractRows(
      {
        memberships: [
          {
            profileId: "membership-1",
            userId: "user-1",
            legalEntityId: "company-1",
            policy: { roles: ["OWNER"] },
            status: "MEMBERSHIP_STATUS_ACTIVE",
          },
        ],
      },
      "memberships",
    );
    expect(membership.id).toBe("membership-1");
    const [block] = extractRows(
      { blocks: [{ blockId: "block-1", userId: "user-1" }] },
      "antifraud",
    );
    expect(block.id).toBe("block-1");
    const [onboarding] = extractRows(
      { onboardingId: "process-1", userId: "user-1" },
      "onboarding",
    );
    expect(onboarding.id).toBe("process-1");
  });

  it("reads BFF employee pages and retains business pagination", async () => {
    request.mockResolvedValueOnce({
      content: [
        {
          employeeId: "employee-1",
          roles: ["SECURITY"],
          displayName: "Працівник",
        },
      ],
      last: false,
    });
    const page = await loadResource(resource("employees"), undefined, "", 2);
    expect(request).toHaveBeenCalledWith("/api/backoffice/v1/employees", {
      query: { page: 2, size: 50 },
    });
    expect(page.rows[0].id).toBe("employee-1");
    expect(page.hasNext).toBe(true);
  });

  it("does not manufacture a general onboarding list", async () => {
    await expect(
      loadResource(resource("onboarding"), "company-1"),
    ).rejects.toMatchObject({ code: "LIST_NOT_SUPPORTED" });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("resource mutation boundaries", () => {
  it("omits immutable company fields and preserves unedited full replacement details", async () => {
    const [original] = extractRows(company, "companies");
    request.mockResolvedValueOnce(company);
    await saveResource(
      resource("companies"),
      {
        legalName: "Нова назва",
        shortName: "",
        city: "Одеса",
        kind: "SOLE_PROPRIETOR",
        identifier: "99999999",
        providerCode: "OTHER",
      },
      original,
      "",
      "stable-key",
    );
    const [path, options] = request.mock.calls[0];
    expect(path).toBe("/api/backoffice/v1/companies/company-1/details");
    expect(options).toMatchObject({
      method: "PUT",
      idempotencyKey: "stable-key",
      body: { expectedRevision: "9007199254740993" },
    });
    const details = (options?.body as { details: Record<string, unknown> })
      .details;
    expect(details).not.toHaveProperty("kind");
    expect(details).not.toHaveProperty("identifier");
    expect(details).not.toHaveProperty("bankReference");
    expect(details).not.toHaveProperty("shortName");
    expect(details).toMatchObject({
      legalName: "Нова назва",
      resident: false,
      taxation: company.details.taxation,
      registration: company.details.registration,
      postalAddress: company.details.postalAddress,
      additionalActivities: company.details.additionalActivities,
      legalAddress: {
        countryCode: "UA",
        city: "Одеса",
        street: "Хрещатик",
        building: "1",
        postalCode: "01001",
      },
    });
    expect(company.details.legalAddress.city).toBe("Київ");
  });

  it("maps company creation to full registry enums and nested immutable identifiers", async () => {
    request.mockResolvedValueOnce(company);
    await saveResource(
      resource("companies"),
      {
        legalName: "Компанія",
        kind: "LIMITED_LIABILITY_COMPANY",
        identifier: "00123456",
        providerCode: "BANK",
        bankClientId: "00001",
        resident: false,
      },
      null,
      "",
      "create-key",
    );
    expect(request).toHaveBeenCalledWith(
      "/api/backoffice/v1/companies",
      expect.objectContaining({
        method: "POST",
        body: {
          legalName: "Компанія",
          resident: false,
          kind: "CLIENT_KIND_LIMITED_LIABILITY",
          identifier: {
            countryCode: "UA",
            scheme: "IDENTIFIER_SCHEME_EDRPOU",
            value: "00123456",
          },
          bankReference: { providerCode: "BANK", bankClientId: "00001" },
        },
      }),
    );
  });

  it("provisions identity then profile with stable separate operation keys", async () => {
    request
      .mockResolvedValueOnce({ userId: "user-1" })
      .mockResolvedValueOnce({
        userId: "user-1",
        personal: { firstName: "Ірина" },
        version: "1",
      });
    await saveResource(
      resource("customer-users"),
      {
        sourceSystem: "CRM",
        sourceSubjectId: "opaque-id",
        firstName: "Ірина",
        email: "user@example.test",
      },
      null,
      "",
      "request-1",
    );
    expect(request.mock.calls[0]).toEqual([
      "/api/backoffice/v1/customer-users/identities",
      {
        method: "POST",
        body: { sourceSystem: "CRM", sourceSubjectId: "opaque-id" },
        idempotencyKey: "request-1:identity",
      },
    ]);
    expect(request.mock.calls[1]).toEqual([
      "/api/backoffice/v1/customer-users",
      {
        method: "POST",
        body: {
          userId: "user-1",
          personal: { firstName: "Ірина", email: "user@example.test" },
        },
        idempotencyKey: "request-1:profile",
      },
    ]);
  });

  it("patches only changed personal fields without including identity provisioning metadata", async () => {
    const [original] = extractRows(
      {
        userId: "user-1",
        version: "9007199254740993",
        personal: {
          firstName: "Ірина",
          email: "old@example.test",
          passportNum: "001234",
        },
      },
      "customer-users",
    );
    request.mockResolvedValueOnce({
      userId: "user-1",
      version: "9007199254740994",
      personal: { email: "new@example.test" },
    });
    await saveResource(
      resource("customer-users"),
      { firstName: "Ірина", email: "new@example.test", sourceSystem: "CRM" },
      original,
      "",
      "edit-key",
    );
    expect(request.mock.calls[0][1]?.body).toEqual({
      expectedVersion: "9007199254740993",
      personal: { email: "new@example.test" },
      updateMask: "email",
    });
  });

  it("preserves membership overrides, validity start and multiple unchanged roles", async () => {
    const raw = {
      profileId: "profile-1",
      userId: "user-1",
      legalEntityId: "company-1",
      revision: "10",
      status: "MEMBERSHIP_STATUS_ACTIVE",
      policy: {
        roles: ["OWNER", "APPROVER"],
        overrides: [
          {
            featureCode: "PAYMENTS",
            action: "READ",
            effect: "PERMISSION_EFFECT_DENY",
          },
        ],
        validFrom: "2026-01-01T00:00:00Z",
        positionDisplayName: "Директор",
      },
    };
    const [original] = extractRows(raw, "memberships");
    request.mockResolvedValueOnce(raw);
    await saveResource(
      resource("memberships"),
      { role: "OWNER", positionDisplayName: "Власник" },
      original,
      "company-1",
      "membership-key",
    );
    expect(request.mock.calls[0][1]?.body).toEqual({
      expectedRevision: "10",
      status: "MEMBERSHIP_STATUS_ACTIVE",
      policy: { ...raw.policy, positionDisplayName: "Власник" },
    });
  });

  it("sends employee updates only to Auth roles, preserving extra unchanged roles", async () => {
    const [original] = extractRows(
      {
        employeeId: "employee-1",
        roles: ["ADMIN", "SECURITY"],
        displayName: "Працівник",
      },
      "employees",
    );
    vi.mocked(authApi.updateEmployeeRoles).mockResolvedValueOnce({
      id: "employee-1",
      roles: ["ADMIN", "SECURITY"],
    } as never);
    await saveResource(
      resource("employees"),
      {
        role: "ADMIN",
        displayName: "Змінене ім’я",
        email: "changed@example.test",
      },
      original,
      "",
      "unused-key",
    );
    expect(authApi.updateEmployeeRoles).toHaveBeenCalledWith("employee-1", [
      "ADMIN",
      "SECURITY",
    ]);
    expect(request).not.toHaveBeenCalled();
  });
});
