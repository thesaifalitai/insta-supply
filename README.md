<p align="center"><img src="docs/logo.png" alt="QuickDrop" width="320"></p>

# QuickDrop

A local marketplace app: many independent shops, one cart, one payment, one driver.
Built for a developer build test with Expo (SDK 58) and Supabase.

- Product decisions: [DECISIONS.md](DECISIONS.md)
- Proof that the four "must always be true" rules hold: [below](#proof-the-four-rules)
- What is not finished: [below](#what-is-not-finished)

## Test logins

Android APK (EAS preview build): [download](https://expo.dev/artifacts/eas/cdbcVwhzwyLYzk9xdeeyo4Sp4VMOOxr91FgsiBcmHKo.apk).
It talks to the live backend with Stripe in test mode. It was built before the project was renamed to
QuickDrop on 12 December 2026, so it still shows the earlier app name; a build under the new
name and package id has not been made yet. The logins below work in it. It was built on 7 December 2026 with the
owner's decisions after the second review, and its bundle holds no secret key. Installed on an
Android 15 phone the same day: it opens with an empty crash log, and as a customer the order
list, an unpaid order, an order cancelled after payment and an order cancelled before payment
(shop pill "Cancelled", "You paid $0.00", "No payment taken") read as they should. A $5.79
order paid from it with Stripe's test card showed as paid, with the shop pill "Pending",
"You paid $5.79" and "Visa •••• 4242". The build before it was checked on the same phone for
saved addresses and checkout with a saved or a new address.

All seven accounts use the password `InstaTest!2026`.

| Role | Email |
| --- | --- |
| Customer | customer1@quickdrop.test, customer2@quickdrop.test |
| Shop | grocer@quickdrop.test, pharmacy@quickdrop.test, petshop@quickdrop.test |
| Driver | driver1@quickdrop.test, driver2@quickdrop.test |

Anyone can also sign up in the app; a new account is always a customer.
Stripe is in test mode: pay with card `4242 4242 4242 4242`, any future date, any CVC.

## Screenshots

One real order, start to finish, against the live backend
([all screenshots](docs/screenshots)): customer 1 orders from Green Grocer and Corner Pharmacy
and pays with Stripe's test card; the webhook marks the order paid; the grocer accepts with one
item unavailable and the pharmacy rejects; driver 1 claims the job, enters the grocer's pickup
code and delivers; the customer's receipt shows both refunds, which Stripe confirmed. The
grocer's ledger gains $3.99, the one item it handed over (the other lines are earlier test
orders, one credit each).

| Customer | Shop | Driver |
| --- | --- | --- |
| ![Cart from two shops](docs/screenshots/04-customer-cart-two-shops.png) | ![Part to answer](docs/screenshots/08-shop-new-part.png) | ![Job board](docs/screenshots/13-driver-job-board.png) |
| ![Out for delivery](docs/screenshots/16-customer-out-for-delivery.png) | ![Pickup code](docs/screenshots/10-shop-pickup-code.png) | ![Pickup code entry](docs/screenshots/15-driver-enter-pickup-code.png) |
| ![Receipt](docs/screenshots/18-customer-receipt.png) | ![Money and ledger](docs/screenshots/21-shop-money-ledger.png) | ![At the door](docs/screenshots/17-driver-at-door.png) |

These were captured from a phone-sized web build of the same code. The two Android-only
parts are swapped for placeholders there: the map (a grey box) and Stripe's card sheet (the same
test card, `pm_card_visa`, was confirmed through Stripe's API instead).

## Setup

You need Node 22, the Supabase CLI (3.5.0) and, for the Android build, an Expo account.

```bash
npm install
cp .env.example .env      # fill in the values below
npm start                 # Expo dev server
npm run check             # typecheck + lint + app tests (same as CI)
```

`.env` holds only public values:

- `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: from the Supabase project.
- `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`: a `pk_test_` key.
- `GOOGLE_MAPS_API_KEY`: Android Maps SDK key, used for the live driver map.

The card form needs a development build or the APK; it does not run in Expo Go.
The APK build skips Android's release lint step (`eas.json`): Stripe's issuing add-on lists
Google's private tap-and-pay SDK for lint only, and the public Maven repositories don't have it.

### Backend

```bash
supabase link --project-ref <ref>
supabase db push                      # every migration in supabase/migrations
supabase db query -f supabase/seed.sql   # the seven test accounts, shops and products
supabase functions deploy --use-api   # the four Edge Functions
scripts/setup-stripe.sh               # creates the Stripe webhook, stores both Stripe secrets
```

The Stripe secret key and webhook secret live only in Supabase secrets, never in the app or the repo.

### Running a local database and its tests

```bash
supabase db start     # local Postgres (needs Docker) with migrations and seed applied
supabase test db      # supabase/tests/database/*.test.sql
```

`supabase/smoke/*.sql` are longer scenario scripts (checkout, last unit in stock, driver
rules, claims, tracking, push). Each runs inside a transaction that is rolled back, so they are
safe to run against the hosted database: `supabase db query --remote -f supabase/smoke/<file>.sql`.

## How it fits together

```
App (Expo Router, react-query)
  │  reads: tables, filtered by row level security
  │  writes: only through Postgres functions (rpc) that check who is calling
  ▼
Supabase Postgres ──pg_cron──► timers, refunds, push queue
  ▲                         │
  │ webhook                 ▼
Stripe ◄── Edge Functions: create-payment-intent, stripe-webhook, process-refunds, send-push
```

- The app never writes an order, money or stock table directly. Every such change (place an
  order, accept a part, claim a job, confirm a pickup code, report a claim) is a
  `security definer` function that checks the caller's role and the order's state, then changes
  everything in one transaction.
- The one table the app writes itself is the customer's own address book (`addresses`). Row
  level security lets a customer touch only their own rows, column grants keep the owner and
  "last used" fields out of reach, and a trigger holds the limit of five and the single default.
- Prices and totals are worked out in the database, never trusted from the phone.
- Money moves through Stripe only. The database queues refunds; an Edge Function sends them to
  Stripe with an idempotency key, so a retry can never refund twice.
- Screens poll every 5 seconds while something can change.

### Database schema

| Table | What it holds |
| --- | --- |
| `profiles` | One row per account with its role: customer, shop or driver. |
| `shops`, `shop_locations` | Each shop, its owner account and where it is. |
| `products` | What a shop sells: price in cents, stock, and stock held for unpaid orders. |
| `orders` | One per checkout: customer, its own copy of the delivery address, notes and phone, items total, delivery fee, Stripe payment, status, driver, deadlines. |
| `addresses` | A customer's saved delivery addresses, five at most, one of them the default. Only that customer can read or change them. |
| `order_payment_methods` | How an order was paid, for the customer's order page: method type, card brand, last 4 digits. Written by the Stripe webhook. A full card number cannot fit in it. |
| `order_parts` | The slice of an order that one shop handles, with its own status (pending, accepted, rejected, picked up, delivered…). |
| `part_codes` | The pickup code for a part. Only that shop can read it; the driver must type it. |
| `order_items` | The lines of a part, priced at checkout, with a refunded flag and why (unavailable, wrong, damaged, missing). |
| `refunds` | Every refund owed to a customer, its reason, and whether Stripe has sent it. |
| `ledger_entries` | What each shop is owed: a credit at handover, debits for wrong or missing items. Append-only. |
| `claims` | A customer's report of a missing or wrong item after delivery, and the shop's answer. |
| `driver_locations` | The driver's last position. No one reads it directly; the customer gets it through a function while their order is on the way. |
| `push_tokens`, `notifications` | Device tokens and the queue of pushes waiting to be sent. |
| `payment_anomalies` | Stripe payments that could not be applied (wrong amount, or no matching order), kept for the operator to refund. Nobody else can read it. |

Money is always whole cents in `integer` columns. Statuses are Postgres enums, so a typo
can't create a new state.

### Background jobs (pg_cron)

| Job | Every | Does |
| --- | --- | --- |
| `order-timeouts` | minute | Shops that did not answer within 10 minutes, and jobs no driver took within 20 minutes. |
| `release-reservations` | minute | Frees stock held for orders left unpaid for 10 minutes. |
| `process-refunds` | minute | Calls the Edge Function that sends queued refunds to Stripe. |
| `send-push` | minute | Calls the Edge Function that sends queued pushes through Expo. |
| `auto-confirm-claims` | 5 minutes | Claims a shop did not answer within 24 hours. |

## Proof: the four rules

Each rule has its own pgTAP file in `supabase/tests/database/`, plus one for the decisions made
after the code review, one for saved addresses, one for the payment method, one for the
fixes from a second code review and one for the owner's decisions after it. The tests run as the real signed-in roles (customer, shop, driver), so row level security and the checks inside each
function decide every result, the same way they do for the app. CI runs them on every push
against a fresh database built from the migrations (`Database rules (pgTAP)` job; latest run:
Files=9, Tests=142, Result: PASS). The first five were also run against the hosted database
inside a rolled-back transaction (57 of 57 pass), and so were the next two (34 of 34 and 13 of 13).
The eighth and ninth have run in CI only.

**1. Nobody pays for something they do not receive** (`01_nobody_pays.test.sql`, 10 checks)
- An item the shop marks unavailable, a part the shop rejects, and an item damaged at the door
  each queue a refund for exactly that amount.
- After a partly fulfilled order, charge minus refunds equals the items that arrived plus the fee.
- When nothing usable arrives, or no shop accepts, the delivery fee is refunded too.
- An item flagged twice at the door is refused rather than refunded twice.
- Refunds can never add up to more than the charge; the database refuses.
- A customer cannot mark their own order paid.

**2. The app knows exactly what each shop is owed** (`02_shop_owed.test.sql`, 10 checks)
- Accepting a part credits nothing. The credit is written at handover, when the driver enters
  the shop's pickup code, for the items handed over only.
- A shop that rejected is owed nothing. A part can only be credited once.
- A wrong item at the door and an accepted missing-item claim are taken back off the shop.
- At the end, what the shop is owed equals what the customer kept.
- Ledger rows cannot be changed or deleted, even by the database owner, and a shop cannot write
  its own ledger.

**3. Everyone sees only what is theirs** (`03_see_only_theirs.test.sql`, 16 checks)
- A shop sees only its own part of an order, only once it is paid, never the customer's address
  or the other shops, and its own pickup code.
- A customer sees all of their own order and nothing of anyone else's, and never a pickup code.
- A driver sees no order until they claim it (the job board shows the area only), then sees the
  address; another driver sees nothing. Drivers never see pickup codes.
- No one can write a table directly or read raw driver locations.

**4. The customer always knows what is coming, what is not, and what they paid**
(`04_customer_knows.test.sql`, 9 checks)
- Reading as the customer: the order status, which shop is coming and which is not, exactly
  which items will not arrive and why, the charge, and every refund with its reason.
- A push naming the dropped items and the refund is queued for them, and for no one else.
- A refund Stripe gave up on is shown as "Refund failed — contact support with your order ID", never as refunded
  (`src/__tests__/receipt.test.ts`).

The app turns this into the order screen: status steps, a banner for each part that is not
coming, and a receipt grouped by shop with charged, refunded and paid totals. Before the
payment is confirmed the receipt shows the order total and "You paid $0.00" instead
(`src/features/order/receipt.ts`, covered by `src/__tests__/receipt.test.ts`).

**After the review** (`05_review_decisions.test.sql`, 12 checks): a paid order cancelled
before handover puts back the stock still at the shop, but never items marked unavailable;
cancellation pushes give the reason and the exact refund; a payment with the wrong amount, or
for no order, is recorded and never marks an order paid; a second unpaid order is refused.

**Saved addresses** (`06_saved_addresses.test.sql`, 34 checks):
- Address, neighbourhood and phone are required; the label defaults to "Home" and notes are optional.
- Only the owning customer reads, edits or deletes a saved address. Another customer, a shop and
  a driver see none, and nobody can add to, take over, or order with someone else's.
- The first address typed at checkout is saved as the default. There is only ever one default.
- An order placed with a saved address copies its address, neighbourhood and notes, with the
  phone given for that order; the saved phone stays as it was.
- Editing or deleting a saved address leaves every order untouched, and an order's address,
  notes and phone cannot be changed afterwards, not even by server code.
- A driver reads the order's address, notes and phone while the job is theirs, and nothing after
  the delivery or a cancel. A shop reads no order at all.
- A sixth saved address is refused by the database.
- A new address typed at checkout by a customer who already has some: with "Save this address"
  on it joins the address book and the default stays where it was; with it off it is used for
  that order only; with five saved the order still goes through and nothing is saved.

Four of these rules were then broken on purpose, one at a time, inside rolled-back transactions
on the hosted database (anyone may read addresses; no limit; an order's copy may change; a
driver still reads after delivery). Each time the test file failed.

**Payment method** (`07_payment_method.test.sql`, 13 checks):
- Nothing is recorded for an unpaid order or for a payment with no order; a webhook delivered
  twice leaves one row.
- The customer reads the card brand and last 4 digits of their own paid order. Another customer
  and a shop see nothing, and the driver delivering the order reads the order but not how it
  was paid.
- A customer cannot write it, through the function or the table.
- A full card number sent by mistake is dropped, and the table refuses more than four digits or
  digits in the brand, even from server code.
- For a payment that is not a card, only the method type is kept.
- Broken on purpose in the same way (anyone may read the payment method): the file failed.

**Fixes from the second code review** (`08_review_fixes.test.sql`, 16 checks). A second review
of the whole code base on 7 December 2026 found cases where a rule was not held. No rule changed:
- Checkout without the total the customer saw, or without a cart, is refused and creates no order.
- A payment event without an amount never marks an order paid and is recorded for the operator;
  the right amount still pays it.
- A job whose 20 minutes are over is off the job board and cannot be taken, and the timeout then
  cancels it for a full refund. A job inside its 20 minutes can still be taken.
- A shop's balance is its whole ledger added up in the database (one credit and 150 debits in
  the test), another shop's entries are not in it, a customer or a driver reads zero, and
  someone who is not signed in cannot ask.
- Not covered by a test: stock is now given back in the same row order it is reserved in, and
  the Edge Functions' handling of a second Pay tap, a failed write after a refund and a failed
  push batch. These were read and type-checked, not exercised.

**The owner's decisions after the second review**
(`09_owner_decisions_after_second_review.test.sql`, 22 checks):
- A shop accepts without one item: one push names the shop, the item and the refund. When that
  shop later cannot hand over the rest, the second push counts only the rest.
- A driver drops out with items on board: while the rest of the order goes on, the push says
  the driver dropped out and what is refunded, and never reads "can't supply". When nothing is
  left to deliver, the only push is "Order cancelled" with the whole refund, the delivery fee
  included.
- Refused at the door: with nothing flagged, nothing is refunded. With one item flagged wrong,
  only that item is refunded and taken off its shop, and the fee is kept. With every collected
  item flagged, both are refunded and the fee too, and the damaged one is not taken off the
  shop. The same item cannot be flagged twice.
- A driver reads only the shop that accepted (its row, its items, its address), not the one
  that rejected or the one that timed out. The customer still sees all three.
- A payment that lands after the customer cancelled: the order stays cancelled with the
  customer's own reason, the whole payment is queued for refund once (the same event sent
  twice changes nothing), exactly one more push goes out, and the stock is not taken again.
- The parts of these decisions that live in the app (the banners, the shop pills, the cart
  brought in line with the catalog) are covered by unit tests of their logic
  (`receipt.test.ts`, `cart.test.ts`, `driver-rules.test.ts`). "Confirming payment…" is screen
  state with a 30-second timer and has no automated test.

## What is not finished

- **Paying on a phone was checked up to "paid".** On 7 December 2026, on an Android 15 phone,
  Stripe's card sheet opened in test mode from the APK, the test card was accepted, the
  webhook marked the order paid and the order page showed the receipt and the card. The rest
  of the money path (partial refunds that Stripe confirmed, the shop's ledger) has run against
  the live backend from the web build (see [Screenshots](#screenshots)), not yet end to end
  on the phone.
- **Card brand and last 4 digits on the order page** are kept by the Stripe webhook since
  7 December 2026. An order paid on the phone after that change reads "Visa •••• 4242".
  Orders paid before it read "Card".
- **The decisions after the second review** are in the linked APK. On the phone only the
  "Cancelled" and "Pending" shop pills have been seen. The banners for an unavailable item and for a driver
  who dropped out, the "Picked up" pill, the cart brought in line with the catalog,
  "Confirming payment…" and flags on a refusal at the door need a live order, a payment or
  another role, and have not been walked through on a phone. Their rules pass in the database
  tests and their logic in the unit tests.
- **Screenshots of the sign-in screen and the side menus, and the screen recording,** were
  removed when the project was renamed to QuickDrop on 12 December 2026, because they showed
  the old name. They have not been retaken.
- **Screenshots** were taken before the delivery address, order details and saved addresses
  were added, so the checkout and order screens in them are older than the app.
- **Push notifications** are queued and sent through Expo; they reach a device only from the APK.
- **Driver map:** the Maps key is set in the EAS build environment; the map has not been checked on a phone yet.
- **Live updates use polling** every 5 seconds, not Supabase Realtime.
- **Driver location is sent only while the app is open** (foreground), not in the background.
- **Leaked-password protection** in Supabase Auth needs a paid plan and is off.
- **Real payouts to shops** are not built; the brief says they are not needed. The ledger is the
  record of what each shop is owed.
- **No operator screen.** Disputed claims (`needs_review`), refunds Stripe gave up on (`refunds.status = 'failed'`), parts
  needing recovery (`needs_recovery`) and unusable payments (`payment_anomalies`) are handled by the platform
  operator in the Supabase and Stripe dashboards.
