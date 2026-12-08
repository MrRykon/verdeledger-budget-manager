export type TransactionType = 'income' | 'expense';

export type DepositMethod =
  | 'direct_deposit'
  | 'paper_check'
  | 'mobile_check'
  | 'bank_transfer'
  | 'cash';

export type ExpenseCategory =
  | 'Housing'
  | 'Groceries'
  | 'Dining'
  | 'Utilities'
  | 'Transportation'
  | 'Healthcare'
  | 'Entertainment'
  | 'Shopping'
  | 'Travel'
  | 'Education'
  | 'Subscriptions'
  | 'Other';

export type IncomeCategory =
  | 'Salary'
  | 'Freelance'
  | 'Investments'
  | 'Bonus'
  | 'Gifts'
  | 'Refunds'
  | 'Other';

export type Category = ExpenseCategory | IncomeCategory;

export type PaymentMethod =
  | 'Checking'
  | 'Credit Card'
  | 'Debit Card'
  | 'Cash'
  | 'Bank Transfer'
  | 'Digital Wallet';

export type PayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';

export type FilingStatus =
  | 'single'
  | 'married_joint'
  | 'married_separate'
  | 'head_of_household';

export type RiskTolerance = 'conservative' | 'moderate' | 'aggressive';

export interface ProfileCustomField {
  id: string;
  label: string;
  value: string;
}

export interface UserProfile {
  username: string;
  displayName: string;
  email?: string;
  occupation?: string;
  monthlyIncomeTarget?: number;
  payFrequency?: PayFrequency;
  targetSavingsRate?: number;
  emergencyFundMonths?: number;
  householdSize?: number;
  location?: string;
  filingStatus?: FilingStatus;
  riskTolerance?: RiskTolerance;
  customFields?: ProfileCustomField[];
  bio?: string;
  notes?: string;
  currency: string;
  avatarColor?: string;
  pinHash?: string;
  createdAt: string;
  updatedAt: string;
}

export type AccountType =
  | 'checking'
  | 'savings'
  | 'credit'
  | 'investment'
  | 'loan'
  | 'cash';

export interface FinancialAccount {
  id: string;
  name: string;
  officialName?: string;
  institutionName?: string;
  mask?: string;
  type: AccountType;
  subtype?: string;
  balance: number;
  availableBalance?: number;
  creditLimit?: number;
  currency: string;
  source: 'manual' | 'plaid';
  plaidAccountId?: string;
  plaidItemId?: string;
  lastSyncedAt?: string;
  createdAt: string;
}

export type NewAccountInput = Omit<FinancialAccount, 'id' | 'createdAt'>;

export interface DebtItem {
  id: string;
  name: string;
  lender?: string;
  balance: number;
  apr: number;
  minimumPayment: number;
  dueDay?: number;
  linkedAccountId?: string;
  sheetItemId?: string;
  createdAt: string;
}

export type NewDebtInput = Omit<DebtItem, 'id' | 'createdAt'>;

export type DebtPayoffStrategy = 'avalanche' | 'snowball';

export interface DebtPayoffItemSummary {
  debtId: string;
  name: string;
  startingBalance: number;
  apr: number;
  monthsToPayoff: number;
  totalInterestPaid: number;
  totalPaid: number;
}

export interface DebtPayoffPlan {
  strategy: DebtPayoffStrategy;
  extraMonthlyPayment: number;
  totalMonths: number;
  totalInterestPaid: number;
  totalPaid: number;
  payoffOrder: DebtPayoffItemSummary[];
  canPayOff: boolean;
}

export interface NetWorthSummary {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  totalCreditBalance: number;
  totalCreditLimit: number;
  creditUtilization: number;
}

export interface TransactionSplit {
  id: string;
  category: string;
  amount: number;
  notes?: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  date: string; // YYYY-MM-DD
  paymentMethod: string;
  notes?: string;
  tags?: string[];
  splits?: TransactionSplit[];
  recurringId?: string;
  accountId?: string;
  merchantName?: string;
  pending?: boolean;
  paymentChannel?: string;
  location?: string;
  plaidTransactionId?: string;
  sheetItemId?: string;
  source?: 'manual' | 'csv' | 'plaid' | 'sheet';
  depositMethod?: DepositMethod;
  receivedDate?: string; // YYYY-MM-DD
  clearingDays?: number;
  availableDate?: string; // YYYY-MM-DD
  createdAt: string;
}

export type NewTransactionInput = Omit<Transaction, 'id' | 'createdAt'>;

export type RuleMatchField = 'description' | 'merchant' | 'any';

export interface CategoryRule {
  id: string;
  matchText: string;
  matchField: RuleMatchField;
  category: string;
  type?: TransactionType;
  tags?: string[];
  enabled: boolean;
  createdAt: string;
}

export type NewCategoryRuleInput = Omit<CategoryRule, 'id' | 'createdAt'>;

export interface Budget {
  id: string;
  category: string;
  limit: number;
  sheetItemId?: string;
}

export type NewBudgetInput = Omit<Budget, 'id'>;

export type BudgetStatus = 'ok' | 'warning' | 'exceeded';

export interface BudgetProgress {
  budget: Budget;
  spent: number;
  remaining: number;
  percentage: number;
  status: BudgetStatus;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string; // YYYY-MM-DD
  category?: string;
  color?: string;
  createdAt: string;
}

export type NewGoalInput = Omit<SavingsGoal, 'id' | 'createdAt'>;

export type RecurringFrequency =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly';

export type SheetPeriodOption =
  | 'full'
  | 'period1'
  | 'period2'
  | 'week1'
  | 'week2'
  | 'week3'
  | 'week4'
  | 'half'
  | 'quarter';

