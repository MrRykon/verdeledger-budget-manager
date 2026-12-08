import type { NewTransactionInput, Transaction, TransactionType } from '../types/finance';

const CSV_HEADERS = [
  'date',
  'type',
  'category',
  'description',
  'amount',
  'paymentMethod',
  'notes',
  'tags',
] as const;

function escapeCSVField(value: string | number | undefined): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTransactionsToCSV(transactions: Transaction[]): string {
  const lines = [CSV_HEADERS.join(',')];

  for (const tx of transactions) {
    lines.push(
      [
        escapeCSVField(tx.date),
        escapeCSVField(tx.type),
        escapeCSVField(tx.category),
        escapeCSVField(tx.description),
        escapeCSVField(tx.amount.toFixed(2)),
        escapeCSVField(tx.paymentMethod),
        escapeCSVField(tx.notes ?? ''),
        escapeCSVField((tx.tags ?? []).join('; ')),
      ].join(',')
    );
  }

  return lines.join('\n');
}

function parseCSVRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const cleanText = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function parseTransactionsFromCSV(csvText: string): {
  transactions: NewTransactionInput[];
  errors: string[];
} {
  const rows = parseCSVRows(csvText);
  if (rows.length === 0) {
    return { transactions: [], errors: ['CSV file is empty.'] };
  }

  const headerRow = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader =
    headerRow.includes('date') ||
    headerRow.includes('amount') ||
    headerRow.includes('description');

  const colIndex = (names: string[], fallback: number): number => {
    if (!hasHeader) return fallback;
    for (const name of names) {
      const idx = headerRow.indexOf(name);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const dateIdx = colIndex(['date'], 0);
  const typeIdx = colIndex(['type'], 1);
  const categoryIdx = colIndex(['category'], 2);
  const descIdx = colIndex(['description', 'merchant', 'name', 'title'], 3);
  const amountIdx = colIndex(['amount', 'value'], 4);
  const methodIdx = colIndex(['paymentmethod', 'payment_method', 'account', 'method'], 5);
  const notesIdx = colIndex(['notes', 'note', 'memo'], 6);
  const tagsIdx = colIndex(['tags', 'tag'], 7);

  if (dateIdx === -1 || amountIdx === -1) {
    return {
      transactions: [],
      errors: ['CSV must include at least "date" and "amount" columns.'],
    };
  }

  const startRow = hasHeader ? 1 : 0;
  const transactions: NewTransactionInput[] = [];
  const errors: string[] = [];

  for (let i = startRow; i < rows.length; i++) {
    const r = rows[i];
    const lineNum = i + 1;

    const rawDate = (r[dateIdx] ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      errors.push(`Row ${lineNum}: invalid date "${rawDate}" (expected YYYY-MM-DD).`);
      continue;
    }

    const rawAmountStr = (r[amountIdx] ?? '').replace(/[$,\s]/g, '');
    const parsedAmount = Number(rawAmountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      errors.push(`Row ${lineNum}: invalid amount "${r[amountIdx] ?? ''}".`);
      continue;
    }

    const rawType = (typeIdx !== -1 ? r[typeIdx] ?? '' : '').trim().toLowerCase();
    let type: TransactionType;
    if (rawType === 'income' || rawType === 'expense') {
      type = rawType;
    } else if (!rawType) {
      type = parsedAmount < 0 ? 'expense' : 'income';
    } else {
      errors.push(
        `Row ${lineNum}: invalid type "${rawType}" (expected "income" or "expense").`
      );
      continue;
    }

    const amount = Math.abs(parsedAmount);
    const category =
      (categoryIdx !== -1 ? r[categoryIdx]?.trim() : '') || 'Other';
    const description =
      (descIdx !== -1 ? r[descIdx]?.trim() : '') || category;
    const paymentMethod =
      (methodIdx !== -1 ? r[methodIdx]?.trim() : '') || 'Checking';
    const notes = notesIdx !== -1 ? r[notesIdx]?.trim() : '';
    const rawTags = tagsIdx !== -1 ? r[tagsIdx]?.trim() : '';
    const parsedTags = rawTags
      ? rawTags
          .split(/[;|]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    const txObj: NewTransactionInput = {
      date: rawDate,
      type,
      category,
      description,
      amount,
      paymentMethod,
      notes: notes || undefined,
    };

    if (parsedTags.length > 0) {
      txObj.tags = parsedTags;
    }

    transactions.push(txObj);
  }

  return { transactions, errors };
}

export function downloadCSV(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
