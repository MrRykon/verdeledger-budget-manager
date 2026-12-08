import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit2,
  Minus,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import type { NewGoalInput, SavingsGoal } from '../types/finance';
import { calculateGoalProgress } from '../utils/finance';
import { formatCurrency, formatDate, getTodayISO } from '../utils/format';

const GOAL_COLORS = [
  '#059669',
  '#0284c7',
  '#8b5cf6',
  '#d97706',
  '#ec4899',
  '#0f766e',
];

interface GoalFormState {
  name: string;
  targetAmount: string;
  currentAmount: string;
  deadline: string;
  category: string;
  color: string;
}

function makeGoalForm(goal?: SavingsGoal | null): GoalFormState {
  if (goal) {
    return {
      name: goal.name,
      targetAmount: String(goal.targetAmount),
      currentAmount: String(goal.currentAmount),
      deadline: goal.deadline,
      category: goal.category ?? 'Savings',
      color: goal.color ?? GOAL_COLORS[0],
    };
  }
  const nextYear = new Date();
  nextYear.setMonth(nextYear.getMonth() + 6);
  return {
    name: '',
    targetAmount: '',
    currentAmount: '0',
    deadline: getTodayISO(nextYear),
    category: 'Savings',
    color: GOAL_COLORS[0],
  };
}

