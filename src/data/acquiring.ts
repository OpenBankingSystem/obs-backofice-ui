import type { Merchant } from "../lib/acquiring";

const shop = (index: number, value: Partial<Merchant>): Merchant => ({
  id: `demo-shop-${index}`,
  clientId: `demo-company-${index}`,
  state: "SUBMITTED",
  revision: 3,
  channel: "ONLINE",
  name: "Магазин",
  mcc: "5999",
  settlementIban: "UA213223130000026007233566001",
  updatedAt: "2026-12-26T10:00:00Z",
  ...value,
});
export const demoMerchants: Merchant[] = [
  shop(1, { name: "Крамниця «Звук»", mcc: "5732", siteUrl: "https://sound.example" }),
  shop(2, { name: "Кав’ярня на Подолі", mcc: "5812", channel: "POS", address: "Київ, вул. Сагайдачного, 10" }),
  shop(3, { name: "Книгарня", mcc: "5942", siteUrl: "https://books.example", state: "ACTIVE", rateBasisPoints: 150, fixedFeeMinor: 0 }),
  shop(4, { name: "Аксесуари", mcc: "5699", siteUrl: "https://acc.example", state: "SUSPENDED", rateBasisPoints: 180, fixedFeeMinor: 50, reasonCode: "SUSPICIOUS_SALES" }),
];
