# InstaSupply — Decisions

Draft for the engineer to rewrite in their own words before committing. Each line: **decision**, *considered*, why.

## Money
- **Charging:** card charged in full when the customer taps Pay (Stripe test mode); anything dropped later is refunded through Stripe. *Considered:* holding the money and capturing after shops confirm. *Why:* keeps checkout simple across several shops, and refunds can happen more than once, at any stage.
- **Shop rejects its part:** only that part is dropped and refunded; the other shops' parts are still delivered. *Considered:* cancelling the whole order. *Why:* the customer shouldn't lose items from shops that said yes.
- **Shop has only some items:** shop accepts what it has, marks the rest unavailable, customer is refunded the difference automatically. *Considered:* all-or-nothing per shop; asking the customer to approve. *Why:* customer gets what's in stock without waiting.
- **Payment fails or the app loses contact:** order starts as `pending_payment`; a failed payment can be retried; Stripe's webhook decides when an order is paid, and the app catches up when it reconnects. *Why:* a dropped phone connection never loses a paid order.
- **Delivery fee:** one flat fee of $5.00 USD per order (all prices in USD, stored as cents), kept if at least one shop delivers, refunded in full only if every shop drops. *Considered:* a fee per shop. *Why:* the driver still makes the trip.

## What each shop is owed
- **When a shop is owed:** at confirmed handover to the driver, recorded as an entry that is never edited, only added to. *Considered:* owed at acceptance, reversed later. *Why:* a shop is credited only once goods leave the shop.
- **What "handed over" means:** the driver enters a 4-digit code shown on the shop's screen. *Considered:* the driver tapping "picked up" alone. *Why:* both sides must take part, so neither can claim a handover alone.
- **Missing, damaged or refused items:** missing items the shop got wrong are taken off what the shop is owed; damage in transit, or a customer refusing good items, still pays the shop in full. *Why:* shops answer for packing, not for transit or no-shows. The driver can flag wrong or damaged items at the door; the customer can report missing or wrong items in the app for up to 24 hours after delivery. The shop reviews each claim in the app: if it confirms, or doesn't answer within 24 hours, the customer is refunded for those items and the shop's ledger gets a debit; if it disputes, the claim is marked `needs_review` for the platform operator.

## Orders and shops
- **Shop doesn't answer:** after 10 minutes its part expires, is refunded, and the rest continues. *Why:* enough time to check stock without stalling the order.
- **Customer cancels:** full refund until a driver is assigned; blocked after that. *Considered:* cancel until first shop accepts. *Why:* once a driver is on the way, cancelling wastes the trip and packed goods.
- **Two customers want the last unit:** stock is reserved in the database the moment the customer taps Pay, before any charge; the second customer is told it's gone and is never charged. If the payment fails, or it's still unpaid after 10 minutes, the stock is released. *Why:* nobody is charged for something that can't be supplied.
- **Paid after the 10-minute hold, item gone:** the order is cancelled and fully refunded.
- **Price or stock changes:** the server re-checks live prices and stock at checkout; if anything changed, payment stops and the customer confirms the new cart. *Why:* totals from the phone are never trusted.

## Drivers and delivery
- **Getting a driver:** once every shop has answered and at least one accepted, the job goes to online drivers; the first to accept gets it (enforced in the database). *Considered:* auto-assigning the nearest driver. *Why:* no trips to shops that said no, and no double assignment.
- **No driver:** after 20 minutes waiting, the order is cancelled and fully refunded. *Why:* the customer isn't left waiting forever.
- **One order at a time:** a driver can hold only one active order (picking up or out for delivery). *Why:* keeps every pickup and drop-off on one clear route.
- **Wrong pickup code:** 5 tries per shop; the 5th wrong code fails that pickup and refunds its items. *Why:* a 4-digit code can't be guessed by brute force.
- **Part not ready at the shop:** the driver waits up to 5 minutes, then marks the pickup failed; that part is refunded and the driver moves on. *Why:* one slow shop doesn't hold up the rest.
- **Driver drops out mid-route:** parts not yet collected go back to the job board with a new 20-minute wait, and are cancelled and refunded if nobody takes them (plus the delivery fee if nothing was delivered); items already with the driver are flagged for manual recovery and refunded; shops stay paid. *Why:* avoids driver-to-driver handoffs in the app. There is no admin login: those parts are marked `needs_recovery` in the database and the platform operator resolves them from the Supabase dashboard, so the app keeps exactly three roles.
- **Customer absent or refuses:** the driver waits 5 minutes and tries to make contact; a no-show or refusal of good items means delivery failed, with no refund and shops paid; wrong or damaged items are refunded. *Why:* shops and drivers don't carry the cost of no-shows.

## Accounts
- **Who can create an account:** anyone can sign up in the app as a customer; the database always assigns the customer role and ignores any role the app sends. Shop and driver accounts are created only by the platform operator (seed or Supabase dashboard). *Why:* shops and drivers must be vetted before they receive orders or payouts.

