import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ApiModule = typeof import("../src/lib/api");
type RequestCall = { path: string; options: RequestInit; headers: Headers };
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const employee = {
  employeeId: "employee-1",
  email: "worker@example.test",
  roles: ["MANAGER"],
  authenticatedAt: "2026-10-13T08:00:00Z",
};
let api: ApiModule;
let calls: RequestCall[];
let csrfVersion: number;
let tokenCount: number;
let authenticated: boolean;
let businessResponse: (call: RequestCall) => Response | Promise<Response>;
let tokenGate: (() => Promise<void>) | undefined;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", "");
  vi.stubEnv("VITE_AUTH_BASE_URL", "");
  api = await import("../src/lib/api");
  calls = [];
  csrfVersion = 1;
  tokenCount = 0;
  authenticated = true;
  tokenGate = undefined;
  businessResponse = () => json({ clients: [], nextPageToken: "" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, options: RequestInit = {}) => {
      const call = {
        path: String(input),
        options,
        headers: new Headers(options.headers),
      };
      calls.push(call);
      if (call.path.startsWith("/api/auth/")) {
        expect(options.credentials).toBe("include");
        expect(call.headers.get("Authorization")).toBeNull();
        if (call.path === "/api/auth/csrf")
          return json({
            headerName: "X-CSRF-TOKEN",
            token: `csrf-${csrfVersion}`,
          });
        if (options.method === "POST")
          expect(call.headers.get("X-CSRF-TOKEN")).toBe(`csrf-${csrfVersion}`);
        switch (call.path) {
          case "/api/auth/login":
            csrfVersion += 1;
            authenticated = false;
            return json({
              status: "MFA_ENROLLMENT_REQUIRED",
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
            });
          case "/api/auth/mfa/setup":
            return json({
              secret: "EXAMPLE-SECRET",
              otpauthUri: "otpauth://totp/Example",
            });
          case "/api/auth/mfa/verify":
            csrfVersion += 1;
            authenticated = true;
            return json(employee);
          case "/api/auth/me":
            return json(employee);
          case "/api/auth/token":
            tokenCount += 1;
            if (!authenticated)
              return json({ code: "AUTHENTICATION_REQUIRED" }, 401);
            if (tokenGate) await tokenGate();
            return json({
              accessToken: `opaque-${tokenCount}`,
              tokenType: "Bearer",
              audience: "obs-backoffice-api",
              expiresAt: new Date(Date.now() + 120_000).toISOString(),
            });
          case "/api/auth/logout":
            authenticated = false;
            csrfVersion += 1;
            return new Response(null, { status: 200 });
          default:
            throw new Error(`Unimplemented Auth fixture: ${call.path}`);
        }
      }
      expect(options.credentials).toBe("omit");
      expect(call.headers.get("X-CSRF-TOKEN")).toBeNull();
      expect(call.headers.get("Authorization")).toMatch(/^Bearer opaque-/);
      return businessResponse(call);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Auth cookie and CSRF flow", () => {
  it("rotates CSRF after the primary factor and MFA before issuing a business token", async () => {
    const challenge = await api.authApi.login(
      "worker@example.test",
      "example-password",
      "LOCAL",
    );
    expect(challenge.status).toBe("MFA_ENROLLMENT_REQUIRED");
    await api.authApi.setupMfa();
    await api.authApi.verifyMfa("123456", {
      enrollmentCode: "ABCD-EFGH-IJKL-MNOP",
      newPassword: "chosen by the employee",
    });
    await api.backofficeApi.companies();
    expect(JSON.parse(String(calls[4].options.body))).toEqual({
      code: "123456",
      enrollmentCode: "ABCD-EFGH-IJKL-MNOP",
      newPassword: "chosen by the employee",
    });
    expect(calls.map((call) => call.path)).toEqual([
      "/api/auth/csrf",
      "/api/auth/login",
      "/api/auth/csrf",
      "/api/auth/mfa/setup",
      "/api/auth/mfa/verify",
      "/api/auth/csrf",
      "/api/auth/token",
      "/api/backoffice/v1/companies",
    ]);
    expect(JSON.parse(String(calls[1].options.body))).toEqual({
      email: "worker@example.test",
      password: "example-password",
      method: "LOCAL",
    });
    expect(calls[1].headers.get("X-CSRF-TOKEN")).toBe("csrf-1");
    expect(calls[3].headers.get("X-CSRF-TOKEN")).toBe("csrf-2");
    expect(calls[4].headers.get("X-CSRF-TOKEN")).toBe("csrf-2");
    expect(calls[6].headers.get("X-CSRF-TOKEN")).toBe("csrf-3");
    expect(JSON.parse(String(calls[6].options.body))).toEqual({
      audience: "obs-backoffice-api",
    });
    expect(calls[7].options.credentials).toBe("omit");
    expect(calls[7].headers.get("Authorization")).toBe("Bearer opaque-1");
  });

  it("clears the memory token on logout and does not send it after the cookie session ends", async () => {
    await api.backofficeApi.companies();
    await api.authApi.logout();
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
    expect(tokenCount).toBe(2);
    expect(
      calls.filter((call) => call.path === "/api/backoffice/v1/companies"),
    ).toHaveLength(1);
    expect(
      calls.find((call) => call.path === "/api/auth/logout")?.options
        .credentials,
    ).toBe("include");
  });

  it("does not restore an in-flight token when logout changes the session generation", async () => {
    let release!: () => void;
    tokenGate = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const pending = api.authApi.refresh().catch((error) => error);
    await vi.waitFor(() => expect(tokenCount).toBe(1));
    await api.authApi.logout();
    release();
    expect(await pending).toMatchObject({
      status: 401,
      code: "SESSION_EXPIRED",
    });
    tokenGate = undefined;
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      code: "AUTHENTICATION_REQUIRED",
    });
    expect(
      calls.some((call) => call.path === "/api/backoffice/v1/companies"),
    ).toBe(false);
  });
});

