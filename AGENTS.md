# AGENTS.md

## Firestore rules (must follow)
- Brands are GLOBAL collection: `brands/{brandId}`
- DO NOT create brand subcollections under categories
- Category -> Brand dropdown uses `category_brands` mapping only
- Persisted product status uses: ACTIVE | RESERVED | SOLD
- DELETED is a soft-delete display state derived from `is_deleted=true`
- show=false means hidden from frontend
- SELL and UNDO SALE must use Firestore Transactions
- Use stats_ledger for idempotency
- Dashboard docs are cached aggregates, update on writes
- Customer details of a reservation live only in `reservations/{id}` (owner only), never in `products` or `orders`
- Payments live in `orders.payments` and bank accounts in `bank_accounts` (owner only); never copy either to `products`
- Payments never change `sold_price` or stats_ledger. Their fees (`fee`, `extra_cost`) do lower profit: `profit = sold_price - cost - fees`, always through `calcSaleProfit`, with the dashboard docs moved by the difference in the same transaction
- Payment slips: store the Storage path only, never call `getDownloadURL` for them
- Payment edits compare `payments_rev`, not `updated_at`

## Required flows
- createProduct (batch)
- toggleShow (transaction)
- setReserved / setActive (transaction)
- confirmSale (transaction)
- undoSale (transaction)
- saveOrderPayments / savePaymentSlips / confirmBankDeposit (transaction)
