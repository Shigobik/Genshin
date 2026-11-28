import type { ReactNode } from 'react';

export type SplitButtonTone = 'emerald' | 'rose';

interface SplitButtonSide {
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title: string;
  ariaLabel?: string;
  tone: SplitButtonTone;
}

interface SplitActionButtonProps {
  left: SplitButtonSide;
  right: SplitButtonSide;
}

const TONE_CLASSES: Record<SplitButtonTone, string> = {
  emerald: 'text-emerald-300 hover:bg-[#1E293B]',
  rose: 'text-rose-300 hover:bg-[#1E293B]',
};

export function SplitActionButton({ left, right }: SplitActionButtonProps) {
  return (
    <div className="h-11 inline-flex items-center rounded-lg border border-[#1E293B] bg-[#0B101B] overflow-hidden shrink-0">
      <button
        type="button"
        onClick={left.onClick}
        disabled={left.disabled}
        title={left.title}
        aria-label={left.ariaLabel ?? left.title}
        className={`h-full px-3.5 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors ${TONE_CLASSES[left.tone]}`}
      >
        {left.icon}
      </button>
      <span className="w-px h-5 bg-[#1E293B]" aria-hidden="true" />
      <button
        type="button"
        onClick={right.onClick}
        disabled={right.disabled}
        title={right.title}
        aria-label={right.ariaLabel ?? right.title}
        className={`h-full px-3.5 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors ${TONE_CLASSES[right.tone]}`}
      >
        {right.icon}
      </button>
    </div>
  );
}
