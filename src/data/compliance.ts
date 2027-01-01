import type { SanctionsCase, SanctionsList } from "../lib/compliance";

/** Invented people and companies only. */
export const demoCases: SanctionsCase[] = [
  {
    id: "demo-case-1",
    clientId: "demo-company-1",
    subjectType: "PAYMENT",
    subjectId: "demo-payment-1",
    state: "OPEN",
    revision: 1,
    openedAt: "2026-12-30T09:20:00Z",
    parties: [
      { role: "beneficiary", name: "Вигаданий Остап Демович", country: "UA", identifiers: ["0000000001"] },
      { role: "beneficiary_bank", name: "Демобанк", country: "UA", identifiers: [] },
    ],
    matches: [
      { partyRole: "beneficiary", partyName: "Вигаданий Остап Демович", list: "UA_NSDC", sourceId: "DEMO-17", listedName: "Вигаданий Остап", kind: "PERSON", program: "Демонстраційний запис", birthDates: ["1970-01-01"], matchedBy: "NAME", score: 93 },
    ],
  },
  {
    id: "demo-case-2",
    clientId: "demo-company-2",
    subjectType: "PAYMENT",
    subjectId: "demo-payment-2",
    state: "OPEN",
    revision: 1,
    openedAt: "2026-12-29T14:05:00Z",
    parties: [{ role: "beneficiary", name: "Example Trading Demo LLC", country: "CY", identifiers: ["DEMO00000002"] }],
    matches: [
      { partyRole: "beneficiary", partyName: "Example Trading Demo LLC", list: "EU", sourceId: "DEMO-40", listedName: "Example Trading Demo", kind: "ORGANISATION", program: "Demo record", birthDates: [], matchedBy: "IDENTIFIER", score: 100 },
      { partyRole: "beneficiary", partyName: "Example Trading Demo LLC", list: "OFAC", sourceId: "DEMO-41", listedName: "Example Trade Demo", kind: "ORGANISATION", program: "Demo record", birthDates: [], matchedBy: "NAME", score: 89 },
    ],
  },
  {
    id: "demo-case-3",
    clientId: "demo-company-1",
    subjectType: "PAYMENT",
    subjectId: "demo-payment-3",
    state: "CLEARED",
    revision: 2,
    openedAt: "2026-12-28T08:00:00Z",
    decidedBy: "demo-security",
    decidedAt: "2026-12-28T08:40:00Z",
    reason: "Інша дата народження та громадянство",
    parties: [{ role: "beneficiary", name: "Прикладна Олена", country: "UA", identifiers: [] }],
    matches: [
      { partyRole: "beneficiary", partyName: "Прикладна Олена", list: "UN", sourceId: "DEMO-8", listedName: "Olena Prykladna", kind: "PERSON", program: "Demo record", birthDates: ["1950"], matchedBy: "NAME", score: 90 },
    ],
  },
];
export const demoLists: SanctionsList[] = [
  { code: "UA_NSDC", required: true, version: 12, subjects: 1200, obtainedAt: "2026-12-30T05:00:00Z", fresh: true },
  { code: "UN", required: true, version: 9, subjects: 900, obtainedAt: "2026-12-30T05:00:00Z", fresh: true },
  { code: "EU", required: false, version: 7, subjects: 1500, obtainedAt: "2026-12-20T05:00:00Z", fresh: false },
];
