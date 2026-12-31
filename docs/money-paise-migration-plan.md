# Float-to-Paise (`Int`) Financial Precision Migration Plan

## 1. Why Migrate Off IEEE-754 `Float`

All currency fields in `prisma/schema.prisma` currently use Prisma `Float` (PostgreSQL `DOUBLE PRECISION`). Binary floating-point arithmetic introduces rounding drift across multi-row `SUM(...)` aggregations, splits, discounts, and partial balance settlements (e.g., `0.1 + 0.2 !== 0.3`), which can cause 1-paisa/1-rupee mismatches between `Booking`, `Payment`, `Refund`, `Expense`, and `EndOfDayClosing`.

**Recommended Target Representation:** **Integer Paise (`Int`, INR × 100)** using explicit conversion helpers (`rupeesToPaise(n)` / `paiseToRupees(p)`).
- Exact integer arithmetic in JavaScript, TypeScript, and PostgreSQL (`SUM(amountPaise)` is exact without `Decimal.js` overhead on every UI state hook).
- Aligns directly with Indian payment gateways (Cashfree/Razorpay amounts & webhooks).
- Note: Use PostgreSQL `BIGINT` (`BigInt`) only if single amounts or cumulative yearly ledger totals could ever exceed `2,147,483,647` paise (`₹21,474,836.47`). `Int` (`~₹2.14 crore` per row) suffices per transaction; aggregate reports can sum into `BigInt` (`SUM(amountPaise)::bigint`).

---

## 2. Exact Column Inventory (`prisma/schema.prisma`)

### A. Monetary `Float` Columns to Convert -> Paise (`Int`)

| Model | Current `Float` Columns | Suggested Column / Meaning |
|---|---|---|
| `PoolSetting` | `defaultPublicRate`, `defaultFamilyBaseRate`, `familyExtraRate`, `familyAdvanceAmount` | Store in paise (e.g. `15000` for `₹150.00`) |
| `Booking` | `basePrice`, `extraGuestPrice`, `totalAmount`, `advanceRequired`, `totalPaid`, `balanceAmount`, `balanceWaivedAmount` | Store in paise |
| `WalkIn` | `ratePerHour`, `calculatedCharge`, `overrideCharge`, `overstayCharge`, `overstaySettledAmount`, `collectedAmount` | Store in paise |
| `Payment` | `amount` | Store in paise |
| `Refund` | `requestedAmount`, `approvedAmount` | Store in paise |
| `Receipt` | `totalAmount`, `paidAmount`, `balanceAmount` | Store in paise |
| `AddonCatalog` | `unitPrice`, `depositAmount` | Store in paise |
| `AddonOrder` | `unitPrice`, `feeTotal`, `depositTotal` | Store in paise |
| `MembershipPlan` | `price` | Store in paise |
| `MemberPass` | `amountPaid` | Store in paise |
| `EndOfDayClosing` | `expectedCash`, `actualCash`, `cashVariance`, `expectedUpi`, `actualUpi`, `upiVariance`, `expectedGateway`, `actualGateway`, `totalCollections` | Store in paise (variance can be signed `Int`) |
| `Expense` | `amount` | Store in paise |

### B. Non-Monetary `Float` Columns (Keep as `Float`)

Do **not** multiply these by `100`:
- `Booking.durationHours`
- `WalkIn.durationHours`
- `MembershipPlan.sessionDurationHours`
- `MemberCheckIn.durationHours`
- `WaterReading.chlorinePpm`, `WaterReading.phLevel`, `WaterReading.temperatureC`

---

## 3. Zero-Downtime Expand-and-Contract Rollout Strategy

To avoid breaking active Neon production traffic or corrupting historic records, execute in **4 separate Prisma migrations**:

### Phase 1: Money Helper Layer + Shadow Columns (`prisma migrate dev --name add_paise_columns`)
1. Add `src/lib/money.ts`:
   - `rupeesToPaise(rupees: number): number` (`Math.round(rupees * 100)`)
   - `paiseToRupees(paise: number): number` (`paise / 100`)
   - `formatINRFromPaise(paise: number): string`
2. Add nullable `*Paise Int?` shadow columns alongside every monetary `Float` column (or use a controlled maintenance window if a direct in-place `ALTER COLUMN` is acceptable during off-hours `11:30 PM – 8:30 AM IST`).

### Phase 2: Backfill & Dual-Write Verification
1. Backfill existing database rows in a transactional migration SQL script:
   ```sql
   UPDATE "Booking" SET
     "basePricePaise" = ROUND("basePrice" * 100)::integer,
     "extraGuestPricePaise" = ROUND("extraGuestPrice" * 100)::integer,
     "totalAmountPaise" = ROUND("totalAmount" * 100)::integer,
     "advanceRequiredPaise" = ROUND("advanceRequired" * 100)::integer,
     "totalPaidPaise" = ROUND("totalPaid" * 100)::integer,
     "balanceAmountPaise" = ROUND("balanceAmount" * 100)::integer,
     "balanceWaivedAmountPaise" = ROUND("balanceWaivedAmount" * 100)::integer;
   -- Repeat symmetrically for PoolSetting, WalkIn, Payment, Refund, Receipt,
   -- AddonCatalog, AddonOrder, MembershipPlan, MemberPass, EndOfDayClosing, Expense.
   ```
2. Update server write paths (`bookings/create`, `admin/bookings`, `admin/walkins`, `payments/*`, `admin/refunds`, `admin/closing`, `admin/expenses`, `admin/addons`, `admin/memberships`, `admin/settings`) to compute in integer paise and write both columns.
3. Run reconciliation SQL query asserting `SUM(ROUND("floatCol" * 100)) = SUM("paiseCol")` across every table.

### Phase 3: Cut Over Reads & API Contracts
1. Switch `closing-metrics.ts`, `reports-analytics.ts`, `pricing.ts`, CSV exports, receipts, and Cashfree gateway adapters to read integer paise exclusively.
2. Keep frontend UI inputs/display in rupees using `paiseToRupees` / `rupeesToPaise` boundaries (or expose `*Paise` fields with clear API schemas).
3. Run full Vitest suite (`npm test`) asserting exact paise arithmetic including fractional overstay/discount edge cases (e.g., 20% staff discount on odd amounts).

### Phase 4: Contract (`prisma migrate dev --name drop_legacy_float_money`)
1. Make `*Paise` columns `NOT NULL` with defaults.
2. Drop legacy `Float` money columns (or rename `*Paise` after backup snapshot on Neon branch).
3. Tag a Neon instant restore branch right before running `prisma migrate deploy` in production.

