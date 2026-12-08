# VerdeLedger — Personal Finance & Budget Manager

A clean, private, browser-based personal finance app centered around a **Budget-Sheet-first workflow**:

- **Budget Sheet (Master Hub)**: Enter your monthly income, bills, subscriptions, and 4-week Daily Pay Trackers once — automatically updating **Home**, **Money Log options**, **Monthly Limits**, **Regular Bills**, and **Charts** (while **Debts** stay completely independent).
- **Money Log (`+ Add Entry`)**: Pick an income source or bill straight from your Budget Sheet (auto-filling amounts and check clearing timing with zero double-counting) or log extra everyday expenses (like food or coffee) outside the sheet.
- **Paycheck Clearing Dates**: Track **Check Received Date** vs. **Money Available Date** with Direct Deposit, Paper Check, Mobile Check, and ACH hold-day defaults.
- **Cross-Device PC-to-Phone Login**: Move your local account and all numbers to your phone or another browser via scannable QR Code, Phone Login Link (`#transfer=`), Sync Code (`VL1:`), or Account File (`.json`), with optional PIN protection.
- **Optional Bank Sync (Plaid)**: Connect banks via the local Node/Express backend to sync balances, match bank transactions to your Budget Sheet, and pull bank totals into your sheet.

All personal data starts blank with **zero demo data** and auto-saves locally per user profile in `localStorage`.

---

## Quick Start (Standalone HTML)

After building, double-click `VerdeLedger.html` in the project root to open the complete app offline in any modern browser — no server required.

## Development

> On Windows PowerShell where `npm.ps1` is restricted, use `npm.cmd` and `npx.cmd`.

```powershell
# Install frontend dependencies
npm.cmd install

# Start the Vite dev server
npm.cmd run dev

# Run the automated test suite
npm.cmd test

# Typecheck + build dist/ and regenerate standalone VerdeLedger.html
npm.cmd run build
```

## Optional Local Plaid Bank Sync Server

To connect real bank accounts via Plaid Sandbox/Production without exposing secrets in the browser:

1. Install server dependencies:
   ```powershell
   Set-Location server
   npm.cmd install
   ```
2. Copy `server/.env.example` to `server/.env` and add your `PLAID_CLIENT_ID` and `PLAID_SECRET`.
3. Start the backend from the project root:
   ```powershell
   npm.cmd run server
   ```
4. Open **Goals & Debts → My Balances** in the app and click **Connect Bank**.
