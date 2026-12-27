import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activityErrorMessage,
  activityPageSize,
  activityScopeError,
  kyivDate,
  recentDates,
} from "../src/lib/activity-report";
import { demoActivity, demoActivityCsv } from "../src/data/activity-report";
import { ApiError } from "../src/lib/api";

const clientId = "01944852-4c86-7ccd-a339-4a02d7e61355";
const userId = "01944852-4c87-7b65-afa9-f367e39a8011";
const period = { from: "2024-01-01", to: "2024-12-31" };

describe("activity selection", () => {
  it("requires at least one correctly formed ID and keeps demo identifiers offline", () => {
    expect(activityScopeError(period)).not.toBe("");
    for (const scope of [{ clientId }, { userId }, { clientId, userId }])
      expect(activityScopeError({ ...period, ...scope })).toBe("");
    for (const id of [
      "not-a-uuid",
      "demo-company-1",
      "00000000-0000-0000-0000-000000000000",
    ])
      expect(activityScopeError({ ...period, clientId: id, userId })).not.toBe(
        "",
      );
    expect(activityScopeError({ ...period, userId: "demo-user-1" }, true)).toBe(
      "",
    );
  });

  it("allows 366 inclusive dates, including a leap day, and rejects 367 days", () => {
    expect(activityScopeError({ ...period, userId })).toBe("");
    expect(
      activityScopeError({ ...period, userId, to: "2025-01-01" }),
    ).toContain("366");
    expect(activityScopeError({ ...period, userId, to: "2024-01-01" })).toBe(
      "",
    );
    for (const to of ["2023-12-31", "2024-02-30", "", "9999-01-01"])
      expect(activityScopeError({ ...period, userId, to })).not.toBe("");
  });

  it("uses Kyiv midnight and handles the DST boundary as calendar days", () => {
    expect(kyivDate(new Date("2025-03-29T22:01:00Z"))).toBe("2025-03-30");
    expect(kyivDate(new Date("2025-03-30T21:01:00Z"))).toBe("2025-03-31");
    expect(recentDates(2, "2025-03-31")).toEqual({
      from: "2025-03-30",
      to: "2025-03-31",
    });
  });

  it("gives actionable guidance for unavailable IDs and an oversized or changing export", () => {
    expect(activityErrorMessage(new ApiError(403, "DENIED"))).toContain(
      "доступу",
    );
    expect(activityErrorMessage(new ApiError(413, "LARGE"))).toBe(
      "Звіт завеликий. Скоротіть період або уточніть фільтри.",
    );
    expect(activityErrorMessage(new ApiError(413, "LARGE"), true)).toContain(
      "5 000",
    );
    expect(activityErrorMessage(new ApiError(409, "ABORTED"))).toContain(
      "повторно",
    );
  });
});

describe("offline activity report", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("keeps profile access distinct from login and pages only the rows", async () => {
    const dates = recentDates(30);
    const company = { ...dates, clientId: "demo-company-1" };
    const first = demoActivity(company);
    const next = demoActivity(company, first.nextPageToken!);
    expect(first.rows).toHaveLength(activityPageSize);
    expect(first.nextPageToken).toBeTruthy();
    expect(next.counts).toEqual(first.counts);
    expect(next.events).toBe(first.events);
    expect(next.rows[0]).not.toEqual(first.rows[0]);
    expect(first.logins).toBe(0);
    expect(first.profileAccesses).toBeGreaterThan(0);
    expect(first.activeUsers).toBe(2);
    const user = { ...dates, userId: "demo-user-1" };
    expect(demoActivity(user).logins).toBeGreaterThan(0);
    expect(demoActivity({ ...user, ...company }).logins).toBe(0);
    expect(demoActivity({ ...company, userId: "demo-user-2" }).events).toBe(0);
    const csv = await demoActivityCsv(company).text();
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[3]).toContain('60;2;"Не застосовується";20;');
    expect(lines[5]).toBe('"Дія";"Результат";"Кількість"');
    expect(lines).toContain('"PROFILE_ACCESS_ISSUED";"SUCCESS";20');
    expect(lines.slice(8 + first.counts.length)).toHaveLength(first.events);
    expect(csv).not.toContain("USER_LOGIN");
  });
  it("matches the report CSV sections, Kyiv offsets, and synthetic login IPs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-03-31T08:00:00Z"));
    const scope = { ...recentDates(7), userId: "demo-user-1" };
    const report = demoActivity(scope);
    for (const row of report.rows) {
      const access = ["USER_LOGIN", "PROFILE_ACCESS_ISSUED"].includes(
        row.action,
      );
      expect(row.ipAddress).toBe(access ? "192.0.2.1" : undefined);
    }
    const file = demoActivityCsv(scope);
    expect([...new Uint8Array(await file.arrayBuffer(), 0, 3)]).toEqual([
      239, 187, 191,
    ]);
    const text = await file.text();
    const lines = text.split("\r\n");
    expect(lines[0]).toBe(
      '"Активність клієнтів";"З";"По";"ID компанії";"ID користувача"',
    );
    expect(lines[1]).toBe(
      '"Europe/Kyiv";"2025-03-25";"2025-03-31";"";"demo-user-1"',
    );
    expect(lines[3]).toBe(
      '8;1;2;2;"2025-03-27T15:05:00+02:00";"2025-03-30T16:35:00+03:00"',
    );
    expect(lines).toContain(
      '"Час (Київ)";"Дія";"Результат";"Канал";"ID користувача";"ID компанії";"IP";"ID пристрою"',
    );
    expect(lines).toContain(
      '"2025-03-30T16:05:00+03:00";"USER_LOGIN";"SUCCESS";"WEB";"demo-user-1";"";"192.0.2.1";""',
    );
    expect(lines).toContain(
      '"2025-03-27T15:15:00+02:00";"PROFILE_ACCESS_ISSUED";"SUCCESS";"WEB";"demo-user-1";"demo-company-1";"192.0.2.1";""',
    );
    expect(lines.at(-1)).toBe("");
  });
});