describe("Business Bearer renewal", () => {
  it("shares a single token issuance across concurrent protected reads", async () => {
    let release!: () => void;
    tokenGate = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const reads = Promise.all([
      api.backofficeApi.companies(),
      api.backofficeApi.companies(),
      api.backofficeApi.companies(),
    ]);
    await vi.waitFor(() => expect(tokenCount).toBe(1));
    release();
    await reads;
    expect(tokenCount).toBe(1);
    expect(calls.filter((call) => call.path === "/api/auth/csrf")).toHaveLength(
      1,
    );
    expect(
      calls.filter((call) => call.path === "/api/backoffice/v1/companies"),
    ).toHaveLength(3);
  });

  it("renews on a 401 and retries the business request at most once", async () => {
    await api.authApi.refresh();
    businessResponse = () => json({ code: "AUTHENTICATION_REQUIRED" }, 401);
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
    expect(tokenCount).toBe(2);
    const businessCalls = calls.filter(
      (call) => call.path === "/api/backoffice/v1/companies",
    );
    expect(businessCalls).toHaveLength(2);
    expect(businessCalls[0].headers.get("Authorization")).toBe(
      "Bearer opaque-1",
    );
    expect(businessCalls[1].headers.get("Authorization")).toBe(
      "Bearer opaque-2",
    );
  });

  it("does not renew a token or retry on a 403 permission error", async () => {
    await api.authApi.refresh();
    businessResponse = () => json({ code: "ACCESS_DENIED" }, 403);
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 403,
      code: "ACCESS_DENIED",
    });
    expect(tokenCount).toBe(1);
    expect(
      calls.filter((call) => call.path === "/api/backoffice/v1/companies"),
    ).toHaveLength(1);
  });
});

