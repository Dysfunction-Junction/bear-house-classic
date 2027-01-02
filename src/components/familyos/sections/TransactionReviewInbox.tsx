import React, { useState } from 'react';
import {
  Check,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Landmark,
  Tag,
} from 'lucide-react';
import { CATEGORIES, normalizeMerchantName, ExpenseItem } from '@/lib/transactionReview';

interface Props {
  uncertainExpenses: ExpenseItem[];
  hasAnyExpenses?: boolean;
  onConfirm: (expense: ExpenseItem, category: string) => Promise<void> | void;
  onConfirmBatch?: (expenses: ExpenseItem[]) => Promise<void> | void;
}

const BATCH_SIZE = 5;

export const TransactionReviewInbox: React.FC<Props> = ({
  uncertainExpenses,
  hasAnyExpenses = true,
  onConfirm,
  onConfirmBatch,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  const totalCount = uncertainExpenses.length;
  const visibleBatch = uncertainExpenses.slice(0, BATCH_SIZE);

  // Filter items in the visible batch that already have a confident suggested category (not Other)
  const confirmableBatch = visibleBatch.filter(
    (e) => e.category && e.category.toLowerCase() !== 'other' && e.category.toLowerCase() !== 'uncategorized'
  );

  const isBusy = processingId !== null || bulkProcessing;

  const handleConfirmSingle = async (expense: ExpenseItem, categoryOverride?: string) => {
    const chosenCategory = categoryOverride || expense.category || 'Other';
    setProcessingId(expense.id);
    try {
      await onConfirm(expense, chosenCategory);
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmSuggested = async () => {
    if (!onConfirmBatch || confirmableBatch.length === 0) return;
    setBulkProcessing(true);
    try {
      await onConfirmBatch(confirmableBatch);
    } finally {
      setBulkProcessing(false);
    }
  };

  if (totalCount === 0) {
    if (!hasAnyExpenses) return null;
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center flex-shrink-0">
          <CheckCircle2 className="w-5 h-5 text-emerald-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-ink-primary text-sm font-semibold flex items-center gap-1.5">
            All Caught Up! 🎉
          </div>
          <p className="text-ink-muted text-xs">
            Every transaction is categorized and your merchant memory is compounding.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface-card border border-amber-500/30 rounded-2xl p-4 space-y-3 shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-ink-primary text-sm font-semibold">Review Queue</span>
              <span className="bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-semibold px-2 py-0.5 rounded-full">
                {totalCount} {totalCount === 1 ? 'item' : 'items'}
              </span>
            </div>
            <p className="text-ink-muted text-[11px]">
              1-tap confirm or fix. When you fix a merchant once, Bear House remembers it forever.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onConfirmBatch && confirmableBatch.length > 0 && (
            <button
              onClick={handleConfirmSuggested}
              disabled={isBusy}
              className="hidden sm:inline-flex items-center gap-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-50 focus-ring font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {bulkProcessing ? 'Confirming…' : `Confirm Suggested (${confirmableBatch.length})`}
            </button>
          )}
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-ink-muted hover:text-ink-primary p-1.5 rounded-lg hover:bg-surface-subtle transition-colors focus-ring"
            aria-label={expanded ? 'Collapse review queue' : 'Expand review queue'}
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-2.5 pt-1">
          {totalCount > BATCH_SIZE && (
            <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1 flex items-center justify-between gap-2">
              <span>Showing {BATCH_SIZE} of {totalCount} uncertain transactions</span>
              {onConfirmBatch && confirmableBatch.length > 0 && (
                <button
                  onClick={handleConfirmSuggested}
                  disabled={isBusy}
                  className="sm:hidden min-h-10 text-amber-300 font-medium underline shrink-0 focus-ring rounded px-1"
                >
                  Confirm Suggested ({confirmableBatch.length})
                </button>
              )}
            </div>
          )}

          {visibleBatch.map((expense) => {
            const normalized = normalizeMerchantName(expense.notes);
            const currentCat = expense.category || 'Other';
            const isOther = currentCat.toLowerCase() === 'other' || !currentCat;

            return (
              <div
                key={expense.id}
                className="bg-surface-subtle/60 border border-line-subtle rounded-xl p-3 space-y-2.5 transition-colors"
              >
                {/* Top Row: Merchant + Amount */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-ink-primary text-sm font-medium truncate">
                      {expense.notes || 'Unnamed Merchant'}
                    </div>
                    <div className="text-ink-muted text-xs flex items-center gap-2 mt-0.5 flex-wrap">
                      <span>{expense.date}</span>
                      {expense.paidBy && <span>· {expense.paidBy}</span>}
                      {expense.source === 'simplefin' && (
                        <span className="flex items-center gap-0.5 text-amber-300 text-[10px]">
                          <Landmark className="w-2.5 h-2.5" /> {expense.institutionName || 'Bank'}
                        </span>
                      )}
                      {normalized && normalized !== expense.notes && (
                        <span className="text-[10px] text-ink-muted hidden md:inline">
                          ({normalized})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="text-ink-primary font-bold text-sm">
                      ${expense.amount.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-amber-300 font-medium">
                      {isOther ? 'Needs Category' : 'Verify Category'}
                    </div>
                  </div>
                </div>

                {/* Quick Confirm & Category Choice */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-ink-muted gap-2 flex-wrap">
                    <span className="flex items-center gap-1">
                      <Tag className="w-3 h-3 text-amber-300" />
                      Current: <strong className="text-amber-300">{currentCat}</strong>
                    </span>
                    {!isOther && (
                      <button
                        onClick={() => handleConfirmSingle(expense, currentCat)}
                        disabled={isBusy}
                        className="min-h-10 flex items-center gap-1 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 focus-ring font-medium"
                      >
                        <Check className="w-3 h-3 text-emerald-300" />
                        Confirm {currentCat}
                      </button>
                    )}
                  </div>

                  {/* 1-Tap Category Pills */}
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {CATEGORIES.map((cat) => {
                      const isSelected = currentCat === cat;
                      return (
                        <button
                          key={cat}
                          onClick={() => handleConfirmSingle(expense, cat)}
                          disabled={isBusy}
                          className={`min-h-10 text-xs px-3 py-1.5 rounded-lg border transition-colors focus-ring ${
                            isSelected
                              ? 'bg-amber-500 border-amber-400 text-black font-semibold'
                              : 'bg-surface-card hover:bg-surface-elevated border-line-subtle text-ink-secondary hover:text-ink-primary'
                          } disabled:opacity-50`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TransactionReviewInbox;
