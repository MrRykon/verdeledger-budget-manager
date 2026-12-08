import { describe, expect, it } from 'vitest';
import type { DailyEarningsGrid, MonthlyWorksheet, SheetLineItem } from '../src/types/finance';
import {
  cloneWorksheetForMonth,
  computeEarningsGridTotals,
  computeLineItemListTotals,
  computeLineItemTotals,
  computeWorksheetSummary,
  createBlankStarterWorksheet,
  createEmptyEarningsGrid,
  createEmptyWorksheet,
  exportWorksheetToCSV,
  promoteSheetFutureValues,
} from '../src/utils/worksheet';

describe('worksheet formula engine', () => {
  it('starts fresh worksheets completely empty with $0 totals and zero rows', () => {
    const empty = createEmptyWorksheet('2026-06');
    expect(empty.incomeSources).toEqual([]);
    expect(empty.expenses).toEqual([]);
    expect(empty.debts).toEqual([]);
    expect(empty.earningsGrids).toEqual([]);
    expect(empty.taxesCurrent).toBe(0);
    expect(empty.taxesFuture).toBe(0);

    const summary = computeWorksheetSummary(empty);
    expect(summary).toEqual({
      monthKey: '2026-06',
      totalIncome: 0,
      totalDebtsCurrent: 0,
      totalDebtsFuture: 0,
      taxesCurrent: 0,
      taxesFuture: 0,
      totalExpensesCurrent: 0,
      totalExpensesFuture: 0,
      totalOutflowCurrent: 0,
      totalOutflowFuture: 0,
      differenceCurrent: 0,
      differenceFuture: 0,
    });
  });

  it('creates blank starter structure with generic categories all initialized to $0', () => {
    const starter = createBlankStarterWorksheet('2026-06');
    expect(starter.expenses.length).toBeGreaterThan(0);
    expect(starter.debts.length).toBeGreaterThan(0);
    expect(starter.incomeSources.length).toBeGreaterThan(0);

    const summary = computeWorksheetSummary(starter);
    expect(summary.totalIncome).toBe(0);
    expect(summary.totalExpensesCurrent).toBe(0);
    expect(summary.totalExpensesFuture).toBe(0);
    expect(summary.totalDebtsCurrent).toBe(0);
    expect(summary.differenceCurrent).toBe(0);
  });

  it('recursively computes multi-level nested line items (parent -> child -> grandchild)', () => {
    const nested: SheetLineItem = {
      id: 'exp-transport',
      name: 'Transport',
      current: 9999, // ignored because children exist
      future: 8888,
      children: [
        { id: 'c1', name: 'Fuel', current: 120.5, future: 140 },
        {
          id: 'c2',
          name: 'Maintenance',
          current: 500, // ignored because grandchildren exist
          future: 500,
          children: [
            { id: 'gc1', name: 'Tires', current: 200, future: 150 },
            { id: 'gc2', name: 'Oil Change', current: 55.25, future: 60 },
          ],
        },
      ],
    };

    expect(computeLineItemTotals(nested)).toEqual({
      current: 375.75,
      future: 350,
    });
    expect(computeLineItemListTotals([nested])).toEqual({
      current: 375.75,
      future: 350,
    });
  });

  it('computes Daily Earnings Grid week totals, Period 1 (W1-W2), Period 2 (W3-W4), adjustments, and grand total', () => {
    const grid: DailyEarningsGrid = createEmptyEarningsGrid('Shift Earnings');
    grid.days.mon = [100, 110, 120, 130];
    grid.days.fri = [200, 200, 250, 250];
    grid.days.sat = [150, 150, 150, 150];
    grid.adjustment = [-25, 10, 0, 15];

    const totals = computeEarningsGridTotals(grid);
    expect(totals.weekTotals).toEqual([425, 470, 520, 545]);
    expect(totals.period1Total).toBe(895);
    expect(totals.period2Total).toBe(1065);
    expect(totals.adjustmentTotal).toBe(0);
    expect(totals.grandTotal).toBe(1960);
  });

  it('computes worksheet summary with linked Daily Earnings Grid, debts, taxes, and Current/Future differences', () => {
    const grid = createEmptyEarningsGrid('Grid A');
    grid.days.mon = [500, 500, 500, 500];

    const sheet: MonthlyWorksheet = {
      monthKey: '2026-06',
      incomeSources: [
        { id: 'inc-1', name: 'Base Pay', amount: 3000 },
        { id: 'inc-2', name: 'Variable Pay', amount: 999, linkedGridId: grid.id }, // resolves to 2000
      ],
      taxesCurrent: 600,
      taxesFuture: 650,
      expenses: [
        { id: 'e1', name: 'Housing', current: 1500, future: 1500 },
        {
          id: 'e2',
          name: 'Subscriptions',
          current: 0,
          future: 0,
          children: [
            { id: 'e2a', name: 'Streaming', current: 20, future: 25 },
            { id: 'e2b', name: 'Apps', current: 15, future: 15 },
          ],
        },
      ],
      debts: [{ id: 'd1', name: 'Card', current: 400, future: 600 }],
      earningsGrids: [grid],
      updatedAt: '2026-06-01T00:00:00Z',
    };

    const summary = computeWorksheetSummary(sheet);
    expect(summary.totalIncome).toBe(5000);
    expect(summary.totalDebtsCurrent).toBe(400);
    expect(summary.totalDebtsFuture).toBe(600);
    expect(summary.totalExpensesCurrent).toBe(1535);
    expect(summary.totalExpensesFuture).toBe(1540);
    expect(summary.totalOutflowCurrent).toBe(2535);
    expect(summary.totalOutflowFuture).toBe(2790);
    expect(summary.differenceCurrent).toBe(2465);
    expect(summary.differenceFuture).toBe(2210);

    // Promote Future -> Current
    const promoted = promoteSheetFutureValues(sheet);
    const promotedSummary = computeWorksheetSummary(promoted);
    expect(promotedSummary.taxesCurrent).toBe(650);
    expect(promotedSummary.totalDebtsCurrent).toBe(600);
    expect(promotedSummary.totalExpensesCurrent).toBe(1540);
    expect(promotedSummary.differenceCurrent).toBe(2210);

    // Clone to next month preserves structure and remaps linkedGridId
    const cloned = cloneWorksheetForMonth(sheet, '2026-07');
    expect(cloned.monthKey).toBe('2026-07');
    expect(cloned.earningsGrids[0].id).not.toBe(grid.id);
    expect(cloned.incomeSources[1].linkedGridId).toBe(cloned.earningsGrids[0].id);
    expect(computeWorksheetSummary(cloned).totalIncome).toBe(5000);

    // Export CSV contains key summary rows & grid
    const csv = exportWorksheetToCSV(sheet);
    expect(csv).toContain('Summary,Total Income,5000.00,5000.00');
    expect(csv).toContain('Summary,Difference,2465.00,2210.00');
    expect(csv).toContain('Earnings Grid,Grid A');
  });
});
