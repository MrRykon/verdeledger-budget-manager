import type {
  BudgetSheetEntryOption,
  DailyEarningsGrid,
  EarningsGridTotals,
  MonthlyWorksheet,
  RecurringFrequency,
  SheetIncomeSource,
  SheetLineItem,
  SheetPeriodOption,
  TransactionType,
  WorksheetSummary,
} from '../types/finance';

export const WEEKDAY_KEYS = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;

export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

function safeNum(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function computeLineItemTotals(item: SheetLineItem): {
  current: number;
  future: number;
} {
  if (item.children && item.children.length > 0) {
    let current = 0;
    let future = 0;
    for (const child of item.children) {
      const sub = computeLineItemTotals(child);
      current += sub.current;
      future += sub.future;
    }
    return {
      current: round2(current),
      future: round2(future),
    };
  }
  return {
    current: round2(safeNum(item.current)),
    future: round2(safeNum(item.future)),
  };
}

export function computeLineItemListTotals(items: SheetLineItem[]): {
  current: number;
  future: number;
} {
  let current = 0;
  let future = 0;
  for (const item of items) {
    const t = computeLineItemTotals(item);
    current += t.current;
    future += t.future;
  }
  return {
    current: round2(current),
    future: round2(future),
  };
}

export function computeEarningsGridTotals(
  grid: DailyEarningsGrid
): EarningsGridTotals {
  const weekTotals: [number, number, number, number] = [0, 0, 0, 0];
  let adjustmentTotal = 0;

  for (let w = 0; w < 4; w++) {
    let daySum = 0;
    for (const dayKey of WEEKDAY_KEYS) {
      const arr = grid.days[dayKey] ?? [];
      daySum += safeNum(arr[w]);
    }
    const adj = safeNum(grid.adjustment?.[w]);
    adjustmentTotal += adj;
    weekTotals[w] = round2(daySum + adj);
  }

  const period1Total = round2(weekTotals[0] + weekTotals[1]);
  const period2Total = round2(weekTotals[2] + weekTotals[3]);
  const grandTotal = round2(period1Total + period2Total);

  return {
    weekTotals,
    period1Total,
    period2Total,
    adjustmentTotal: round2(adjustmentTotal),
    grandTotal,
  };
}

export function resolveIncomeSourceAmount(
  source: SheetIncomeSource,
  grids: DailyEarningsGrid[]
): number {
  if (source.linkedGridId) {
    const linked = grids.find((g) => g.id === source.linkedGridId);
    if (linked) {
      return computeEarningsGridTotals(linked).grandTotal;
    }
  }
  return round2(safeNum(source.amount));
}

export function computeWorksheetSummary(
  sheet: MonthlyWorksheet
): WorksheetSummary {
  const totalIncome = round2(
    sheet.incomeSources.reduce(
      (sum, src) => sum + resolveIncomeSourceAmount(src, sheet.earningsGrids),
      0
    )
  );

  const debtsTotals = computeLineItemListTotals(sheet.debts);
  const expensesTotals = computeLineItemListTotals(sheet.expenses);
  const taxesCurrent = round2(safeNum(sheet.taxesCurrent));
  const taxesFuture = round2(safeNum(sheet.taxesFuture));

  const totalOutflowCurrent = round2(
    debtsTotals.current + taxesCurrent + expensesTotals.current
  );
  const totalOutflowFuture = round2(
    debtsTotals.future + taxesFuture + expensesTotals.future
  );

  return {
    monthKey: sheet.monthKey,
    totalIncome,
    totalDebtsCurrent: debtsTotals.current,
    totalDebtsFuture: debtsTotals.future,
    taxesCurrent,
    taxesFuture,
    totalExpensesCurrent: expensesTotals.current,
    totalExpensesFuture: expensesTotals.future,
    totalOutflowCurrent,
    totalOutflowFuture,
    differenceCurrent: round2(totalIncome - totalOutflowCurrent),
    differenceFuture: round2(totalIncome - totalOutflowFuture),
  };
}

export function createEmptyWorksheet(monthKey: string): MonthlyWorksheet {
  return {
    monthKey,
    incomeSources: [],
    taxesCurrent: 0,
    taxesFuture: 0,
    expenses: [],
    debts: [],
    earningsGrids: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptyEarningsGrid(
  name = 'Daily Earnings Grid'
): DailyEarningsGrid {
  return {
    id: makeId('grid'),
    name,
    days: {
      mon: [0, 0, 0, 0],
      tue: [0, 0, 0, 0],
      wed: [0, 0, 0, 0],
      thu: [0, 0, 0, 0],
      fri: [0, 0, 0, 0],
      sat: [0, 0, 0, 0],
      sun: [0, 0, 0, 0],
    },
    adjustment: [0, 0, 0, 0],
  };
}

export function createBlankStarterWorksheet(
  monthKey: string
): MonthlyWorksheet {
  const row = (
    name: string,
    children?: SheetLineItem[]
  ): SheetLineItem => ({
    id: makeId('item'),
    name,
    current: 0,
    future: 0,
    ...(children ? { children } : {}),
  });

  return {
    monthKey,
    incomeSources: [
      { id: makeId('inc'), name: 'Primary Income', amount: 0 },
      { id: makeId('inc'), name: 'Secondary Income', amount: 0 },
    ],
    taxesCurrent: 0,
    taxesFuture: 0,
    expenses: [
      row('Housing'),
      row('Utilities'),
      row('Food & Groceries'),
      row('Transport', [
        row('Fuel'),
        row('Transit & Rides'),
        row('Insurance'),
      ]),
      row('Subscriptions', [
        row('Streaming'),
        row('Cloud & Apps'),
      ]),
      row('Entertainment', [
        row('Dining Out'),
        row('Activities'),
      ]),
    ],
    debts: [
      row('Credit Card'),
      row('Loan Payment'),
    ],
    earningsGrids: [],
    updatedAt: new Date().toISOString(),
  };
}

function cloneLineItem(item: SheetLineItem): SheetLineItem {
  return {
    id: makeId('item'),
    name: item.name,
    current: safeNum(item.current),
    future: safeNum(item.future),
    ...(item.children && item.children.length > 0
      ? { children: item.children.map(cloneLineItem) }
      : {}),
  };
}

export function cloneWorksheetForMonth(
  source: MonthlyWorksheet,
  targetMonthKey: string
): MonthlyWorksheet {
  const gridIdMap = new Map<string, string>();
  const earningsGrids: DailyEarningsGrid[] = source.earningsGrids.map((g) => {
    const newId = makeId('grid');
    gridIdMap.set(g.id, newId);
    return {
      id: newId,
      name: g.name,
      days: {
        mon: [...g.days.mon],
        tue: [...g.days.tue],
        wed: [...g.days.wed],
        thu: [...g.days.thu],
        fri: [...g.days.fri],
        sat: [...g.days.sat],
        sun: [...g.days.sun],
      },
      adjustment: [...g.adjustment],
    };
  });

  const incomeSources: SheetIncomeSource[] = source.incomeSources.map((src) => ({
    id: makeId('inc'),
    name: src.name,
    amount: safeNum(src.amount),
    linkedGridId: src.linkedGridId
      ? gridIdMap.get(src.linkedGridId)
      : undefined,
  }));

  return {
    monthKey: targetMonthKey,
    incomeSources,
    taxesCurrent: safeNum(source.taxesCurrent),
    taxesFuture: safeNum(source.taxesFuture),
    expenses: source.expenses.map(cloneLineItem),
    debts: source.debts.map(cloneLineItem),
    earningsGrids,
    updatedAt: new Date().toISOString(),
  };
}

function promoteItemFutureToCurrent(item: SheetLineItem): SheetLineItem {
  if (item.children && item.children.length > 0) {
    return {
      ...item,
      children: item.children.map(promoteItemFutureToCurrent),
    };
  }
  return {
    ...item,
    current: safeNum(item.future),
  };
}

export function promoteSheetFutureValues(
  sheet: MonthlyWorksheet
): MonthlyWorksheet {
  return {
    ...sheet,
    taxesCurrent: safeNum(sheet.taxesFuture),
    expenses: sheet.expenses.map(promoteItemFutureToCurrent),
    debts: sheet.debts.map(promoteItemFutureToCurrent),
    updatedAt: new Date().toISOString(),
  };
}

function csvCell(val: string | number): string {
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportWorksheetToCSV(sheet: MonthlyWorksheet): string {
  const summary = computeWorksheetSummary(sheet);
  const lines: string[] = [];

  lines.push(['Section', 'Item', 'Current', 'Future', 'Notes'].map(csvCell).join(','));

  for (const src of sheet.incomeSources) {
    const amt = resolveIncomeSourceAmount(src, sheet.earningsGrids);
    const linked = src.linkedGridId
      ? sheet.earningsGrids.find((g) => g.id === src.linkedGridId)?.name
      : undefined;
    lines.push(
      [
        'Income',
        src.name,
        amt.toFixed(2),
        amt.toFixed(2),
        linked ? `Linked: ${linked}` : '',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  lines.push(
    ['Summary', 'Total Income', summary.totalIncome.toFixed(2), summary.totalIncome.toFixed(2), '']
      .map(csvCell)
      .join(',')
  );
  lines.push(
    [
      'Summary',
      'Debts',
      summary.totalDebtsCurrent.toFixed(2),
      summary.totalDebtsFuture.toFixed(2),
      '',
    ]
      .map(csvCell)
      .join(',')
  );
  lines.push(
    [
      'Summary',
      'Taxes',
      summary.taxesCurrent.toFixed(2),
      summary.taxesFuture.toFixed(2),
      '',
    ]
      .map(csvCell)
      .join(',')
  );
  lines.push(
    [
      'Summary',
      'Expenses',
      summary.totalExpensesCurrent.toFixed(2),
      summary.totalExpensesFuture.toFixed(2),
      '',
    ]
      .map(csvCell)
      .join(',')
  );
  lines.push(
    [
      'Summary',
      'Difference',
      summary.differenceCurrent.toFixed(2),
      summary.differenceFuture.toFixed(2),
      '',
    ]
      .map(csvCell)
      .join(',')
  );

  const pushHierarchy = (
    section: string,
    items: SheetLineItem[],
    depth = 0
  ) => {
    for (const item of items) {
      const totals = computeLineItemTotals(item);
      const indent = '  '.repeat(depth);
      const hasChildren = Boolean(item.children && item.children.length > 0);
      lines.push(
        [
          section,
          `${indent}${item.name}`,
          totals.current.toFixed(2),
          totals.future.toFixed(2),
          hasChildren ? 'Auto-sum' : '',
        ]
          .map(csvCell)
          .join(',')
      );
      if (item.children && item.children.length > 0) {
        pushHierarchy(section, item.children, depth + 1);
      }
    }
  };

  pushHierarchy('Expense', sheet.expenses);
  pushHierarchy('Debt', sheet.debts);

  for (const grid of sheet.earningsGrids) {
    const totals = computeEarningsGridTotals(grid);
    lines.push(['Earnings Grid', grid.name, '', '', ''].map(csvCell).join(','));
    lines.push(
      ['Day', 'Week 1', 'Week 2', 'Week 3', 'Week 4'].map(csvCell).join(',')
    );
    for (const dayKey of WEEKDAY_KEYS) {
      const vals = grid.days[dayKey] ?? [0, 0, 0, 0];
      lines.push(
        [
          WEEKDAY_LABELS[dayKey],
          safeNum(vals[0]).toFixed(2),
          safeNum(vals[1]).toFixed(2),
          safeNum(vals[2]).toFixed(2),
          safeNum(vals[3]).toFixed(2),
        ]
          .map(csvCell)
          .join(',')
      );
    }
    lines.push(
      [
        'Adjustments',
        safeNum(grid.adjustment[0]).toFixed(2),
        safeNum(grid.adjustment[1]).toFixed(2),
        safeNum(grid.adjustment[2]).toFixed(2),
        safeNum(grid.adjustment[3]).toFixed(2),
      ]
        .map(csvCell)
        .join(',')
    );
    lines.push(
      [
        'Week Totals',
        totals.weekTotals[0].toFixed(2),
        totals.weekTotals[1].toFixed(2),
        totals.weekTotals[2].toFixed(2),
        totals.weekTotals[3].toFixed(2),
      ]
        .map(csvCell)
        .join(',')
    );
    lines.push(
      [
        'Period Summary',
        `Period 1: ${totals.period1Total.toFixed(2)}`,
        `Period 2: ${totals.period2Total.toFixed(2)}`,
        `Grand Total: ${totals.grandTotal.toFixed(2)}`,
        '',
      ]
        .map(csvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}

export function getBudgetSheetOptions(
  sheet: MonthlyWorksheet | undefined,
  type?: TransactionType
): BudgetSheetEntryOption[] {
  if (!sheet) return [];

  const options: BudgetSheetEntryOption[] = [];

  if (!type || type === 'income') {
    for (const src of sheet.incomeSources) {
      const name = src.name.trim() || 'Income Source';
      const amount = round2(resolveIncomeSourceAmount(src, sheet.earningsGrids));
      options.push({
        sheetItemId: `inc:${src.id}`,
        type: 'income',
        name,
        label: name,
        category: 'Salary',
        amount,
        plannedAmount: amount,
        linkedGridId: src.linkedGridId,
        depositMethod: src.depositMethod,
        receivedDate: src.receivedDate,
        clearingDays: src.clearingDays,
        availableDate: src.availableDate,
      });
    }
  }

  if (!type || type === 'expense') {
    const walkExpenses = (
      items: SheetLineItem[],
      trail: string[],
      topCategory?: string
    ) => {
      for (const item of items) {
        const cleanName = item.name.trim() || 'Expense';
        const rootCat = topCategory || cleanName;
        const nextTrail = [...trail, cleanName];
        if (item.children && item.children.length > 0) {
          walkExpenses(item.children, nextTrail, rootCat);
        } else {
          const currentAmt = round2(Math.max(0, safeNum(item.current)));
          const plannedAmt = round2(Math.max(0, safeNum(item.future)));
          options.push({
            sheetItemId: `exp:${item.id}`,
            type: 'expense',
            name: cleanName,
            label: nextTrail.join(' › '),
            category: rootCat,
            amount: currentAmt > 0 ? currentAmt : plannedAmt,
            plannedAmount: plannedAmt,
          });
        }
      }
    };

    walkExpenses(sheet.expenses, []);
  }

  return options;
}

function findExpenseLeafById(
  items: SheetLineItem[],
  targetId: string
): SheetLineItem | null {
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      const found = findExpenseLeafById(item.children, targetId);
      if (found) return found;
    } else if (item.id === targetId) {
      return item;
    }
  }
  return null;
}

export function resolveBudgetSheetOptionForPeriod(
  sheet: MonthlyWorksheet | undefined,
  sheetItemId: string,
  period: SheetPeriodOption = 'full'
): number | null {
  if (!sheet || !sheetItemId) return null;
  const normalized = sheetItemId.replace(/^sheet-/, '');

  if (normalized.startsWith('inc:')) {
    const srcId = normalized.slice(4);
    const src = sheet.incomeSources.find((s) => s.id === srcId);
    if (!src) return null;

    const fullAmount = round2(resolveIncomeSourceAmount(src, sheet.earningsGrids));
    const linkedGrid = src.linkedGridId
      ? sheet.earningsGrids.find((g) => g.id === src.linkedGridId)
      : undefined;

    if (linkedGrid) {
      const totals = computeEarningsGridTotals(linkedGrid);
      switch (period) {
        case 'period1':
          return round2(totals.period1Total);
        case 'period2':
          return round2(totals.period2Total);
        case 'week1':
          return round2(totals.weekTotals[0]);
        case 'week2':
          return round2(totals.weekTotals[1]);
        case 'week3':
          return round2(totals.weekTotals[2]);
        case 'week4':
          return round2(totals.weekTotals[3]);
        case 'half':
          return round2(totals.grandTotal / 2);
        case 'quarter':
          return round2(totals.grandTotal / 4);
        case 'full':
        default:
          return round2(totals.grandTotal);
      }
    }

    switch (period) {
      case 'period1':
      case 'period2':
      case 'half':
        return round2(fullAmount / 2);
      case 'week1':
      case 'week2':
      case 'week3':
      case 'week4':
      case 'quarter':
        return round2(fullAmount / 4);
      case 'full':
      default:
        return fullAmount;
    }
  }

  if (normalized.startsWith('exp:')) {
    const expId = normalized.slice(4);
    const leaf = findExpenseLeafById(sheet.expenses, expId);
    if (!leaf) return null;
    const currentAmt = round2(Math.max(0, safeNum(leaf.current)));
    const plannedAmt = round2(Math.max(0, safeNum(leaf.future)));
    const fullAmount = currentAmt > 0 ? currentAmt : plannedAmt;

    switch (period) {
      case 'period1':
      case 'period2':
      case 'half':
        return round2(fullAmount / 2);
      case 'week1':
      case 'week2':
      case 'week3':
      case 'week4':
      case 'quarter':
        return round2(fullAmount / 4);
      case 'full':
      default:
        return fullAmount;
    }
  }

  return null;
}

export function getSheetPeriodChoices(
  sheet: MonthlyWorksheet | undefined,
  sheetItemId: string,
  frequency: RecurringFrequency
): Array<{ period: SheetPeriodOption; label: string; amount: number }> {
  if (!sheet || !sheetItemId) return [];
  const normalized = sheetItemId.replace(/^sheet-/, '');

  if (normalized.startsWith('inc:')) {
    const srcId = normalized.slice(4);
    const src = sheet.incomeSources.find((s) => s.id === srcId);
    if (!src) return [];

    const linkedGrid = src.linkedGridId
      ? sheet.earningsGrids.find((g) => g.id === src.linkedGridId)
      : undefined;

    if (linkedGrid) {
      const totals = computeEarningsGridTotals(linkedGrid);
      if (frequency === 'biweekly') {
        return [
          {
            period: 'period1',
            label: 'Period 1 (Weeks 1–2)',
            amount: round2(totals.period1Total),
          },
          {
            period: 'period2',
            label: 'Period 2 (Weeks 3–4)',
            amount: round2(totals.period2Total),
          },
          {
            period: 'half',
            label: 'Half of Month (÷ 2)',
            amount: round2(totals.grandTotal / 2),
          },
          {
            period: 'full',
            label: 'Full Month',
            amount: round2(totals.grandTotal),
          },
        ];
      }
      if (frequency === 'weekly') {
        return [
          { period: 'week1', label: 'Week 1', amount: round2(totals.weekTotals[0]) },
          { period: 'week2', label: 'Week 2', amount: round2(totals.weekTotals[1]) },
          { period: 'week3', label: 'Week 3', amount: round2(totals.weekTotals[2]) },
          { period: 'week4', label: 'Week 4', amount: round2(totals.weekTotals[3]) },
          {
            period: 'quarter',
            label: 'Weekly Average (÷ 4)',
            amount: round2(totals.grandTotal / 4),
          },
        ];
      }
      return [
        {
          period: 'full',
          label: 'Full Month',
          amount: round2(totals.grandTotal),
        },
        {
          period: 'period1',
          label: 'Period 1 (Weeks 1–2)',
          amount: round2(totals.period1Total),
        },
        {
          period: 'period2',
          label: 'Period 2 (Weeks 3–4)',
          amount: round2(totals.period2Total),
        },
      ];
    }

    const fullAmount = round2(resolveIncomeSourceAmount(src, sheet.earningsGrids));
    if (frequency === 'biweekly') {
      return [
        {
          period: 'half',
          label: 'Per Paycheck (Half of Month)',
          amount: round2(fullAmount / 2),
        },
        {
          period: 'full',
          label: 'Full Budget Sheet Amount',
          amount: fullAmount,
        },
      ];
    }
    if (frequency === 'weekly') {
      return [
        {
          period: 'quarter',
          label: 'Weekly Average (÷ 4)',
          amount: round2(fullAmount / 4),
        },
        {
          period: 'full',
          label: 'Full Budget Sheet Amount',
          amount: fullAmount,
        },
      ];
    }
    return [
      {
        period: 'full',
        label: 'Full Budget Sheet Amount',
        amount: fullAmount,
      },
      {
        period: 'half',
        label: 'Half of Month (÷ 2)',
        amount: round2(fullAmount / 2),
      },
    ];
  }

  const fullAmount = resolveBudgetSheetOptionForPeriod(sheet, normalized, 'full');
  if (fullAmount === null) return [];

  if (frequency === 'biweekly') {
    return [
      {
        period: 'half',
        label: 'Per Paycheck (Half of Month)',
        amount: round2(fullAmount / 2),
      },
      {
        period: 'full',
        label: 'Full Budget Sheet Amount',
        amount: fullAmount,
      },
    ];
  }

  if (frequency === 'weekly') {
    return [
      {
        period: 'quarter',
        label: 'Weekly Average (÷ 4)',
        amount: round2(fullAmount / 4),
      },
      {
        period: 'full',
        label: 'Full Budget Sheet Amount',
        amount: fullAmount,
      },
    ];
  }

  return [
    {
      period: 'full',
      label: 'Full Budget Sheet Amount',
      amount: fullAmount,
    },
    {
      period: 'half',
      label: 'Half of Month (÷ 2)',
      amount: round2(fullAmount / 2),
    },
  ];
}
