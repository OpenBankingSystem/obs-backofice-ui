import {
  activityPageSize,
  kyivDate,
  recentDates,
  type ActivityReport,
  type ActivityRow,
  type ActivityScope,
} from "../lib/activity-report";

// Only fixed, fictitious identifiers are used in the offline demo.
function demoRows({ clientId, userId, from, to }: ActivityScope) {
  const rows: ActivityRow[] = [];
  const today = kyivDate();
  for (let i = 0; i < 10; i++) {
    const date = recentDates(2 + i * 3, today).from;
    if (date < from || date > to) continue;
    for (let n = 0; n < 6; n++) {
      const user = `demo-user-${n + 1}`;
      const company = `demo-company-${(n % 3) + 1}`;
      if ((clientId && company !== clientId) || (userId && user !== userId))
        continue;
      const actions = [
        "USER_LOGIN",
        "PROFILE_ACCESS_ISSUED",
        "PAYMENT_CREATED",
        "PAYMENT_SUBMITTED",
      ];
      for (const [index, action] of actions.entries()) {
        if (clientId && action === "USER_LOGIN") continue;
        rows.push({
          occurredAt: `${date}T${String(13 - n).padStart(2, "0")}:${index}5:00Z`,
          userId: user,
          clientId: index ? company : undefined,
          action,
          outcome: index === 3 && i % 4 === 2 ? "DENIED" : "SUCCESS",
          channel: n % 2 ? "MOBILE" : "WEB",
          ipAddress: index < 2 ? `192.0.2.${n + 1}` : undefined,
        });
      }
    }
  }
  return rows.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

function fullReport(scope: ActivityScope): ActivityReport {
  const rows = demoRows(scope);
  const counts: ActivityReport["counts"] = [];
  for (const { action, outcome } of rows) {
    const count = counts.find(
      (c) => c.action === action && c.outcome === outcome,
    );
    if (count) count.events++;
    else counts.push({ action, outcome, events: 1 });
  }
  return {
    ...scope,
    events: rows.length,
    activeUsers: new Set(rows.map((r) => r.userId)).size,
    logins: rows.filter((r) => r.action === "USER_LOGIN").length,
    profileAccesses: rows.filter((r) => r.action === "PROFILE_ACCESS_ISSUED")
      .length,
    firstOccurredAt: rows.at(-1)?.occurredAt,
    lastOccurredAt: rows[0]?.occurredAt,
    counts,
    rows,
  };
}

export function demoActivity(
  scope: ActivityScope,
  pageToken?: string,
): ActivityReport {
  const report = fullReport(scope);
  const start = Number(pageToken || 0);
  const end = start + activityPageSize;
  return {
    ...report,
    rows: report.rows.slice(start, end),
    nextPageToken: end < report.events ? String(end) : undefined,
  };
}

const kyivTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "longOffset",
});

function timestamp(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const parts = Object.fromEntries(
    kyivTime.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${kyivDate(date)}T${parts.hour}:${parts.minute}:${parts.second}${parts.timeZoneName.replace("GMT", "")}`;
}

// Mirror the server's ActivityCsvWriter for an offline preview.
export function demoActivityCsv(scope: ActivityScope) {
  const report = fullReport(scope);
  const lines: string[] = [];
  function line(...fields: (string | number | null | undefined)[]) {
    lines.push(
      fields
        .map((field) => {
          if (typeof field === "number") return String(field);
          const text = field ?? "";
          const escape = /^\s*[=+@-]/.test(text) ? "'" : "";
          return `"${escape}${text.replaceAll('"', '""')}"`;
        })
        .join(";"),
    );
  }
  line("Активність клієнтів", "З", "По", "ID компанії", "ID користувача");
  line("Europe/Kyiv", scope.from, scope.to, scope.clientId, scope.userId);
  line(
    "Події",
    "Активні користувачі",
    "Успішні входи в систему",
    "Вибори профілю",
    "Перша дія",
    "Остання дія",
  );
  line(
    report.events,
    report.activeUsers,
    scope.clientId ? "Не застосовується" : report.logins,
    report.profileAccesses,
    timestamp(report.firstOccurredAt),
    timestamp(report.lastOccurredAt),
  );
  line();
  line("Дія", "Результат", "Кількість");
  for (const count of report.counts)
    line(count.action, count.outcome, count.events);
  line();
  line(
    "Час (Київ)",
    "Дія",
    "Результат",
    "Канал",
    "ID користувача",
    "ID компанії",
    "IP",
    "ID пристрою",
  );
  for (const row of report.rows)
    line(
      timestamp(row.occurredAt),
      row.action,
      row.outcome,
      row.channel,
      row.userId,
      row.clientId,
      row.ipAddress,
      row.deviceId,
    );
  return new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], {
    type: "text/csv;charset=utf-8",
  });
}
