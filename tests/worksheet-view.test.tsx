import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorksheetView } from '../src/features/WorksheetView';
import { readSavedState, renderWithProviders } from './helpers';

describe('WorksheetView (Budget Sheet — v5)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('starts empty ($0) and loads starter $0 category structure on demand', async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorksheetView />);

    expect(screen.getByText(/budget sheet is empty \(\$0\)/i)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);

    expect(screen.getByRole('status')).toHaveTextContent(/loaded starter categories \(\$0\)/i);
    expect(screen.getByLabelText('Expense name Housing')).toBeInTheDocument();
    expect(screen.getByLabelText('Expense name Transport')).toBeInTheDocument();
  });

  it('supports inline edits, nested Break Down sub-items with Auto-sum, and Daily Pay Tracker linked to Income', async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorksheetView />);

    // Add Income Row
    await user.click(screen.getAllByRole('button', { name: /add income row/i })[0]);
    const incAmt = screen.getByLabelText('Income 1 amount');
    fireEvent.focus(incAmt);
    fireEvent.change(incAmt, { target: { value: '4000' } });
    fireEvent.blur(incAmt);
    expect(screen.getAllByText('$4,000.00').length).toBeGreaterThan(0);

    // Add Expense Row + nested sub-item (+ Break Down)
    await user.click(screen.getByRole('button', { name: /add expense row/i }));
    await user.click(screen.getByRole('button', { name: 'Break down Expense 1' }));
    const subAmt = screen.getByLabelText('Item 1 Today');
    fireEvent.focus(subAmt);
    fireEvent.change(subAmt, { target: { value: '1250' } });
    fireEvent.blur(subAmt);
    expect(screen.getByText('Auto-sum')).toBeInTheDocument();
    expect(screen.getAllByText('$1,250.00').length).toBeGreaterThan(0);

    // Show Planned to inspect nested Planned inputs, then add sub-sub-item inside Item 1
    await user.click(screen.getByRole('button', { name: /show planned/i }));
    await user.click(screen.getByRole('button', { name: 'Break down Item 1' }));
    expect(screen.getByLabelText('Item 1 Planned')).toBeInTheDocument();
    expect(screen.queryByLabelText('Taxes Today')).not.toBeInTheDocument();

    // Add Daily Pay Tracker and link to Income 1
    await user.click(screen.getByRole('button', { name: /add daily pay tracker/i }));
    const monW1 = screen.getByLabelText('Daily Pay Tracker 1 Mon Week 1');
    fireEvent.focus(monW1);
    fireEvent.change(monW1, { target: { value: '800' } });
    fireEvent.blur(monW1);

    const adjW3 = screen.getByLabelText('Daily Pay Tracker 1 Adjustments Week 3');
    fireEvent.focus(adjW3);
    fireEvent.change(adjW3, { target: { value: '200' } });
    fireEvent.blur(adjW3);

    await user.selectOptions(
      screen.getByLabelText('Link Daily Pay Tracker 1 to income row'),
      screen.getAllByRole('option', { name: /Link → Income 1/i })[0].getAttribute('value')!
    );

    expect(screen.getAllByText('$1,000.00').length).toBeGreaterThan(0);

    const saved = readSavedState();
    const sheetKeys = Object.keys(saved?.worksheets ?? {});
    expect(sheetKeys).toHaveLength(1);
    expect(saved?.worksheets?.[sheetKeys[0]].earningsGrids).toHaveLength(1);
    expect(saved?.worksheets?.[sheetKeys[0]].taxesCurrent).toBe(0);
  });

  it('supports Show Planned, Use Planned as Today and Clear Sheet', async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorksheetView />);

    await user.click(screen.getAllByRole('button', { name: /add expense row/i })[0]);
    expect(screen.queryByLabelText('Expense 1 Planned')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /show planned/i }));
    const expPlanned = screen.getByLabelText('Expense 1 Planned');
    fireEvent.focus(expPlanned);
    fireEvent.change(expPlanned, { target: { value: '777' } });
    fireEvent.blur(expPlanned);

    await user.click(screen.getByRole('button', { name: /use planned as today/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/copied all planned numbers into today/i);
    expect((screen.getByLabelText('Expense 1 Today') as HTMLInputElement).value).toBe('777');

    await user.click(screen.getByRole('button', { name: /clear sheet/i }));
    expect(screen.getByText(/budget sheet is empty \(\$0\)/i)).toBeInTheDocument();
  });
});