export interface RecurringItem {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  category: string;
  frequency: RecurringFrequency;
  nextDueDate: string; // YYYY-MM-DD
  paymentMethod: string;
  isActive: boolean;
  notes?: string;
  lastLoggedDate?: string;
  sheetItemId?: string;
  sheetPeriod?: SheetPeriodOption;
  depositMethod?: DepositMethod;
  receivedDate?: string;
  clearingDays?: number;
  availableDate?: string;
}

export type NewRecurringInput = Omit<RecurringItem, 'id'>;

export interface SheetLineItem {
  id: string;
  name: string;
  current: number;
  future: number;
  children?: SheetLineItem[];
}

export interface SheetIncomeSource {
  id: string;
  name: string;
  amount: number;
  linkedGridId?: string;
  depositMethod?: DepositMethod;
  receivedDate?: string; // YYYY-MM-DD
  clearingDays?: number;
  availableDate?: string; // YYYY-MM-DD
}

export interface DailyEarningsGrid {
  id: string;
  name: string;
  days: {
    mon: number[];
    tue: number[];
    wed: number[];
    thu: number[];
    fri: number[];
    sat: number[];
    sun: number[];
  };
  adjustment: number[];
}

export interface MonthlyWorksheet {
  monthKey: string;
  incomeSources: SheetIncomeSource[];
  taxesCurrent: number;
  taxesFuture: number;
  expenses: SheetLineItem[];
  debts: SheetLineItem[];
  earningsGrids: DailyEarningsGrid[];
  updatedAt: string;
}

export interface EarningsGridTotals {
  weekTotals: [number, number, number, number];
  period1Total: number;
  period2Total: number;
  adjustmentTotal: number;
  grandTotal: number;
}

export interface WorksheetSummary {
  monthKey: string;
  totalIncome: number;
  totalDebtsCurrent: number;
  totalDebtsFuture: number;
  taxesCurrent: number;
  taxesFuture: number;
  totalExpensesCurrent: number;
  totalExpensesFuture: number;
  totalOutflowCurrent: number;
  totalOutflowFuture: number;
  differenceCurrent: number;
  differenceFuture: number;
}

export interface FinanceState {
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  recurring: RecurringItem[];
  accounts: FinancialAccount[];
  debts: DebtItem[];
  rules: CategoryRule[];
  customExpenseCategories: string[];
  customIncomeCategories: string[];
  worksheets?: Record<string, MonthlyWorksheet>;
  lastPlaidSyncAt?: string;
  currency: string;
}

export interface MonthlySummary {
  monthKey: string;
  income: number;
  expenses: number;
  netCashFlow: number;
  savingsRate: number;
  transactionCount: number;
}

export interface UnifiedEntry {
  id: string;
  source: 'ledger' | 'sheet';
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  date: string;
  sheetItemId?: string;
  transaction?: Transaction;
}

export interface UnifiedMonthSummary {
  monthKey: string;
  income: number;
  expenses: number;
  netCashFlow: number;
  savingsRate: number;
  transactionCount: number;
  fromSheetIncome: number;
  fromSheetExpenses: number;
  fromLedgerIncome: number;
  fromLedgerExpenses: number;
  hasSheetData: boolean;
}

export interface PendingCheckItem {
  id: string;
  source: 'ledger' | 'sheet';
  name: string;
  amount: number;
  depositMethod: DepositMethod;
  receivedDate: string;
  availableDate: string;
  daysUntilAvailable: number;
}

export interface CashAvailabilitySummary {
  availableIncome: number;
  pendingIncome: number;
  availableLeftOver: number;
  pendingChecks: PendingCheckItem[];
}

export interface CategoryBreakdownItem {
  category: string;
  amount: number;
  percentage: number;
  count: number;
  color: string;
}

export interface FinancialInsight {
  id: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  description: string;
}

export interface Rule503020Bucket {
  amount: number;
  percentageOfIncome: number;
  targetPercentage: number;
  status: 'on-track' | 'over' | 'under';
}

export interface Breakdown503020 {
  monthKey: string;
  income: number;
  needs: Rule503020Bucket;
  wants: Rule503020Bucket;
  savings: Rule503020Bucket;
}

export interface HealthScoreFactor {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  detail: string;
}

export interface FinancialHealthScore {
  score: number;
  grade: 'Excellent' | 'Good' | 'Fair' | 'Needs Attention';
  factors: HealthScoreFactor[];
}

export interface CashFlowEvent {
  date: string;
  recurringId: string;
  name: string;
  type: TransactionType;
  amount: number;
  category: string;
  projectedBalance: number;
}

export interface CashFlowForecast {
  days: number;
  startingLiquidBalance: number;
  projectedInflows: number;
  projectedOutflows: number;
  projectedEndingBalance: number;
  lowestProjectedBalance: number;
  events: CashFlowEvent[];
}

export type TransactionSortOption =
  | 'date-desc'
  | 'date-asc'
  | 'amount-desc'
  | 'amount-asc';

export interface TransactionFilterOptions {
  search?: string;
  type?: 'all' | TransactionType;
  category?: string;
  tag?: string;
  monthKey?: string;
  sortBy?: TransactionSortOption;
}

export type ActiveTab =
  | 'dashboard'
  | 'sheet'
  | 'transactions'
  | 'goals'
  | 'analytics'
  | 'account';

export interface BudgetSheetEntryOption {
  sheetItemId: string;
  type: TransactionType;
  name: string;
  label: string;
  category: string;
  amount: number;
  plannedAmount?: number;
  linkedGridId?: string;
  depositMethod?: DepositMethod;
  receivedDate?: string;
  clearingDays?: number;
  availableDate?: string;
}
