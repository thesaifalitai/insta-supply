# InstaSupply — Decisions

Draft cut to two pages for the engineer: every decision is kept, and the *Considered* and *Why* notes are to be put in their own words before this line is removed.

## Money
- **Charging:** full charge at Pay (Stripe test mode); anything dropped later is refunded. *Considered:* hold and capture after shops confirm. *Why:* one simple checkout across shops; refunds can repeat at any stage.
- **Paid:** an order starts `pending_payment`; only Stripe's webhook marks it paid; a failed payment can be retried. After Stripe accepts the card it shows "Confirming payment…" for up to 30 seconds. *Why:* a dropped connection never loses a paid order.
- **Unpaid orders:** one per customer; a new one is blocked until it is paid or cancelled.
- **Delivery fee:** flat $5.00 per order, refunded only when nothing is delivered. *Considered:* a fee per shop. *Why:* the driver still makes the trip.
- **Payment with no order or the wrong total:** never marked paid; recorded for the operator.
- **Payment after the 10-minute hold, item gone:** cancelled, fully refunded. **After the customer cancelled:** fully refunded, their reason kept, one push.
- **Refund fails 5 times at Stripe:** flagged for the operator; the receipt says "Refund failed — contact support with your order ID".

## Shops
- **Rejects its part:** only that part is dropped and refunded. *Considered:* cancelling the whole order. *Why:* the customer keeps what other shops accepted.
- **Has only some items:** accepts what it has; the rest is refunded and the customer told at once. *Considered:* all-or-nothing; asking the customer. *Why:* no waiting.
- **No answer in 10 minutes:** its part expires and is refunded; the rest continues.
- **Owed at handover,** in a ledger that is only added to. *Considered:* owed at acceptance, reversed later. *Why:* credit only once goods leave the shop.
- **Handover:** the driver enters a 4-digit code from the shop's screen; 5 wrong tries fail and refund that pickup. *Considered:* the driver tapping "picked up". *Why:* both sides take part.
- **Wrong or missing items** come off what the shop is owed; transit damage or a refusal of good items does not. *Why:* shops answer for packing only.
- **Claims:** the customer reports a missing or wrong item within 24 hours. Shop confirms or is silent for 24 hours: refund and debit. Shop disputes: the operator decides.

## Orders and stock
- **Last unit:** stock is reserved in the database at Pay, before any charge; released if payment fails or after 10 unpaid minutes. *Why:* nobody is charged for what can't be supplied.
- **Price or stock changed at checkout:** payment stops, the cart is synced to the live catalog, and the customer goes back to it with a list of changes. *Why:* totals from the phone are never trusted.
- **Customer cancels:** full refund until a driver is assigned, blocked after. *Considered:* until the first shop accepts. *Why:* later it wastes a trip and packed goods.
- **Restocking a paid order cancelled before handover:** only items still waiting at a shop.

## Drivers
- **Getting a driver:** when every shop has answered and one accepted, online drivers see the job; the first to accept gets it; one active order each. *Considered:* auto-assigning the nearest. *Why:* no wasted trips, no double assignment.
- **No driver in 20 minutes:** cancelled, fully refunded.
- **Shop not ready:** after a 5-minute wait that part is failed and refunded.
- **Driver drops out:** uncollected parts return to the job board for 20 minutes, then are cancelled and refunded if nobody takes them; items on board are refunded and marked `needs_recovery` for the operator; shops stay paid. *Why:* no driver-to-driver handoffs, no admin role.
- **Customer absent or refuses:** after a 5-minute wait the delivery fails: no refund, shops paid. Items flagged wrong or damaged are refunded; the fee too only if every collected item was flagged. *Why:* shops and drivers don't pay for no-shows.

## Who sees what (Row Level Security)
- **Accounts:** anyone signs up as a customer; the operator creates shop and driver accounts. *Why:* vetting.
- **Shops:** only their own part: items, order ID, customer's first name or initial, pickup code. Never address, phone, payment or other shops' items.
- **Drivers:** before accepting: shop names and areas, stops, drop-off area. While delivering: shop addresses, items, customer's address, notes and phone. Never a shop that rejected or timed out; nothing after delivery.
- **Customers:** shops, items, each shop's status; the driver's first name and live location while the order is on its way.
- **Saved addresses:** owner only, 5 at most; address, neighbourhood and phone required. The first typed one becomes the default; later ones have a "Save this address" tick box. Each order keeps its own copy.

## What the customer sees
- **Steps:** Paid → Waiting for shops → Driver assigned → Picking up → Out for delivery → Delivered / Partially delivered. Each shop: Pending, Accepted, Picked up, Fulfilled / Partly refunded, Cancelled / Refunded, or Cancelled (before payment).
- **Anything not coming:** a push and a banner name the shop, the items and the refund. A driver drop-out is told as one, never as "can't supply".
- **Cancellations not caused by a shop:** a push and a banner give the reason and the exact refund, fee included when nothing was delivered. A driver dropping out with nothing left sends only that push.
- **Receipt:** by shop, with charged, refunded and paid. Before payment: Items, Delivery fee, Order total, "You paid $0.00".
- **Payment method:** "Not paid yet", "No payment taken", or card brand and last 4 digits. Full card details are never stored.
