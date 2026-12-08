import { describe, expect, it } from 'vitest';
import type { Transaction } from '../src/types/finance';
import { exportTransactionsToCSV, parseTransactionsFromCSV } from '../src/utils/csv';

describe('CSV export & import utilities', () => {
  it('exports transactions and round-trips special characters (commas, quotes, newlines)', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-1',
        type: 'expense',
        amount: 42.5,
        category: 'Dining',
        description: 'Cafe "Lumina", Downtown',
        date: '2026-05-10',
        paymentMethod: 'Credit Card',
        notes: 'Line 1\nLine 2',
        createdAt: '2026-05-10T10:00:00Z',
      },
      {
        id: 'tx-2',
        type: 'income',
        amount: 3500,
        category: 'Salary',
        description: 'Biweekly Paycheck',
        date: '2026-05-01',
        paymentMethod: 'Bank Transfer',
        createdAt: '2026-05-01T08:00:00Z',
      },
    ];

    const csv = exportTransactionsToCSV(txs);
    const { transactions, errors } = parseTransactionsFromCSV(csv);

    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]).toEqual({
      date: '2026-05-10',
      type: 'expense',
      category: 'Dining',
      description: 'Cafe "Lumina", Downtown',
      amount: 42.5,
      paymentMethod: 'Credit Card',
      notes: 'Line 1\nLine 2',
    });
    expect(transactions[1]).toEqual({
      date: '2026-05-01',
      type: 'income',
      category: 'Salary',
      description: 'Biweekly Paycheck',
      amount: 3500,
      paymentMethod: 'Bank Transfer',
      notes: undefined,
    });
  });

  it('handles BOM, CRLF, currency symbols in amounts, and inferred types when type column is omitted', () => {
    const csv =
      '\uFEFFdate,description,amount\r\n2026-05-02,Coffee,"$4.75"\r\n2026-05-03,Refund,-25.00\r\n';
    const { transactions, errors } = parseTransactionsFromCSV(csv);

    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]).toMatchObject({
      date: '2026-05-02',
      type: 'income',
      amount: 4.75,
      description: 'Coffee',
      category: 'Other',
      paymentMethod: 'Checking',
    });
    expect(transactions[1]).toMatchObject({
      date: '2026-05-03',
      type: 'expense',
      amount: 25,
      description: 'Refund',
    });
  });

  it('reports clear validation errors for empty files, missing required columns, and invalid rows', () => {
    expect(parseTransactionsFromCSV('   \n  ').errors).toContain('CSV file is empty.');

    const missingCols = parseTransactionsFromCSV('category,description\nFood,Lunch');
    expect(missingCols.transactions).toHaveLength(0);
    expect(missingCols.errors[0]).toContain('"date" and "amount"');

    const badRows = parseTransactionsFromCSV(
      [
        'date,type,category,description,amount',
        '05/10/2026,expense,Dining,Bad date,15.00',
        '2026-05-10,expense,Dining,Zero amount,0',
        '2026-05-10,transfer,Dining,Bad type,25.00',
        '2026-05-11,expense,Dining,Valid row,18.50',
      ].join('\n')
    );

    expect(badRows.transactions).toHaveLength(1);
    expect(badRows.transactions[0].description).toBe('Valid row');
    expect(badRows.errors).toHaveLength(3);
    expect(badRows.errors[0]).toContain('Row 2');
    expect(badRows.errors[1]).toContain('Row 3');
    expect(badRows.errors[2]).toContain('Row 4');
  });
});
