# VerdeLedger Local Plaid Server

This optional local Node/Express backend keeps your Plaid `PLAID_SECRET` and bank `access_token` values safely off the browser.

## Setup

1. Copy `.env.example` to `.env` inside `server/`:
   ```powershell
   Copy-Item server\.env.example server\.env
   ```
2. Sign in to the [Plaid Dashboard](https://dashboard.plaid.com/) and paste your Sandbox (or Production) credentials into `server/.env`:
   - `PLAID_CLIENT_ID`
   - `PLAID_SECRET`
   - `PLAID_ENV=sandbox`
3. Install dependencies once (if not already installed):
   ```powershell
   Set-Location server
   npm.cmd install
   ```
4. Start the server from the project root (`budget-manager/`):
   ```powershell
   npm.cmd run server
   ```
   The server listens on `http://localhost:8787` by default (`GET /api/plaid/health`).
