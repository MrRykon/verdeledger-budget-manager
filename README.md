# VerdeLedger — Personal Finance & Budget Manager

> **Live Website:** [Open VerdeLedger →](https://mrrykon.github.io/verdeledger-budget-manager/)

A clean, private, browser-based personal finance app with an interactive **Budget Sheet** (Today vs. Planned + 4-week Daily Pay Trackers), **Money Log** (Entries, Monthly Limits, Regular Bills), **Goals & Debts** (Savings Goals, Debt Payoff Planner, Balances), **Charts**, and **Paycheck Clearing Dates** (Received Date vs. Money Available Date).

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