describe("Error decoding and cancellation", () => {
  it("rejects malformed successful JSON without exposing the raw server body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<html>private upstream diagnostic</html>", {
            status: 200,
          }),
      ),
    );
    await expect(api.authApi.me()).rejects.toMatchObject({
      status: 200,
      code: "INVALID_RESPONSE",
    });
    await expect(api.authApi.me()).rejects.not.toThrow(
      "private upstream diagnostic",
    );
  });

  it("keeps HTTP failure status when the error body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response("private proxy diagnostic", { status: 503 }),
      ),
    );
    await expect(api.authApi.me()).rejects.toMatchObject({
      status: 503,
      code: "HTTP_503",
    });
    await expect(api.authApi.me()).rejects.not.toThrow(
      "private proxy diagnostic",
    );
  });

  it("preserves structured field errors and omits invalid error values", async () => {
    await api.authApi.refresh();
    businessResponse = () =>
      json(
        {
          code: "VALIDATION_FAILED",
          errors: { displayName: "must not be blank", unrelated: 123 },
        },
        400,
      );
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_FAILED",
      errors: { displayName: "must not be blank" },
    });
  });

  it("does not issue a token for an already cancelled protected request", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      api.apiRequest("/api/backoffice/v1/companies", {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "REQUEST_ABORTED" });
    expect(calls).toHaveLength(0);
  });
});

