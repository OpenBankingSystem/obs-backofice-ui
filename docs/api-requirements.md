# Контракти для нових сценаріїв бекофісу

Цей документ описує UI та межі поточних API. Наведені нижче нові DTO й операції — **проєкт для узгодження**, backend їх ще не реалізує. Нові HTTP-маршрути не призначені.

## Запити користувача та доступність

| Сценарій | Поточні можливості та межі |
| --- | --- |
| 1. Працівники в деталях компанії | Читання корпоративних memberships і клієнтських профілів; навігація від компанії до працівника |
| 2. Створення користувача | Наявні provision identity і create profile; далі можна створити membership компанії |
| 3. Таблиця permissions працівника | Ролі компанії та точні ALLOW/DENY overrides членства. Це конфігурація, а не гарантія остаточного доступу до операції |
| 4. Зарплатний продукт або інший банк під час прив’язування | Виплати в інший банк працюють через наявний Payroll employee API: UI створює membership, зберігає працівника Payroll і повторно читає банк/IBAN. Картковий продукт можна прив’язати в демо; для live потрібен новий enrollment/product reference контракт |
| 5. Види карток і договорів для всіх/окремої компанії | Демо-каталог з окремою вкладкою. Payroll має договори/проєкти конкретних компаній; owner API загального каталогу карток та умов відсутній |
| 6. Блокування/антифрод із платежу | Наявні resolution вже утриманого платежу й watchlist рахунку отримувача. Ручний hold довільного платежу та create-review відсутні; Payments BFF тільки читає |
| 7. Чорний читабельний текст | Зміна стилів UI: чорний текст, білий фон, сірі поля, сині акценти; API не потрібен |

## Наявні робочі контракти

Усі бізнес-шляхи нижче мають префікс `/api/backoffice/v1`:

- `POST /customer-users/identities` приймає `{sourceSystem, sourceSubjectId}`, повертає `userId`; `POST /customer-users` створює профіль за `{userId, personal, settings?}`. Це дві операції з різними стабільними `Idempotency-Key`; між сервісами немає спільної транзакції. Новий identity має стан PENDING, активація належить onboarding.
- `GET/POST /companies/{clientId}/memberships`, `GET/PUT /companies/{clientId}/memberships/{profileId}`: користувач, ролі, overrides, посада, строки й статус. Заміна має `expectedRevision`; політика замінюється повністю. Зарплатні поля не слід надсилати всередині поточного `policy`.
- `GET /companies/{clientId}/roles` та `GET /corporate-permissions` дають конфігурацію для таблиці. Остаточний доступ перевіряє Corporate Access з урахуванням актуальної identity, стану компанії, статусу/строків членства та політики ресурсу.
- `POST /companies/{clientId}/payroll/projects/{projectId}/employees` уже створює працівника Payroll. Поля `recipientIban` і `bankName` дозволяють реквізити іншого банку. Потрібні повні `EmployeeDetails`: ідентифікатори/ПІБ/РНОКПП, дата найму, IBAN/банк, `compensation`, `taxProfile`, `active` та інші обов’язкові поля власника. Цей API не створює membership і не пов’язує його з глобальним картковим продуктом.
- `GET /fraud/payment-reviews` і `POST /fraud/payment-reviews/{assessmentId}/resolution` працюють із перевірками, які вже створив Antifraud. RELEASE допускає лише LEGITIMATE; REJECT має мітку й номер кейсу. Закрита/прострочена перевірка повертає 409. CONFIRMED_FRAUD додає рахунок отримувача до watchlist на 90 днів.
- `POST /fraud/blocks` створює watchlist/block із рівно одним subject, `effect`, `caseReference`, `expiresAt` та ключем ідемпотентності. Блокування рахунку отримувача впливає на ризик подальших операцій і не скасовує вже виконаний платіж.

Джерела: [Business API](../../obs-backoffice-service/docs/business-api.md), [PayrollModels](../../obs-backoffice-service/src/main/java/ua/obs/backoffice/web/model/PayrollModels.java), [EmployeeDetails](../../obs-payroll-service/src/main/java/ua/obs/payroll/domain/EmployeeDetails.java).

## Проєкт: каталог зарплатних продуктів

