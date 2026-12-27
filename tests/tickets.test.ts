import { afterEach, describe, expect, it, vi } from "vitest";
import { demoTicketsApi } from "../src/data/tickets";
import { canManageResource, canReadResource } from "../src/lib/access";
import {
  filesProblem,
  ticketActions,
  ticketsApi,
  type Ticket,
} from "../src/lib/tickets";

const ticket = (value: Partial<Ticket>) =>
  ({ id: "t-1", state: "NEW", ...value }) as Ticket;
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });
/** Answers the token exchange itself and records business calls. */
function bank(answer: (url: URL, init: RequestInit) => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, "https://office.test");
    if (url.pathname === "/api/auth/csrf")
      return json({ headerName: "X-CSRF-TOKEN", token: "csrf" });
    if (url.pathname === "/api/auth/token")
      return json({
        accessToken: "token",
        tokenType: "Bearer",
        audience: "obs-backoffice-api",
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      });
    calls.push({ url, init });
    return answer(url, init);
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe("ticket access", () => {
  it("lets managers answer with a grant and auditors only read", () => {
    for (const role of ["ADMIN", "SECURITY", "REGULATOR"])
      expect(canReadResource("tickets", [role], [])).toBe(true);
    expect(canManageResource("tickets", ["ADMIN"], [])).toBe(true);
    expect(canManageResource("tickets", ["REGULATOR"], [])).toBe(false);
    expect(canReadResource("tickets", ["MANAGER"], [])).toBe(false);
    expect(canManageResource("tickets", ["MANAGER"], [])).toBe(false);
    expect(canManageResource("tickets", ["MANAGER"], ["tickets.manage"])).toBe(true);
  });
  it("offers writing to the assigned employee only", () => {
    const free = ticket({});
    const mine = ticket({ state: "ASSIGNED", assignedEmployeeId: "me" });
    const other = ticket({ state: "IN_PROGRESS", assignedEmployeeId: "she" });
    expect(ticketActions(free, "me", true, true)).toEqual({ write: false, claim: true, takeOver: false });
    expect(ticketActions(mine, "me", true, true)).toEqual({ write: true, claim: false, takeOver: false });
    expect(ticketActions(other, "me", true, true)).toEqual({ write: false, claim: false, takeOver: true });
    expect(ticketActions(other, "me", true, false).takeOver).toBe(false);
    const closed = ticket({ state: "CLOSED", assignedEmployeeId: "me" });
    for (const actions of [ticketActions(closed, "me", true, true), ticketActions(mine, "me", false, false)])
      expect(actions).toEqual({ write: false, claim: false, takeOver: false });
  });
  it("checks files before sending", () => {
    const file = (size: number) => ({ name: "a.pdf", size }) as File;
    expect(filesProblem([file(1), file(10 * 1024 * 1024)])).toBe("");
    for (const wrong of [[file(0)], [file(10 * 1024 * 1024 + 1)], Array(11).fill(file(1))])
      expect(filesProblem(wrong)).not.toBe("");
  });
});

describe("tickets API", () => {
  it("reads a long conversation to the end", async () => {
    const calls = bank((url) => {
      const page = Number(url.searchParams.get("page"));
      return json({
        ticket: ticket({}),
        totalMessages: 120,
        messages: Array.from({ length: page ? 20 : 100 }, (_, i) => ({ id: `${page}-${i}` })),
      });
    });
    expect((await ticketsApi.thread("t-1")).messages).toHaveLength(120);
    expect(calls).toHaveLength(2);
  });
  it("uploads the file itself with a retry key and downloads bytes", async () => {
    const calls = bank((_, init) =>
      init.method === "POST"
        ? json({ id: "f", fileName: "a.txt", sizeBytes: 3 })
        : new Response("abc", { headers: { "Content-Type": "application/octet-stream" } }),
    );
    await ticketsApi.upload("t-1", "m-1", new File(["abc"], "a.txt"), "key-1");
    const { url, init } = calls[0];
    expect(url.pathname).toBe("/api/backoffice/v1/tickets/t-1/messages/m-1/attachments");
    expect(init.body).toBeInstanceOf(FormData);
    const headers = new Headers(init.headers);
    expect(headers.get("Idempotency-Key")).toBe("key-1");
    // The browser adds the multipart boundary.
    expect(headers.has("Content-Type")).toBe(false);
    expect(await (await ticketsApi.download("t-1", "f")).text()).toBe("abc");
  });
  it("refuses a page instead of a file", async () => {
    bank(() => new Response("<html>", { headers: { "Content-Type": "text/html" } }));
    await expect(ticketsApi.download("t-1", "f")).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});

describe("demo tickets", () => {
  it("follows the bank's rules", async () => {
    const api = demoTicketsApi("me", "Я");
    const [first] = (await api.list({ queue: "UNASSIGNED", page: 0 })).tickets;
    await expect(api.write(first.id, "Вітаю", false, "k")).rejects.toMatchObject({ status: 409 });
    await api.claim(first.id, false);
    await api.write(first.id, "Лише для колег", true, "k");
    await api.write(first.id, "Перевіряємо", false, "k");
    expect((await api.list({ queue: "MINE", page: 0 })).total).toBe(1);
    expect((await api.list({ queue: "ALL", query: "лише для колег", page: 0 })).total).toBe(0);
    await api.finish(first.id, "RESOLVED", "Готово");
    const { ticket: done, messages } = await api.thread(first.id);
    expect([done.state, messages.at(-1)!.content]).toEqual(["RESOLVED", "Готово"]);
    await expect(api.write(first.id, "Ще", false, "k")).rejects.toMatchObject({ status: 409 });
  });
});
