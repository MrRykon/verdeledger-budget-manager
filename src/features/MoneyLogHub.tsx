import React, { useEffect, useState } from 'react';
import { CalendarClock, Gauge, Receipt } from 'lucide-react';
import { BudgetsView } from './BudgetsView';
import { RecurringView } from './RecurringView';
import { TransactionsView } from './TransactionsView';

export type MoneyLogSubTab = 'entries' | 'limits' | 'bills';

export interface MoneyLogHubProps {
  initialSubTab?: MoneyLogSubTab;
}

export const MoneyLogHub: React.FC<MoneyLogHubProps> = ({
  initialSubTab = 'entries',
}) => {
  const [subTab, setSubTab] = useState<MoneyLogSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  return (
    <div className="hub-page">
      <div className="hub-tabs-bar" role="tablist" aria-label="Money Log sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'entries'}
          className={`hub-tab-btn ${subTab === 'entries' ? 'is-active' : ''}`}
          onClick={() => setSubTab('entries')}
        >
          <Receipt size={16} />
          All Entries
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'limits'}
          className={`hub-tab-btn ${subTab === 'limits' ? 'is-active' : ''}`}
          onClick={() => setSubTab('limits')}
        >
          <Gauge size={16} />
          Monthly Limits
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'bills'}
          className={`hub-tab-btn ${subTab === 'bills' ? 'is-active' : ''}`}
          onClick={() => setSubTab('bills')}
        >
          <CalendarClock size={16} />
          Regular Bills
        </button>
      </div>

      {subTab === 'entries' && <TransactionsView />}
      {subTab === 'limits' && <BudgetsView />}
      {subTab === 'bills' && <RecurringView />}
    </div>
  );
};