export const GoalsView: React.FC = () => {
  const {
    goals,
    currency,
    addGoal,
    updateGoal,
    deleteGoal,
    contributeToGoal,
    withdrawFromGoal,
  } = useFinance();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [form, setForm] = useState<GoalFormState>(() => makeGoalForm());
  const [formError, setFormError] = useState('');
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});

  const summary = useMemo(() => {
    const totalSaved = goals.reduce((s, g) => s + g.currentAmount, 0);
    const totalTarget = goals.reduce((s, g) => s + g.targetAmount, 0);
    const completedCount = goals.filter(
      (g) => g.targetAmount > 0 && g.currentAmount >= g.targetAmount
    ).length;
    const overallPct = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;
    return {
      totalSaved,
      totalTarget,
      completedCount,
      overallPct,
    };
  }, [goals]);

  const openNewGoal = () => {
    setEditingGoal(null);
    setForm(makeGoalForm(null));
    setFormError('');
    setModalOpen(true);
  };

  const openEditGoal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setForm(makeGoalForm(goal));
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(form.targetAmount);
    const current = Number(form.currentAmount || 0);

    if (!form.name.trim()) {
      setFormError('Please enter a name for your goal.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setFormError('Please enter a goal amount greater than 0.');
      return;
    }
    if (!Number.isFinite(current) || current < 0) {
      setFormError('Saved amount cannot be less than 0.');
      return;
    }

    const payload: NewGoalInput = {
      name: form.name.trim(),
      targetAmount: target,
      currentAmount: current,
      deadline: form.deadline || getTodayISO(),
      category: form.category.trim() || 'Savings',
      color: form.color,
    };

    if (editingGoal) {
      updateGoal(editingGoal.id, payload);
    } else {
      addGoal(payload);
    }
    setModalOpen(false);
    setEditingGoal(null);
  };

  const handleCustomAdjust = (goalId: string, direction: 1 | -1) => {
    const raw = customAmounts[goalId] ?? '';
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) return;

    if (direction === 1) {
      contributeToGoal(goalId, amount);
    } else {
      withdrawFromGoal(goalId, amount);
    }
    setCustomAmounts((prev) => ({ ...prev, [goalId]: '' }));
  };

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <h2 className="feature-title">Savings Goals</h2>
          <p className="feature-subtitle">
            Save toward big goals like an emergency fund, trip, or car at your
            own pace.
          </p>
        </div>

        <div className="feature-actions">
          <button type="button" className="btn btn-primary" onClick={openNewGoal}>
            <Plus size={16} />
            New Goal
          </button>
        </div>
      </div>

      <div className="feature-kpi-grid">
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Saved So Far</span>
          <span className="feature-kpi-value is-positive">
            {formatCurrency(summary.totalSaved, currency)}
          </span>
          <span className="feature-kpi-meta">
            Across {goals.length} goal(s)
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Total Goal Amount</span>
          <span className="feature-kpi-value">
            {formatCurrency(summary.totalTarget, currency)}
          </span>
          <span className="feature-kpi-meta">
            {summary.overallPct.toFixed(0)}% of the way there
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Goals Reached</span>
          <span className="feature-kpi-value">{summary.completedCount}</span>
          <span className="feature-kpi-meta">
            {goals.length - summary.completedCount} still in progress
          </span>
        </div>
      </div>

      {goals.length === 0 ? (
        <div className="card empty-state">
          <Target size={28} />
          <h3>No savings goals yet</h3>
          <p>
            Create a goal for a rainy-day fund, vacation, or anything you are
            saving up for.
          </p>
          <button type="button" className="btn btn-primary" onClick={openNewGoal}>
            <Plus size={16} />
            Create Your First Goal
          </button>
        </div>
      ) : (
        <div className="feature-cards-grid">
          {goals.map((goal) => {
            const { percentage, remaining, isCompleted, daysRemaining } =
              calculateGoalProgress(goal);
            const accent = goal.color || '#059669';

            return (
              <div key={goal.id} className="card goal-card">
                <div className="card-top-row">
                  <div>
                    <h3 style={{ fontSize: 17, fontWeight: 700 }}>{goal.name}</h3>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        marginTop: 4,
                        fontSize: 12,
                        color: 'var(--text-muted)',
                      }}
                    >
                      {goal.category && (
                        <span className="badge badge-neutral">{goal.category}</span>
                      )}
                      <span>Target date: {formatDate(goal.deadline)}</span>
                    </div>
                  </div>
                  <div className="row-actions">
                    {isCompleted && (
                      <span className="badge badge-success">
                        <CheckCircle2 size={12} />
                        Reached!
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Edit ${goal.name}`}
                      onClick={() => openEditGoal(goal)}
                    >
                      <Edit2 size={14} />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Delete ${goal.name}`}
                      onClick={() => deleteGoal(goal.id)}
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  </div>
                </div>

                <div className="budget-numbers">
                  <span>
                    <strong>{formatCurrency(goal.currentAmount, currency)}</strong>{' '}
                    saved of {formatCurrency(goal.targetAmount, currency)}
                  </span>
                  <span className="tabular-nums" style={{ fontWeight: 700 }}>
                    {percentage.toFixed(0)}%
                  </span>
                </div>

                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuenow={Math.round(percentage)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${goal.name} progress`}
                >
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, percentage)}%`,
                      backgroundColor: isCompleted ? 'var(--success)' : accent,
                    }}
                  />
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 13,
                    color: 'var(--text-muted)',
                  }}
                >
                  <span>
                    {isCompleted
                      ? 'Goal reached!'
                      : `${formatCurrency(remaining, currency)} left to save`}
                  </span>
                  {daysRemaining !== null && !isCompleted && (
                    <span>
                      {daysRemaining >= 0
                        ? `${daysRemaining} day(s) left`
                        : `${Math.abs(daysRemaining)} day(s) past date`}
                    </span>
                  )}
                </div>

                <div className="goal-quick-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => contributeToGoal(goal.id, 50)}
                  >
                    +$50
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => contributeToGoal(goal.id, 100)}
                  >
                    +$100
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => contributeToGoal(goal.id, 250)}
                  >
                    +$250
                  </button>
                </div>

                <div className="goal-quick-row">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    className="input goal-custom-input"
                    aria-label={`Custom amount for ${goal.name}`}
                    placeholder="Amount"
                    value={customAmounts[goal.id] ?? ''}
                    onChange={(e) =>
                      setCustomAmounts((prev) => ({
                        ...prev,
                        [goal.id]: e.target.value,
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleCustomAdjust(goal.id, 1)}
                  >
                    <Plus size={14} />
                    Add
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={goal.currentAmount <= 0}
                    onClick={() => handleCustomAdjust(goal.id, -1)}
                  >
                    <Minus size={14} />
                    Take Out
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="feature-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="goal-modal-title"
        >
          <form className="feature-modal" onSubmit={handleSaveGoal}>
            <div className="feature-modal-header">
              <h3 id="goal-modal-title" className="feature-modal-title">
                {editingGoal ? 'Edit Savings Goal' : 'New Savings Goal'}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            {formError && <div className="form-error">{formError}</div>}

            <div className="feature-form-grid">
              <div className="form-field form-field-full">
                <label className="form-label" htmlFor="goal-name">
                  What are you saving for?
                </label>
                <input
                  id="goal-name"
                  type="text"
                  required
                  className="input"
                  placeholder="e.g., Rainy Day Fund, Family Trip"
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="goal-target">
                  Goal Amount
                </label>
                <input
                  id="goal-target"
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  className="input"
                  value={form.targetAmount}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, targetAmount: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="goal-current">
                  Saved Already
                </label>
                <input
                  id="goal-current"
                  type="number"
                  min="0"
                  step="0.01"
                  className="input"
                  value={form.currentAmount}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, currentAmount: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="goal-deadline">
                  Target Date
                </label>
                <input
                  id="goal-deadline"
                  type="date"
                  required
                  className="input"
                  value={form.deadline}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, deadline: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="goal-category">
                  Label (optional)
                </label>
                <input
                  id="goal-category"
                  type="text"
                  className="input"
                  placeholder="e.g., Travel, Home"
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, category: e.target.value }))
                  }
                />
              </div>

              <div className="form-field form-field-full">
                <span className="form-label">Color</span>
                <div style={{ display: 'flex', gap: 10 }}>
                  {GOAL_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Select color ${c}`}
                      onClick={() => setForm((prev) => ({ ...prev, color: c }))}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        backgroundColor: c,
                        border:
                          form.color === c
                            ? '3px solid var(--text)'
                            : '2px solid transparent',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {editingGoal ? 'Save Changes' : 'Save Goal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
