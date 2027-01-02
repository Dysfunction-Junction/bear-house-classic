import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CalmReplyChecker } from './CalmReplyChecker';
import type { CalmReplyRecipient } from '@/lib/hermesNeutral';

export interface CalmReplyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialText?: string;
  initialRecipient?: CalmReplyRecipient;
  variant?: 'general' | 'coparent';
  onApplyText?: (text: string) => void;
}

export const CalmReplyModal: React.FC<CalmReplyModalProps> = ({
  open,
  onOpenChange,
  initialText = '',
  initialRecipient,
  variant = 'general',
  onApplyText,
}) => {
  const handleApply = onApplyText
    ? (text: string) => {
        onApplyText(text);
        onOpenChange(false);
      }
    : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-surface-card border-line-strong text-ink-primary max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl sm:rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-black font-display text-ink-primary">
            {variant === 'coparent' ? 'BIFF Co-Parent Tone Assistant' : 'Calm Reply'}
          </DialogTitle>
          <DialogDescription className="text-xs text-ink-muted">
            {variant === 'coparent'
              ? 'Check your co-parent message draft against BIFF standards (Brief, Informative, Friendly, Firm) to eliminate conflict and keep the focus on the kids.'
              : 'Turn a heated or tricky draft into a calm, clear message you can copy and send.'}
          </DialogDescription>
        </DialogHeader>

        <CalmReplyChecker
          surface="app"
          variant={variant}
          initialText={initialText}
          initialRecipient={initialRecipient}
          onApplyText={handleApply}
        />

        <DialogFooter className="border-t border-line-subtle pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="min-h-11 text-xs border-line-strong bg-surface-subtle/60 text-ink-primary hover:bg-surface-subtle"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CalmReplyModal;