Окремий власник має зберігати каталог карток та договірних умов. Загальна пропозиція доступна всім компаніям; індивідуальна — лише компанії з `clientId`. Договори Payroll компанії можуть посилатися на версію продукту, але залишаються окремими записами.

```ts
type SalaryProductDraft = {
  id: string;
  revision: string;
  name: string;
  scope: "ALL" | "COMPANY";
  clientId?: string;             // обов’язковий лише для COMPANY
  cardKind: "PHYSICAL" | "VIRTUAL";
  cardProductCode: string;
  providerCode: string;
  contractType: string;
  contractNumber: string;
  currency: string;
  monthlyFeeMinor: string;       // десяткове ціле, без float
  payrollFeeBps: number;         // 30 bps = 0,30 %
  minEmployees?: number;        // лише якщо зазначено в договорі
  terms: string;
  validFrom?: string;            // YYYY-MM-DD
  validUntil?: string;
  state: "ACTIVE" | "INACTIVE";
};
```

Потрібні операції list/get/create/update з фільтрами scope/company/state, revision, аудитом та ідемпотентністю. При прив’язуванні власник перевіряє активність, сферу й строки продукту та погоджені договірні умови. Прийняті умови фіксуються за `productId + productRevision` або snapshot; подальша зміна каталогу не змінює договір працівника мовчки.

## Проєкт: зарплатна прив’язка до membership

Зарплатні реквізити мають зберігатися в окремому enrollment, пов’язаному з `clientId`, `profileId`, `userId`; корпоративні дозволи залишаються у membership. Власників enrollment та каталогу потрібно узгодити.

```ts
type SalaryEnrollmentDraft = {
  clientId: string;
  profileId: string;
  userId: string;
  expectedRevision?: string;
  payout:
    | { mode: "NONE" }
    | {
        mode: "BANK_PRODUCT";
        productId: string;
        productRevision: string;
        payrollProjectId?: string;
        cardId?: string;
      }
    | {
        mode: "EXTERNAL_BANK";
        recipientIban: string;
        bankName: string;
        recipientFullName: string;
        recipientTaxId: string;
        currency: string;
      };
};
```

Для EXTERNAL_BANK потрібні валідний IBAN, назва банку, отримувач/податковий ідентифікатор і валюта; власник перевіряє відповідність користувача та рахунку. Поля карткового продукту й external-bank взаємовиключні. Якщо виплата реалізується через Payroll, enrollment має посилатися на payroll employee/project, створений із повними даними Payroll. Створення membership і enrollment потребує явних результатів окремих кроків, повтору з незмінними ключами та відновлення часткового успіху.

## Проєкт: ручне утримання та кейс платежу

Потрібні команди власників Payment/Antifraud, а потім їхня авторизована BFF-проєкція. Запропоноване тіло команди:

```ts
type PaymentRiskCommandDraft = {
  paymentId: string;
  clientId: string;
  expectedPaymentRevision: string;
  action: "HOLD_FOR_REVIEW" | "OPEN_CASE";
  caseReference: string;
  label: "SUSPECTED_FRAUD" | "CONFIRMED_FRAUD";
};
```

HOLD_FOR_REVIEW допускається лише в узгоджених станах до відправлення (кандидати: DRAFT, READY, AUTHORIZED, QUEUED). Власник Payment має атомарно звірити revision і стан із переходом dispatcher до SENDING; програна гонка повертає конфлікт без фальшивого успіху. SENDING, IN_BANK і завершені платежі не утримуються та не відкочуються UI; OPEN_CASE може створити звернення без зміни банківського стану.

Потрібні ідемпотентна квитанція/читання результату, унікальна активна перевірка для відповідної версії платежу, строк review й узгоджені release/reject переходи. Невідомий результат після таймауту повторюється з тим самим ключем і payload. BFF перевіряє SECURITY, кейс та company/payment scope; власники довіряють mTLS workload, людського actor фіксують окремо в аудиті.

Реквізити отримувача визначає власник за `paymentId`, браузер не задає довільну заміну. Antifraud зберігає HMAC-відбитки та маски; повні номери рахунків/карток/РНОКПП не потрапляють у URL, журнали чи локальне сховище UI. Додавання в watchlist — окрема явна дія або погоджений наслідок рішення CONFIRMED_FRAUD.
