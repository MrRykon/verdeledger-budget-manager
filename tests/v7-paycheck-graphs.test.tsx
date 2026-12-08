import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { CashFlowChart } from '../src/components/CashFlowChart';
import { CategoryDonutChart } from '../src/components/CategoryDonutChart';
import { TrendAreaChart } from '../src/components/TrendAreaChart';
import { AnalyticsView } from '../src/features/AnalyticsView';
import { RecurringView } from '../src/features/RecurringView';
import { TransactionsView } from '../src/features/TransactionsView';
import { WorksheetView } from '../src/features/WorksheetView';
import { getMonthKey, getTodayISO } from '../src/utils/format';
import { readSavedState, renderWithProviders, seedStorage, thisMonthDate } from './helpers';

describe('v7 Paycheck Clearing UI & Interactive Graphs', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('Quick Add Money In sets Deposit Type / Bank Hold Days / Available Date and updates Home Checks Clearing Soon card', async () => {
    const user = userEvent.setup();
    seedStorage({
      profile: { username: 'checkuser', displayName: 'Check User' },
      state: {
        transactions: [
          {
            id: 'e1',
            type: 'expense',
            amount: 300,
            category: 'Groceries',
            description: 'Supermarket',
            date: thisMonthDate(1),
            paymentMethod: 'Checking',
            createdAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
    });
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Add Entry' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /money in \(income\)/i }));
    await user.type(within(dialog).getByLabelText(/amount/i), '1250');
    await user.type(within(dialog).getByLabelText(/description/i), 'Freelance Paper Check');
    await user.selectOptions(within(dialog).getByLabelText('Deposit Type'), 'paper_check');

    expect((within(dialog).getByLabelText('Bank Hold Days') as HTMLInputElement).value).toBe('2');
    expect(within(dialog).getByText(/Clears /i)).toBeInTheDocument();

    // Ensure explicit future available date so test is deterministic regardless of weekend
    const availInput = within(dialog).getByLabelText('Money Available Date');
    fireEvent.change(availInput, { target: { value: '2099-01-15' } });
    await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

    expect(await screen.findByText('Checks Clearing Soon')).toBeInTheDocument();
    expect(screen.getAllByText('Freelance Paper Check').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\+\$1,250\.00 clearing soon/i).length).toBeGreaterThan(0);

    // Home Monthly Visuals also render
    expect(screen.getByText('6-Month Income vs. Spending')).toBeInTheDocument();
    expect(screen.getAllByText('Where Your Money Went').length).toBeGreaterThan(0);

    expect(readSavedState('checkuser')?.transactions[0]).toMatchObject({
      description: 'Freelance Paper Check',
      depositMethod: 'paper_check',
      clearingDays: 2,
      availableDate: '2099-01-15',
    });
  });

  it('WorksheetView Income Source Timing toggle configures hold days and displays Available Now vs Clearing Soon bar', async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorksheetView />);

    await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);
    const incInput = screen.getByLabelText('Primary Income amount');
    fireEvent.focus(incInput);
    fireEvent.change(incInput, { target: { value: '2200' } });
    fireEvent.blur(incInput);

    await user.click(screen.getByRole('button', { name: 'Paycheck timing for Primary Income' }));
    await user.selectOptions(screen.getByLabelText('Deposit Type'), 'paper_check');
    fireEvent.change(screen.getByLabelText('Money Available Date'), {
      target: { value: '2099-02-01' },
    });

    expect(screen.getByText(/Available Now:/i)).toBeInTheDocument();
    expect(screen.getByText(/Clearing Soon:/i)).toBeInTheDocument();
    const month = getMonthKey();
    expect(readSavedState()?.worksheets?.[month].incomeSources[0]).toMatchObject({
      depositMethod: 'paper_check',
      availableDate: '2099-02-01',
    });
  });

  it('RecurringView Paycheck shows Check arrives & Money available and logs clearing check into Money Log', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RecurringView />);

    await user.click(screen.getAllByRole('button', { name: /add bill or paycheck/i })[0]);
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^name$/i), 'Client Retainer Check');
    await user.selectOptions(within(dialog).getByLabelText(/^type$/i), 'income');
    await user.type(within(dialog).getByLabelText(/amount/i), '900');
    await user.selectOptions(within(dialog).getByLabelText('Deposit Type'), 'paper_check');
    fireEvent.change(within(dialog).getByLabelText('Next Due Date'), {
      target: { value: '2099-03-03' },
    });
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }));

    expect(screen.getByText('Check arrives')).toBeInTheDocument();
    expect(screen.getByText('Money available')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /mark paid/i }));
    const savedTx = readSavedState()?.transactions[0];
    expect(savedTx).toMatchObject({
      description: 'Client Retainer Check',
      depositMethod: 'paper_check',
      clearingDays: 2,
    });
    expect(savedTx?.availableDate).toBeTruthy();
    expect(savedTx!.availableDate! > savedTx!.receivedDate!).toBe(true);

    cleanup();
    renderWithProviders(<TransactionsView />, {
      state: { transactions: savedTx ? [savedTx] : [] },
    });
    expect(screen.getByText(/Clears /i)).toBeInTheDocument();
  });

  it('renders interactive TrendAreaChart, CashFlowChart, CategoryDonutChart, and AnalyticsView Today vs. Planned graphs', async () => {
    const user = userEvent.setup();

    // Standalone empty & populated TrendAreaChart / CashFlowChart / CategoryDonutChart
    const { rerender } = render(<TrendAreaChart data={[]} />);
    expect(screen.getByText(/add monthly entries/i)).toBeInTheDocument();

    rerender(
      <TrendAreaChart
        data={[
          { monthKey: '2026-11', income: 3000, expenses: 2000, netCashFlow: 1000, savingsRate: 33.3, transactionCount: 4 },
          { monthKey: '2026-12', income: 3500, expenses: 2100, netCashFlow: 1400, savingsRate: 40, transactionCount: 5 },
        ]}
      />
    );
    expect(screen.getByRole('img', { name: /monthly net cash flow area trend chart/i })).toBeInTheDocument();

    rerender(
      <>
        <CashFlowChart
          data={[{ monthKey: '2026-12', income: 3500, expenses: 2100, netCashFlow: 1400, savingsRate: 40, transactionCount: 5 }]}
        />
        <CategoryDonutChart
          items={[
            { category: 'Housing', amount: 1500, percentage: 75, count: 1, color: '#0f766e' },
            { category: 'Dining', amount: 500, percentage: 25, count: 2, color: '#f59e0b' },
          ]}
        />
      </>
    );
    await user.click(screen.getByRole('button', { name: /Dining/i }));
    expect(screen.getAllByText('$500.00').length).toBeGreaterThan(0);

    cleanup();

    const month = getMonthKey();
    renderWithProviders(<AnalyticsView />, {
      state: {
        worksheets: {
          [month]: {
            monthKey: month,
            incomeSources: [{ id: 'i1', name: 'Job', amount: 4200, receivedDate: getTodayISO(), availableDate: getTodayISO() }],
            taxesCurrent: 0,
            taxesFuture: 0,
            expenses: [
              { id: 'e1', name: 'Housing', current: 1400, future: 1450 },
              { id: 'e2', name: 'Groceries', current: 350, future: 450 },
            ],
            debts: [],
            earningsGrids: [],
            updatedAt: '2026-12-07T00:00:00Z',
          },
        },
        goals: [
          { id: 'g1', name: 'Emergency Fund', targetAmount: 5000, currentAmount: 1500, deadline: '2030-01-01', createdAt: '2026-01-01T00:00:00Z' },
        ],
      },
    });

    expect(screen.getByText('6-Month Left Over (Net Flow) Trend')).toBeInTheDocument();
    expect(screen.getByText('Interactive Spending Breakdown')).toBeInTheDocument();
    expect(screen.getByText('Budget Sheet: Today vs. Planned')).toBeInTheDocument();
    expect(screen.getByText('Emergency Fund')).toBeInTheDocument();
  });
});