## Who sees what
- **Shops:** only their own part (items, quantities, order ID, customer first name or initial, pickup code); never the address, phone, email, payment or other shops' items.
- **Drivers:** before accepting, shop names and areas, number of stops, drop-off area; from accepting until delivery, shop addresses, item lists, customer address, delivery notes and phone; after delivery or cancel, all of it hidden.
- **Customers:** shop names, items and each shop's status; from driver assignment to delivery, the driver's first name and live location.
*Why:* each person sees only what they need, and only while they need it. Enforced with Row Level Security in the database.

## Saved addresses
- **Fields:** address, neighbourhood and phone are required; label (default "Home") and delivery notes are optional. The phone is stored on each address and copied onto the order, editable per order.
- **Privacy:** only the owning customer sees or edits their saved addresses (Row Level Security). Shops never see any address or phone.
- **Checkout:** with no saved address, the one typed at checkout is saved as the default when the order is created. Otherwise the default is pre-selected (or the most recently used or created), and the customer can switch or type a new one.
- **New address typed at checkout when some are already saved:** a "Save this address" tick box, on by default. On: it is added to the address book when the order is created, and the existing default stays unchanged. Off: it is used for that order only. With 5 already saved the tick box is hidden, a note says "You have 5 saved addresses — using for this order only", and checkout goes ahead without saving.
- **Snapshot and limit:** an order copies address, notes and phone when it is created and that copy never changes, so editing or deleting a saved address touches no order. Maximum 5 saved addresses per customer, enforced in the database.

## What the customer sees
- **Steps:** Paid → Waiting for shops (each shop Pending / Accepted / Rejected) → Driver assigned → Picking up (stop by stop) → Out for delivery (live map) → Delivered / Partially delivered.
- **Payment method (Order details card):** "Not paid yet" while the order is unpaid (`pending_payment` or `payment_failed`). "No payment taken" when it was cancelled before any payment. Once paid, the card brand and last 4 digits, e.g. "Visa •••• 4242", or the payment method type, or "Card" as the fallback. The Stripe webhook stores brand, last 4 and type on `payment_intent.succeeded`; full card details are never stored.
- **Receipt before payment** (unpaid, payment failed, or cancelled before payment): Items, Delivery fee, Order total, then "You paid $0.00". No "Charged" or "Refunded" line until the payment is confirmed.
- **When part isn't coming:** a push notification and an in-app banner naming the shop, the items and the refund. The receipt groups items by shop with Fulfilled or Cancelled/Refunded, the original charge, refunds, delivery fee and net amount paid.

## After the code review
- **Refund keeps failing at Stripe:** after 5 attempts it stops retrying and is flagged `failed` for the platform operator to resolve in Supabase/Stripe; the customer's receipt shows "Refund failed — contact support with your order ID" instead of counting it as refunded.
- **Stock when a paid order is cancelled:** cancelled before handover (customer cancel or 20-minute driver timeout), items in pending or accepted parts that weren't marked unavailable go back into stock. Items a shop rejected, timed out on, marked unavailable, or already handed over are never restocked automatically.
- **Payment that doesn't match its order, or has no order:** never marked paid; recorded in a `payment_anomalies` table for the operator to check and refund in Stripe; the webhook still answers 200 so Stripe stops retrying.
- **Cancellations not caused by a shop:** no driver in 20 minutes, late payment after the stock hold, driver drop-out with no replacement, or customer cancellation: a push and an in-app banner give the reason and the exact refund, including the $5.00 fee when nothing was delivered.
- **Unpaid orders:** one unpaid order per customer at a time; a new order is blocked until they pay for it or cancel it, which releases its stock.

## After the second code review
- **Shop accepts but marks items unavailable:** a push at once and a warning banner on the order: "<Shop> can't supply <qty> × <item>. Refund: $X.XX." If the whole order is cancelled later, only the cancellation banner with the full refund is shown; the receipt still shows the item struck through.
- **Driver drops out with items on board:** while the rest of the order goes on, a push and a banner say "The driver dropped out before delivering your items from <Shop>. Refund: $X.XX." Never "can't supply". When nothing is left to deliver, the customer gets one "Order cancelled" push with the total refund, the $5.00 fee included, and no per-shop push on top; the banner then adds that the fee is refunded.
- **Refused at the door with items flagged:** items flagged wrong or damaged are refunded (wrong comes off the shop's ledger, damaged does not). Good items and the fee are not refunded, unless every collected item was flagged: then the $5.00 fee is refunded too.
- **Shop pill on the order:** Pending → Accepted → Picked up → Fulfilled / Partly refunded; "Cancelled / Refunded" for a dropped part; "Cancelled" when the order was cancelled before any payment.
- **Driver and rejected shops:** a shop that rejected or timed out is hidden from the driver completely (its row, items and address), by Row Level Security and on the screen.
- **Payment lands after the customer cancelled:** refunded in full; the reason stays "You cancelled the order"; one push and one banner: "You cancelled this order, so your payment of $X.XX (including the $5.00 delivery fee) is being refunded."
- **Cart after a price or stock change:** the cart is synced to the live catalog (new prices, quantities cut to the stock left, out-of-stock or inactive items removed) and the customer is sent back to the Cart with a banner listing each change.
- **Waiting for the payment confirmation:** once Stripe accepts the card the order shows "Confirming payment…" with a spinner; "Pay now" is hidden and "Cancel order" disabled until the order is paid, or for 30 seconds, after which the retry card returns.
