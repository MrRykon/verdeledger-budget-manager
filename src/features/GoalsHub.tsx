import React, { useEffect, useState } from 'react';
import { CreditCard, Landmark, Target } from 'lucide-react';
import { AccountsView } from './AccountsView';
import { DebtView } from './DebtView';
import { GoalsView } from './GoalsView';

export type GoalsHubSubTab = 'goals' | 'debts' | 'balances';

export interface GoalsHubProps {
  initialSubTab?: GoalsHubSubTab;
}

export const GoalsHub: React.FC<GoalsHubProps> = ({
  initialSubTab = 'goals',
}) => {
  const [subTab, setSubTab] = useState<GoalsHubSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  return (
    <div className="hub-page">
      <div
        className="hub-tabs-bar"
        role="tablist"
        aria-label="Goals and Debts sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'goals'}
          className={`hub-tab-btn ${subTab === 'goals' ? 'is-active' : ''}`}
          onClick={() => setSubTab('goals')}
        >
          <Target size={16} />
          Savings Goals
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'debts'}
          className={`hub-tab-btn ${subTab === 'debts' ? 'is-active' : ''}`}
          onClick={() => setSubTab('debts')}
        >
          <CreditCard size={16} />
          Debts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'balances'}
          className={`hub-tab-btn ${subTab === 'balances' ? 'is-active' : ''}`}
          onClick={() => setSubTab('balances')}
        >
          <Landmark size={16} />
          My Balances
        </button>
      </div>

      {subTab === 'goals' && <GoalsView />}
      {subTab === 'debts' && <DebtView />}
      {subTab === 'balances' && <AccountsView />}
    </div>
  );
};
