# VerdeLedger — Personal Finance & Budget Manager

[![Open Live Website](https://img.shields.io/badge/Live%20Website-Open%20VerdeLedger-059669?style=for-the-badge)](https://mrrykon.github.io/verdeledger-budget-manager/)

> **Live Website:** [https://mrrykon.github.io/verdeledger-budget-manager/](https://mrrykon.github.io/verdeledger-budget-manager/)

A clean, private, browser-based personal finance app centered around a **Budget-Sheet-first workflow**:

- **Budget Sheet (Master Hub)**: Enter your monthly income, bills, subscriptions, debt payments, and 4-week Daily Pay Trackers once — automatically updating **Home**, **Money Log options**, **Monthly Limits**, **Regular Bills**, **Debts**, and **Charts**.
- **Live Cloud Sync (PC ↔ Phone)**: Connect a free private GitHub Gist token in **My Profile** (and scan the pairing QR code on your phone) for automatic two-way background sync between your PC and phone — or use One-Time Transfer (`VL1:` / `.json`) with zero tokens.
- **Money Log (`+ Add Entry`)**: Fast everyday logging for spending and income outside the Budget Sheet (with 1-tap quick chips and Undo Delete) or linked directly to Budget Sheet items with zero double-counting.
- **Paycheck Clearing Dates**: Track **Check Received Date** vs. **Money Available Date** with Direct Deposit, Paper Check, Mobile Check, and ACH hold-day defaults, plus **Daily Safe Spend** on Home.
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
