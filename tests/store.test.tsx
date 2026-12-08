import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FinanceProvider,
  createEmptyState,
  getUserDataStorageKey,
  useFinance,
} from '../src/store/FinanceContext';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FinanceProvider username="tester">{children}</FinanceProvider>
);

const KEY = getUserDataStorageKey('tester');

function setup() {
  return renderHook(() => useFinance(), { wrapper });
}

describe('FinanceContext (v2) store', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('throws when used outside a FinanceProvider', () => {
    expect(() => renderHook(() => useFinance())).toThrow(/FinanceProvider/);
  });

  it('starts completely empty with ZERO demo data', () => {
    const { result } = setup();
    expect(result.current.transactions).toEqual([]);
    expect(result.current.budgets).toEqual([]);
    expect(result.current.goals).toEqual([]);
    expect(result.current.recurring).toEqual([]);
    expect(result.current.accounts).toEqual([]);
    expect(result.current.debts).toEqual([]);
    expect(result.current.customExpenseCategories).toEqual([]);
    expect(result.current.customIncomeCategories).toEqual([]);
    expect(result.current.currency).toBe('USD');
    expect(createEmptyState('EUR').currency).toBe('EUR');
  });

  it('does not expose any demo-reset API', () => {
    const { result } = setup();
    expect((result.current as unknown as Record<string, unknown>).resetDemoData).toBeUndefined();
  });

  it('falls back to an empty state on corrupted or invalid stored data', () => {
    window.localStorage.setItem(KEY, '{broken');
    expect(setup().result.current.transactions).toEqual([]);

    window.localStorage.setItem(KEY, JSON.stringify({ hello: 'world' }));
    expect(setup().result.current.transactions).toEqual([]);
  });

  it('migrates partial stored data (missing v2 arrays) safely', () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ transactions: [], budgets: [{ id: 'b', category: 'Dining', limit: 100 }], currency: 'CAD' })
    );
    const { result } = setup();
    expect(result.current.budgets).toHaveLength(1);
    expect(result.current.accounts).toEqual([]);
    expect(result.current.debts).toEqual([]);
    expect(result.current.customExpenseCategories).toEqual([]);
    expect(result.current.currency).toBe('CAD');
  });

  it('supports transaction CRUD, normalizes amounts, tags source and persists', () => {
    const { result } = setup();
    let id = '';
    act(() => {
      id = result.current.addTransaction({
        type: 'expense',
        amount: -88.5,
        category: 'Groceries',
        description: 'Fresh Market',
        date: '2026-05-12',
        paymentMethod: 'Credit Card',
      }).id;
    });
    expect(result.current.transactions).toHaveLength(1);
    expect(result.current.transactions[0].amount).toBe(88.5);
    expect(result.current.transactions[0].source).toBe('manual');

    act(() => {
      result.current.updateTransaction(id, { amount: -95.25, description: 'Fresh Market 2' });
    });
    expect(result.current.transactions[0]).toMatchObject({ amount: 95.25, description: 'Fresh Market 2' });

    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    expect(saved.transactions[0].id).toBe(id);

    act(() => {
      result.current.deleteTransaction(id);
    });
    expect(result.current.transactions).toHaveLength(0);
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? 'null').transactions).toHaveLength(0);
  });

  it('importTransactions tags CSV source and returns the imported count', () => {
    const { result } = setup();
    let count = 0;
    act(() => {
      count = result.current.importTransactions([
        { type: 'expense', amount: 10, category: 'Dining', description: 'A', date: '2026-05-01', paymentMethod: 'Cash' },
        { type: 'income', amount: 20, category: 'Gifts', description: 'B', date: '2026-05-02', paymentMethod: 'Cash' },
      ]);
    });
    expect(count).toBe(2);
    expect(result.current.transactions.every((t) => t.source === 'csv')).toBe(true);

    act(() => {
      count = result.current.importTransactions([]);
    });
    expect(count).toBe(0);
  });

  it('upserts budgets case-insensitively and deletes them', () => {
    const { result } = setup();
    act(() => {
      result.current.upsertBudget('Dining', 300);
    });
    act(() => {
      result.current.upsertBudget('dining', 450);
    });
    expect(result.current.budgets).toHaveLength(1);
    expect(result.current.budgets[0].limit).toBe(450);
    act(() => {
      result.current.deleteBudget(result.current.budgets[0].id);
    });
    expect(result.current.budgets).toHaveLength(0);
  });

  it('goals: contribute, withdraw clamps at 0, update, delete', () => {
    const { result } = setup();
    let id = '';
    act(() => {
      id = result.current.addGoal({ name: 'Bike', targetAmount: 1000, currentAmount: 100, deadline: '2027-01-01' }).id;
    });
    act(() => result.current.contributeToGoal(id, 250));
    expect(result.current.goals[0].currentAmount).toBe(350);
    act(() => result.current.withdrawFromGoal(id, 9999));
    expect(result.current.goals[0].currentAmount).toBe(0);
    act(() => result.current.contributeToGoal(id, 0));
    act(() => result.current.contributeToGoal(id, Number.NaN));
    expect(result.current.goals[0].currentAmount).toBe(0);
    act(() => result.current.updateGoal(id, { name: 'E-Bike', targetAmount: 0 }));
    expect(result.current.goals[0]).toMatchObject({ name: 'E-Bike', targetAmount: 1 });
    act(() => result.current.deleteGoal(id));
    expect(result.current.goals).toHaveLength(0);
  });

  it('recurring: add, toggle, log as transaction advances due date', () => {
    const { result } = setup();
    let id = '';
    act(() => {
      id = result.current.addRecurring({
        name: 'Streaming',
        type: 'expense',
        amount: 19.99,
        category: 'Subscriptions',
        frequency: 'monthly',
        nextDueDate: '2026-05-31',
        paymentMethod: 'Credit Card',
        isActive: true,
      }).id;
    });
    act(() => result.current.toggleRecurring(id));
    expect(result.current.recurring[0].isActive).toBe(false);

    act(() => {
      result.current.logRecurringAsTransaction(id, '2026-05-31');
    });
    expect(result.current.transactions).toHaveLength(1);
    expect(result.current.transactions[0]).toMatchObject({
      description: 'Streaming',
      amount: 19.99,
      recurringId: id,
      date: '2026-05-31',
    });
    expect(result.current.recurring[0].nextDueDate).toBe('2026-06-30');
    expect(result.current.recurring[0].lastLoggedDate).toBe('2026-05-31');

    let missing: unknown = 'x';
    act(() => {
      missing = result.current.logRecurringAsTransaction('nope');
    });
    expect(missing).toBeNull();
  });

  it('accounts: add, update, delete', () => {
    const { result } = setup();
    let id = '';
    act(() => {
      id = result.current.addAccount({ name: 'Main Checking', type: 'checking', balance: 1500, currency: 'USD', source: 'manual' }).id;
    });
    expect(result.current.accounts).toHaveLength(1);
    expect(result.current.accounts[0].balance).toBe(1500);
    act(() => result.current.updateAccount(id, { balance: 1800, name: 'Primary' }));
    expect(result.current.accounts[0]).toMatchObject({ balance: 1800, name: 'Primary' });
    act(() => result.current.deleteAccount(id));
    expect(result.current.accounts).toHaveLength(0);
  });

  it('debts: add normalizes, update, delete', () => {
    const { result } = setup();
    let id = '';
    act(() => {
      id = result.current.addDebt({ name: 'Card', balance: -50, apr: -3, minimumPayment: -10 }).id;
    });
    expect(result.current.debts[0]).toMatchObject({ balance: 0, apr: 0, minimumPayment: 0 });
    act(() => result.current.updateDebt(id, { balance: 1000, apr: 19.9, minimumPayment: 35 }));
    expect(result.current.debts[0]).toMatchObject({ balance: 1000, apr: 19.9, minimumPayment: 35 });
    act(() => result.current.deleteDebt(id));
    expect(result.current.debts).toHaveLength(0);
  });

  it('recordDebtPayment reduces balance (floor 0) and optionally logs a transaction', () => {
    const { result } = setup();
    let id = '';
    act(() => {
      id = result.current.addDebt({ name: 'Student Loan', lender: 'Navient', balance: 1000, apr: 5, minimumPayment: 100 }).id;
    });

    let tx: ReturnType<typeof result.current.recordDebtPayment> | undefined;
    act(() => {
      tx = result.current.recordDebtPayment(id, 250.5, true);
    });
    expect(result.current.debts[0].balance).toBe(749.5);
    expect(tx).toMatchObject({ type: 'expense', amount: 250.5, description: 'Debt Payment: Student Loan' });
    expect(result.current.transactions).toHaveLength(1);

    act(() => {
      tx = result.current.recordDebtPayment(id, 100, false);
    });
    expect(tx).toBeNull();
    expect(result.current.debts[0].balance).toBe(649.5);
    expect(result.current.transactions).toHaveLength(1);

    act(() => {
      result.current.recordDebtPayment(id, 99999, false);
    });
    expect(result.current.debts[0].balance).toBe(0);

    act(() => {
      tx = result.current.recordDebtPayment(id, 0, true);
    });
    expect(tx).toBeNull();
    act(() => {
      tx = result.current.recordDebtPayment('missing', 10, true);
    });
    expect(tx).toBeNull();
  });

  it('recordDebtPayment links the payment to a chosen account', () => {
    const { result } = setup();
    let debtId = '';
    let accId = '';
    act(() => {
      debtId = result.current.addDebt({ name: 'Car', balance: 500, apr: 4, minimumPayment: 50 }).id;
      accId = result.current.addAccount({ name: 'Joint Checking', type: 'checking', balance: 900, currency: 'USD', source: 'manual' }).id;
    });
    act(() => {
      result.current.recordDebtPayment(debtId, 50, true, accId);
    });
    expect(result.current.transactions[0]).toMatchObject({ accountId: accId, paymentMethod: 'Joint Checking' });
  });

  it('custom categories: add (trim/dedupe) and remove for both types', () => {
    const { result } = setup();
    let ok = false;
    act(() => {
      ok = result.current.addCustomCategory('expense', '  Pet Care ');
    });
    expect(ok).toBe(true);
    expect(result.current.customExpenseCategories).toEqual(['Pet Care']);

    act(() => {
      ok = result.current.addCustomCategory('expense', 'pet care');
    });
    expect(ok).toBe(false);
    act(() => {
      ok = result.current.addCustomCategory('income', '   ');
    });
    expect(ok).toBe(false);
    act(() => {
      ok = result.current.addCustomCategory('income', 'Side Hustle');
    });
    expect(ok).toBe(true);
    expect(result.current.customIncomeCategories).toEqual(['Side Hustle']);
    expect(result.current.customExpenseCategories).toEqual(['Pet Care']);

    act(() => result.current.removeCustomCategory('expense', 'PET CARE'));
    expect(result.current.customExpenseCategories).toEqual([]);
    act(() => result.current.removeCustomCategory('income', 'Side Hustle'));
    expect(result.current.customIncomeCategories).toEqual([]);
  });

  it('worksheets: save, copy from month, promote future->current, clear, and JSON backup round-trip', () => {
    const { result } = setup();
    act(() => {
      result.current.saveWorksheet('2026-05', {
        monthKey: '2026-05',
        incomeSources: [{ id: 'i1', name: 'Pay', amount: 3000 }],
        taxesCurrent: 400,
        taxesFuture: 450,
        expenses: [{ id: 'e1', name: 'Rent', current: 1200, future: 1300 }],
        debts: [{ id: 'd1', name: 'Card', current: 100, future: 200 }],
        earningsGrids: [],
        updatedAt: '2026-05-01T00:00:00Z',
      });
    });

    expect(result.current.worksheets['2026-05'].taxesCurrent).toBe(400);

    act(() => {
      const ok = result.current.copyWorksheetFromMonth('2026-05', '2026-06');
      expect(ok).toBe(true);
    });
    expect(result.current.worksheets['2026-06'].expenses[0].future).toBe(1300);

    act(() => {
      result.current.promoteFutureToCurrent('2026-06');
    });
    expect(result.current.worksheets['2026-06'].taxesCurrent).toBe(450);
    expect(result.current.worksheets['2026-06'].expenses[0].current).toBe(1300);
    expect(result.current.worksheets['2026-06'].debts[0].current).toBe(200);

    let json = '';
    act(() => {
      json = result.current.exportBackupJSON();
    });
    act(() => {
      result.current.clearWorksheet('2026-06');
      result.current.clearAllData();
    });
    expect(Object.keys(result.current.worksheets)).toHaveLength(0);

    act(() => {
      result.current.importBackupJSON(json);
    });
    expect(result.current.worksheets['2026-05'].incomeSources[0].amount).toBe(3000);
    expect(result.current.worksheets['2026-06'].expenses[0].current).toBe(1300);
  });

  it('JSON backup export → clear → import round-trips all data', () => {
    const { result } = setup();
    act(() => {
      result.current.addTransaction({ type: 'income', amount: 500, category: 'Salary', description: 'Pay', date: '2026-05-01', paymentMethod: 'Checking' });
      result.current.upsertBudget('Dining', 200);
      result.current.addGoal({ name: 'Trip', targetAmount: 900, currentAmount: 90, deadline: '2027-01-01' });
      result.current.addDebt({ name: 'Loan', balance: 700, apr: 6, minimumPayment: 40 });
      result.current.addAccount({ name: 'Bank', type: 'savings', balance: 3000, currency: 'USD', source: 'manual' });
      result.current.addCustomCategory('expense', 'Pet Care');
    });

    let json = '';
    act(() => {
      json = result.current.exportBackupJSON();
    });
    const parsed = JSON.parse(json);
    expect(parsed.app).toBe('VerdeLedger');
    expect(parsed.version).toBe(2);
    expect(parsed.username).toBe('tester');
    expect(parsed.state.transactions).toHaveLength(1);

    act(() => result.current.clearAllData());
    expect(result.current.transactions).toHaveLength(0);
    expect(result.current.debts).toHaveLength(0);
    expect(result.current.customExpenseCategories).toHaveLength(0);

    let res: ReturnType<typeof result.current.importBackupJSON> | undefined;
    act(() => {
      res = result.current.importBackupJSON(json);
    });
    expect(res).toMatchObject({
      ok: true,
      counts: { transactions: 1, accounts: 1, budgets: 1, goals: 1, recurring: 0, debts: 1 },
    });
    expect(result.current.transactions[0].description).toBe('Pay');
    expect(result.current.customExpenseCategories).toEqual(['Pet Care']);
    expect(result.current.accounts[0].name).toBe('Bank');
  });

  it('importBackupJSON accepts a bare state object and rejects invalid files without changing data', () => {
    const { result } = setup();
    act(() => {
      result.current.addDebt({ name: 'Keep', balance: 10, apr: 1, minimumPayment: 1 });
    });

    let res: ReturnType<typeof result.current.importBackupJSON> | undefined;
    act(() => {
      res = result.current.importBackupJSON('not json at all');
    });
    expect(res).toMatchObject({ ok: false });
    act(() => {
      res = result.current.importBackupJSON('42');
    });
    expect(res).toMatchObject({ ok: false });
    act(() => {
      res = result.current.importBackupJSON(JSON.stringify({ foo: 'bar' }));
    });
    expect(res).toMatchObject({ ok: false });
    expect(result.current.debts).toHaveLength(1);

    act(() => {
      res = result.current.importBackupJSON(JSON.stringify({ transactions: [], budgets: [], debts: [] }));
    });
    expect(res?.ok).toBe(true);
    expect(result.current.debts).toHaveLength(0);
  });

  it('clearAllData empties everything but keeps the currency; setCurrency works', () => {
    const { result } = setup();
    act(() => {
      result.current.setCurrency('EUR');
      result.current.addTransaction({ type: 'expense', amount: 1, category: 'Other', description: 'x', date: '2026-05-01', paymentMethod: 'Cash' });
    });
    expect(result.current.currency).toBe('EUR');
    act(() => result.current.clearAllData());
    expect(result.current.transactions).toHaveLength(0);
    expect(result.current.currency).toBe('EUR');
  });

  it('persists across remounts under the per-user namespaced key', () => {
    const first = setup();
    act(() => {
      first.result.current.addTransaction({ type: 'expense', amount: 9, category: 'Dining', description: 'Persisted', date: '2026-05-01', paymentMethod: 'Cash' });
    });
    first.unmount();
    const second = setup();
    expect(second.result.current.transactions.map((t) => t.description)).toEqual(['Persisted']);
    expect(window.localStorage.getItem(KEY)).toContain('Persisted');
    expect(getUserDataStorageKey('Tester ')).toBe(KEY);
  });
});