describe("Session expiry subscription", () => {
  it("notifies when a protected request cannot renew an expired Auth session", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    authenticated = false;
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
    });
    expect(listener).toHaveBeenCalledOnce();
    expect(
      calls.some((call) => call.path === "/api/backoffice/v1/companies"),
    ).toBe(false);
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
    });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("notifies after repeated business 401, clears the bearer and supports unsubscribe", async () => {
    const listener = vi.fn();
    const unsubscribe = api.onSessionExpired(listener);
    await api.authApi.refresh();
    businessResponse = () => json({ code: "AUTHENTICATION_REQUIRED" }, 401);
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
    });
    expect(listener).toHaveBeenCalledOnce();
    expect(tokenCount).toBe(2);
    unsubscribe();
    businessResponse = () => json({ clients: [] });
    await api.backofficeApi.companies();
    expect(tokenCount).toBe(3);
    businessResponse = () => json({ code: "AUTHENTICATION_REQUIRED" }, 401);
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
    });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("does not treat a successful 401 token renewal as session expiry", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    await api.authApi.refresh();
    let first = true;
    businessResponse = () => {
      if (first) {
        first = false;
        return json({ code: "AUTHENTICATION_REQUIRED" }, 401);
      }
      return json({ clients: [] });
    };
    await api.backofficeApi.companies();
    expect(tokenCount).toBe(2);
    expect(listener).not.toHaveBeenCalled();
  });

  it("reports a change that waits for a second employee instead of a saved record", async () => {
    await api.authApi.refresh();
    businessResponse = () => json({ changeRequestId: "change-1", state: "PENDING" }, 202);
    await expect(
      api.apiRequest("/api/backoffice/v1/companies/1/memberships", { method: "POST", body: {} }),
    ).rejects.toBeInstanceOf(api.ChangeSubmitted);
    businessResponse = () => json({ commandId: "card-1" }, 202);
    await expect(
      api.apiRequest("/api/backoffice/v1/companies/1/cards/issue", { method: "POST", body: {} }),
    ).resolves.toEqual({ commandId: "card-1" });
  });

  it("does not notify for forbidden business calls or temporary service failures", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    await api.authApi.refresh();
    for (const status of [403, 503]) {
      businessResponse = () =>
        json(
          { code: status === 403 ? "ACCESS_DENIED" : "AUTH_UNAVAILABLE" },
          status,
        );
      await expect(api.backofficeApi.companies()).rejects.toMatchObject({
        status,
      });
    }
    expect(tokenCount).toBe(1);
    expect(listener).not.toHaveBeenCalled();
  });

  it("does not notify for a temporary Auth token issuance failure", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/csrf")
          ? json({ headerName: "X-CSRF-TOKEN", token: "csrf" })
          : json({ code: "AUTH_UNAVAILABLE" }, 503),
      ),
    );
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 503,
    });
    expect(listener).not.toHaveBeenCalled();
  });

  it("does not notify for rejected login, MFA, or explicit Auth refresh", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/csrf")
          ? json({ headerName: "X-CSRF-TOKEN", token: "csrf" })
          : json({ code: "AUTHENTICATION_FAILED" }, 401),
      ),
    );
    await expect(
      api.authApi.login("worker@example.test", "example-password"),
    ).rejects.toMatchObject({ status: 401 });
    await expect(api.authApi.verifyMfa("123456")).rejects.toMatchObject({
      status: 401,
    });
    await expect(api.authApi.refresh()).rejects.toMatchObject({ status: 401 });
    expect(listener).not.toHaveBeenCalled();
  });

  it("allows a fresh completed MFA session to report its own later expiry", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    authenticated = false;
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
    });
    await api.authApi.verifyMfa("123456");
    authenticated = false;
    await expect(api.backofficeApi.companies()).rejects.toMatchObject({
      status: 401,
    });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("does not expire a fresh MFA session because an older pending token response became stale", async () => {
    const listener = vi.fn();
    api.onSessionExpired(listener);
    let release!: () => void;
    tokenGate = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const staleRequest = api.backofficeApi.companies().catch((error) => error);
    await vi.waitFor(() => expect(tokenCount).toBe(1));
    await api.authApi.verifyMfa("123456");
    release();
    expect(await staleRequest).toMatchObject({ code: "SESSION_EXPIRED" });
    expect(listener).not.toHaveBeenCalled();
    tokenGate = undefined;
    await api.backofficeApi.companies();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("Activity report business endpoints", () => {
  const scope = {
    clientId: "01944852-4c86-7ccd-a339-4a02d7e61355",
    userId: "01944852-4c87-7b65-afa9-f367e39a8011",
    from: "2024-04-01",
    to: "2024-04-30",
  };
  const row = {
    clientId: scope.clientId,
    userId: scope.userId,
    occurredAt: "2024-04-02T18:00:00Z",
    action: "PAYMENT_CREATED",
    outcome: "SUCCESS",
    channel: "WEB",
  };
  const report = {
    ...scope, rows: [row], counts: [{ action: row.action, outcome: row.outcome, events: 1 }],
    events: 1, activeUsers: 1, logins: 0, profileAccesses: 0,
  };
  it("posts the selected scope and cursor in the body with the existing business token", async () => {
    const { fetchActivityReport } = await import("../src/lib/activity-report");
    businessResponse = () => json(report);
    expect(await fetchActivityReport(scope, "cursor-2")).toEqual(report);
    const last = calls.at(-1)!;
    expect(last.path).toBe("/api/backoffice/v1/reports/activity");
    expect(last.options.method).toBe("POST");
    expect(last.options.cache).toBe("no-store");
    expect(last.headers.get("Authorization")).toBe("Bearer opaque-1");
    expect(JSON.parse(String(last.options.body))).toEqual({
      ...scope, size: 25, pageToken: "cursor-2",
    });
  });

  it("does not show a mismatched result or an out-of-scope event", async () => {
    const { fetchActivityReport } = await import("../src/lib/activity-report");
    for (const payload of [
      { ...report, from: "2024-03-01" },
      { ...report, rows: [{ ...row, userId: scope.clientId }] },
      { ...report, rows: [{ ...row, clientId: undefined }] },
      { ...report, rows: [{ ...row, channel: null }] },
      { ...report, counts: [{ action: "USER_LOGIN" }] },
      { ...report, events: null },
    ]) {
      businessResponse = () => json(payload);
      await expect(fetchActivityReport(scope)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }
  });

  it("exports the full selection as CSV preserving the UTF-8 BOM across token renewal", async () => {
    const { fetchActivityCsv } = await import("../src/lib/activity-report");
    const bytes = new TextEncoder().encode("\uFEFFДія;Канал\r\nUSER_LOGIN;WEB\r\n");
    businessResponse = call => call.headers.get("Authorization") === "Bearer opaque-1"
      ? json({code: "AUTHENTICATION_REQUIRED"}, 401)
      : new Response(bytes, { headers: { "Content-Type": "text/csv;charset=UTF-8" } });
    const page = { ...scope, pageToken: "never-export-a-page", size: 25 };
    const file = await fetchActivityCsv(page);
    const last = calls.at(-1)!;
    expect(last.path).toBe("/api/backoffice/v1/reports/activity.csv");
    expect(last.options.method).toBe("POST");
    expect(last.headers.get("Accept")).toContain("text/csv");
    expect(last.headers.get("Content-Type")).toBe("application/json");
    expect(last.headers.get("Authorization")).toBe("Bearer opaque-2");
    expect(JSON.parse(String(last.options.body))).toEqual(scope);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  });

  it("rejects non-CSV, empty, and unsuccessful downloads without exposing error bodies", async () => {
    const { fetchActivityCsv } = await import("../src/lib/activity-report");
    for (const response of [
      json({content: "not a CSV"}),
      new Response("<html>diagnostics</html>", {headers: {"Content-Type": "text/html"}}),
      new Response("", {headers: {"Content-Type": "text/csv"}}),
    ]) {
      businessResponse = () => response;
      await expect(fetchActivityCsv(scope)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }
    for (const status of [403, 413]) {
      businessResponse = () => json({code: "REPORT_ERROR"}, status);
      await expect(fetchActivityCsv(scope)).rejects.toMatchObject({status, code: "REPORT_ERROR"});
    }
  });
});

describe("Operation report business endpoints", () => {
  const scope = { kind: "CURRENCY_EXCHANGE" as const, from: "2024-04-01", to: "2024-04-30" };
  const report = {
    ...scope, created: 2, executed: 1, rejected: 0, cancelled: 0, processing: 0, notSubmitted: 1,
    observedTo: "2024-05-01T00:00:00Z",
    stages: [{ stage: "EXECUTED", operations: 1, medianMillis: 9800, p95Millis: 9800 }, { stage: "READY", operations: 0 }],
    failures: [{ action: "PAYMENT_READY", outcome: "FAILED", reasonCode: "PAYMENT_INVALID", events: 1, operations: 1 }],
  };
  it("posts the scope and rejects inconsistent or mismatched totals", async () => {
    const { fetchOperationReport } = await import("../src/lib/operation-report");
    businessResponse = () => json(report);
    expect(await fetchOperationReport(scope)).toEqual(report);
    const last = calls.at(-1)!;
    expect(last.path).toBe("/api/backoffice/v1/reports/operations");
    expect(JSON.parse(String(last.options.body))).toEqual(scope);
    for (const payload of [
      { ...report, created: 3 }, { ...report, kind: "PAYMENT" }, { ...report, to: "2024-04-29" }, { ...report, clientId: "x" },
      { ...report, stages: [{ stage: "READY" }] }, { ...report, failures: null }, { ...report, observedTo: null },
    ]) {
      businessResponse = () => json(payload);
      await expect(fetchOperationReport(scope)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }
  });
});

describe("Bank work report business endpoints", () => {
  const scope = { from: "2024-04-01", to: "2024-04-30" };
  const queue = {
    queue: "TICKETS", opened: 3, approved: 1, refused: 0, closedWithoutDecision: 1, open: 1,
    oldestOpenAt: "2024-04-03T00:00:00Z", medianDecisionMillis: 5000, p95DecisionMillis: 9000, taken: 2, medianTakenMillis: 700,
  };
  const report = { ...scope, observedTo: "2024-05-01T00:00:00Z", queues: [queue] };
  it("posts the scope and rejects inconsistent queues", async () => {
    const { fetchReviewReport } = await import("../src/lib/review-report");
    businessResponse = () => json(report);
    expect(await fetchReviewReport(scope)).toEqual(report);
    const last = calls.at(-1)!;
    expect(last.path).toBe("/api/backoffice/v1/reports/reviews");
    expect(JSON.parse(String(last.options.body))).toEqual(scope);
    for (const payload of [
      { ...report, to: "2024-04-29" }, { ...report, queues: null }, { ...report, queues: [{ ...queue, open: 2 }] },
      { ...report, queues: [{ ...queue, oldestOpenAt: "soon" }] }, { ...report, queues: [{ ...queue, medianDecisionMillis: -1 }] },
    ]) {
      businessResponse = () => json(payload);
      await expect(fetchReviewReport(scope)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }
  });
});
