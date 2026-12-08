# Personal Finance & Budget Manager (VerdeLedger v6) — Specification & Data Contract

## Overview
A calm, beginner-friendly personal finance and budget workbook built with React, TypeScript, and Vite. Zero demo data, synchronous instant auto-saving to per-user `localStorage`, unified cross-page tracking without double-counting, and optional local Plaid bank sync.

## Cross-Page Connected Architecture
- **Synchronous Auto-Save (`FinanceContext.tsx`, `AuthContext.tsx`)**: Every state mutation persists synchronously to `localStorage` (+ `beforeunload` flush), exposing `lastSavedAt` and shared `selectedMonth` / `setSelectedMonth`. Rapid cell edits in `WorksheetView` use functional `updateWorksheet(monthKey, updater)`.
- **Unified Calculations (`src/utils/finance.ts`)**: `getUnifiedMonthEntries`, `calculateUnifiedMonthSummary`, `calculateUnifiedCategoryBreakdown`, `calculateUnifiedMonthlyTrends`, and `calculateUnifiedBudgetProgress` combine Money Log (`transactions`) and Budget Sheet (`worksheets[monthKey]` Today values) seamlessly without double-counting any `sheetItemId` already copied into `transactions`.
- **Automatic Manual Account Sync**: Adding, editing, deleting, or logging debt payments linked to a manual account (`source: 'manual'`) automatically updates that account's balance in `My Balances` (Plaid-synced account balances are never modified manually).
- **Optional Plaid Bank Sync (`src/services/plaidClient.ts`, `AccountsView.tsx`)**: Plain-English **Connect Your Bank (Plaid)** card with **Connect Bank**, **Sync Now**, disconnect, liabilities/recurring import, and collapsible **Setup Guide & Server Settings** so offline standalone `VerdeLedger.html` stays clean and error-free.
- **Paycheck Clearing & Availability (`src/utils/finance.ts`, `WorksheetView.tsx`, `TransactionsView.tsx`, `RecurringView.tsx`)**: Track `depositMethod`, `receivedDate`, `clearingDays` (business-day banking hold calculation via `calculateAvailableDate`), and `availableDate` across Money Log, Budget Sheet, and Regular Bills & Paychecks, separating **Available Now** vs **Clearing Soon** via `calculateCashAvailability`.
- **Interactive Graphs (`AnalyticsView.tsx`)**: 6-month Income vs. Spending bar chart, 6-month Left Over (Net Flow) area chart, interactive Spending Breakdown donut, Budget Sheet Today vs. Planned comparison chart, and Savings Goals & Debt progress bars.
