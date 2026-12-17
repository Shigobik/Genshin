import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type WheelEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, ChevronDown, Search, X } from 'lucide-react';
import type { BannerDropResult, CatalogItem } from '../types/wish';

export const IconRefreshContext = createContext<number>(0);

/* -------------------------------------------------------------------------- */
/* Modal body scroll lock (reference-counted)                                 */
/* -------------------------------------------------------------------------- */

let activeLockCount = 0;
let previousBodyOverflow = '';

export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;

    if (activeLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeLockCount += 1;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [locked]);
}

/* -------------------------------------------------------------------------- */
/* Universal Custom Tooltip                                                   */
/* -------------------------------------------------------------------------- */

interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  className?: string;
  placement?: 'top' | 'bottom';
  delayMs?: number;
}

export function Tooltip({
  content,
  children,
  className = 'inline-flex',
  placement = 'top',
  delayMs = 180,
}: TooltipProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    ready: boolean;
  }>({ left: 0, top: 0, ready: false });

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const hideTooltip = () => {
    clearTimer();
    setOpen(false);
    setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
  };

  const showWithDelay = () => {
    if (!content) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      setOpen(true);
    }, delayMs);
  };

  useEffect(() => {
    return () => clearTimer();
  }, []);

  useEffect(() => {
    if (!content) hideTooltip();
  }, [content]);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const tip = tooltipRef.current;
    if (!trigger || !tip) return;

    const updatePosition = () => {
      const tr = trigger.getBoundingClientRect();
      const tt = tip.getBoundingClientRect();
      const margin = 10;
      const gap = 8;

      let resolvedPlacement = placement;
      if (placement === 'top' && tr.top - tt.height - gap < margin) {
        resolvedPlacement = 'bottom';
      } else if (
        placement === 'bottom' &&
        tr.bottom + tt.height + gap > window.innerHeight - margin
      ) {
        resolvedPlacement = 'top';
      }

      const centerX = tr.left + tr.width / 2;
      const clampedLeft = Math.min(
        Math.max(margin, centerX - tt.width / 2),
        Math.max(margin, window.innerWidth - tt.width - margin)
      );

      const top =
        resolvedPlacement === 'top' ? tr.top - tt.height - gap : tr.bottom + gap;

      setCoords({
        left: Math.round(clampedLeft),
        top: Math.round(Math.max(margin, top)),
        ready: true,
      });
    };

    updatePosition();

    const handleScrollOrResize = () => hideTooltip();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, content, placement]);

  if (!content) {
    return <>{children}</>;
  }

  return (
    <>
      <span
        ref={triggerRef}
        className={className}
        onPointerEnter={(e) => {
          if (e.pointerType === 'touch') return;
          showWithDelay();
        }}
        onPointerLeave={hideTooltip}
        onPointerDown={hideTooltip}
        onFocus={() => showWithDelay()}
        onBlur={hideTooltip}
      >
        {children}
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{
              left: `${coords.left}px`,
              top: `${coords.top}px`,
            }}
            className={`fixed z-[120] max-w-[260px] px-2.5 py-1.5 rounded-lg bg-surface-active border border-line-strong text-xs font-medium leading-snug text-ink-soft text-center shadow-xl pointer-events-none transition-opacity duration-100 ${
              coords.ready ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {content}
          </div>,
          document.body
        )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Navigation tabs with sliding underline                                     */
/* -------------------------------------------------------------------------- */

export interface NavTabItem<T extends string> {
  key: T;
  label: string;
}

interface NavTabsProps<T extends string> {
  items: ReadonlyArray<NavTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: 'header' | 'modal';
  className?: string;
}

export function NavTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'header',
  className = '',
}: NavTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const btn = buttonRefs.current[value];
      if (!btn) return;
      setIndicator({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        ready: true,
      });
    };

    updateIndicator();

    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateIndicator);
    observer.observe(container);
    return () => observer.disconnect();
  }, [value, items]);

  const gapClass = size === 'header' ? 'gap-6 h-16' : 'gap-5 h-14';
  const textClass =
    size === 'header' ? 'text-sm font-medium' : 'text-xs sm:text-sm font-medium';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative flex items-center ${gapClass} ${className}`}
    >
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              buttonRefs.current[item.key] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer ${textClass} ${
              active ? 'text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        );
      })}

      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-[2px] rounded-full bg-accent shadow-[0_0_10px_rgba(251,191,36,0.65)] transition-[transform,width,opacity] duration-250 ease-out"
        style={{
          width: `${indicator.width}px`,
          transform: `translateX(${indicator.left}px)`,
          opacity: indicator.ready ? 1 : 0,
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Form inputs & switches                                                     */
/* -------------------------------------------------------------------------- */

interface NumberInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'
  > {
  value: string;
  onValueChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  mode?: 'number' | 'signed';
  widthClassName?: string;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  function NumberInput(
    {
      value,
      onValueChange,
      min,
      max,
      step = 1,
      mode = 'number',
      widthClassName = 'w-20',
      className = '',
      onWheel,
      ...rest
    },
    ref
  ) {
    const handleSignedWheel = (e: WheelEvent<HTMLInputElement>) => {
      onWheel?.(e);
      if (mode !== 'signed' || document.activeElement !== e.currentTarget) return;
      e.preventDefault();
      const parsed = Number(value.trim().replace(',', '.'));
      const current = Number.isFinite(parsed) ? Math.round(parsed) : 0;
      const delta = e.deltaY < 0 ? step : -step;
      let next = current + delta;
      if (typeof min === 'number') next = Math.max(min, next);
      if (typeof max === 'number') next = Math.min(max, next);
      onValueChange(String(next));
    };

    return (
      <input
        ref={ref}
        type={mode === 'number' ? 'number' : 'text'}
        inputMode="numeric"
        min={mode === 'number' ? min : undefined}
        max={mode === 'number' ? max : undefined}
        step={mode === 'number' ? step : undefined}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onWheel={mode === 'signed' ? handleSignedWheel : onWheel}
        className={`${widthClassName} h-11 px-2.5 rounded-lg bg-canvas border border-line text-sm font-mono-nums text-center text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent/70 transition-colors shrink-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${className}`}
        {...rest}
      />
    );
  }
);

interface SelectFieldProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  size?: 'md' | 'sm';
  wrapperClassName?: string;
  children: ReactNode;
}

export function SelectField({
  size = 'md',
  wrapperClassName = '',
  className = '',
  children,
  ...rest
}: SelectFieldProps) {
  const selectClasses =
    size === 'sm'
      ? 'h-8 pl-2.5 pr-7 rounded-md bg-surface border border-line text-[11px] text-ink-soft'
      : 'h-11 pl-3.5 pr-9 rounded-lg bg-canvas border border-line text-xs sm:text-sm text-ink';

  const iconClasses = size === 'sm' ? 'w-3.5 h-3.5 right-2' : 'w-4 h-4 right-3';

  return (
    <div className={`relative ${wrapperClassName}`}>
      <select
        className={`w-full appearance-none focus:outline-none focus:border-accent/70 hover:border-line-strong transition-colors cursor-pointer truncate ${selectClasses} ${className}`}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className={`text-ink-muted pointer-events-none absolute top-1/2 -translate-y-1/2 ${iconClasses}`}
      />
    </div>
  );
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
        checked
          ? 'bg-accent border-accent-hover/60'
          : 'bg-canvas border-line-strong'
      } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-6 bg-canvas' : 'translate-x-1 bg-ink-muted'
        }`}
      />
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Shared buttons                                                             */
/* -------------------------------------------------------------------------- */

interface ShowMoreButtonProps {
  remainingCount: number;
  onShowMore: () => void;
  variant?: 'table-footer' | 'standalone';
}

export function ShowMoreButton({
  remainingCount,
  onShowMore,
  variant = 'standalone',
}: ShowMoreButtonProps) {
  if (remainingCount <= 0) return null;

  const button = (
    <button
      type="button"
      onClick={onShowMore}
      className="px-4 py-2 rounded-lg bg-control text-xs font-medium text-ink-soft hover:bg-control-hover transition-colors cursor-pointer"
    >
      Показать ещё ({remainingCount} осталось)
    </button>
  );

  if (variant === 'table-footer') {
    return (
      <div className="p-3 border-t border-line bg-surface-sub text-center rounded-b-xl">
        {button}
      </div>
    );
  }

  return <div className="pt-1 text-center">{button}</div>;
}

interface ModalCloseButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  className?: string;
}

export function ModalCloseButton({
  onClick,
  ariaLabel = 'Закрыть',
  className = '',
}: ModalCloseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-control transition-colors cursor-pointer shrink-0 ${className}`}
    >
      <X className="w-4 h-4" />
    </button>
  );
}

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
  emerald: 'text-emerald-300 hover:bg-control',
  rose: 'text-rose-300 hover:bg-control',
};

export function SplitActionButton({ left, right }: SplitActionButtonProps) {
  return (
    <div className="h-11 inline-flex items-center rounded-lg border border-line bg-canvas overflow-hidden shrink-0">
      <Tooltip content={left.title} className="h-full inline-flex">
        <button
          type="button"
          onClick={left.onClick}
          disabled={left.disabled}
          aria-label={left.ariaLabel ?? left.title}
          className={`h-full px-3.5 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors ${TONE_CLASSES[left.tone]}`}
        >
          {left.icon}
        </button>
      </Tooltip>
      <span className="w-px h-5 bg-line" aria-hidden="true" />
      <Tooltip content={right.title} className="h-full inline-flex">
        <button
          type="button"
          onClick={right.onClick}
          disabled={right.disabled}
          aria-label={right.ariaLabel ?? right.title}
          className={`h-full px-3.5 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors ${TONE_CLASSES[right.tone]}`}
        >
          {right.icon}
        </button>
      </Tooltip>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Search & catalog filter toggles                                            */
/* -------------------------------------------------------------------------- */

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  className = 'w-full lg:w-64 shrink-0',
}: SearchInputProps) {
  return (
    <div className={`relative ${className}`}>
      <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full h-10 pl-10 pr-3 rounded-lg bg-surface border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent/70"
      />
    </div>
  );
}

export interface SegmentedToggleOption<T extends string | number> {
  key: T;
  label: ReactNode;
  activeClassName?: string;
}

interface SegmentedToggleProps<T extends string | number> {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedToggleOption<T>>;
  surface?: 'page' | 'modal';
  size?: 'md' | 'lg';
  fullWidth?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function SegmentedToggle<T extends string | number>({
  value,
  onChange,
  options,
  surface = 'page',
  size = 'md',
  fullWidth = false,
  disabled = false,
  ariaLabel,
  className = '',
}: SegmentedToggleProps<T>) {
  const bgClass = surface === 'modal' ? 'bg-canvas' : 'bg-surface';
  const heightClass = size === 'lg' ? 'h-11' : 'h-10';
  const padClass = size === 'lg' ? 'px-3.5' : 'px-3';
  const layoutClass = fullWidth ? 'flex w-full' : 'inline-flex shrink-0';

  return (
    <div
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
      className={`${layoutClass} items-center gap-1 p-1 ${heightClass} rounded-lg ${bgClass} border border-line ${className}`}
    >
      {options.map((opt) => {
        const isActive = value === opt.key;
        return (
          <button
            key={String(opt.key)}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt.key)}
            className={`h-full inline-flex items-center justify-center gap-1.5 ${
              fullWidth ? 'flex-1 min-w-0' : 'shrink-0'
            } ${padClass} rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isActive
                ? opt.activeClassName ?? 'bg-control text-ink'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const RANK_FILTER_OPTIONS = [
  { key: 'all', label: 'Все' },
  { key: 5, label: '5★' },
  { key: 4, label: '4★' },
] as const;

const KIND_FILTER_OPTIONS = [
  { key: 'all', label: 'Все' },
  { key: 'character', label: 'Персонаж' },
  { key: 'weapon', label: 'Оружие' },
] as const;

const STANDARD_FILTER_OPTIONS = [
  { key: 'all', label: 'Все' },
  { key: 'event', label: 'Ивентовые' },
  { key: 'standard', label: 'Стандартные' },
] as const;

export function RankFilterToggle({
  value,
  onChange,
  surface = 'page',
}: {
  value: 'all' | 5 | 4;
  onChange: (value: 'all' | 5 | 4) => void;
  surface?: 'page' | 'modal';
}) {
  return (
    <SegmentedToggle
      value={value}
      onChange={onChange}
      options={RANK_FILTER_OPTIONS}
      surface={surface}
    />
  );
}

export function KindFilterToggle({
  value,
  onChange,
  surface = 'page',
}: {
  value: 'all' | 'character' | 'weapon';
  onChange: (value: 'all' | 'character' | 'weapon') => void;
  surface?: 'page' | 'modal';
}) {
  return (
    <SegmentedToggle
      value={value}
      onChange={onChange}
      options={KIND_FILTER_OPTIONS}
      surface={surface}
    />
  );
}

export function StandardFilterToggle({
  value,
  onChange,
  surface = 'page',
}: {
  value: 'all' | 'event' | 'standard';
  onChange: (value: 'all' | 'event' | 'standard') => void;
  surface?: 'page' | 'modal';
}) {
  return (
    <SegmentedToggle
      value={value}
      onChange={onChange}
      options={STANDARD_FILTER_OPTIONS}
      surface={surface}
    />
  );
}

interface ItemMetaLineProps {
  item: Pick<CatalogItem, 'rank' | 'kind' | 'isStandard'>;
  size?: 'xs' | 'sm';
  extra?: ReactNode;
}

export function ItemMetaLine({
  item,
  size = 'sm',
  extra,
}: ItemMetaLineProps) {
  const sizeClass = size === 'xs' ? 'text-[11px]' : 'text-xs';
  return (
    <div className={`${sizeClass} text-ink-muted flex items-center gap-1.5 flex-wrap`}>
      <span className={item.rank === 5 ? 'text-accent-hover' : 'text-rarity-4'}>
        {item.rank}★
      </span>
      <span aria-hidden="true">·</span>
      <span>{item.kind === 'character' ? 'Персонаж' : 'Оружие'}</span>
      {item.rank === 5 && item.isStandard && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-ink-body">Стандарт</span>
        </>
      )}
      {extra}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Item icon with multi-source fallback                                       */
/* -------------------------------------------------------------------------- */

interface CatalogIconProps {
  item: Pick<CatalogItem, 'name' | 'rank' | 'icon' | 'customImage' | 'kind'>;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const ICON_SIZE_CLASSES: Record<NonNullable<CatalogIconProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-md text-[10px]',
  sm: 'w-9 h-9 rounded-lg text-xs',
  md: 'w-11 h-11 rounded-lg text-xs',
  lg: 'w-14 h-14 rounded-xl text-sm',
};

export function CatalogIcon({ item, size = 'sm' }: CatalogIconProps) {
  const [sourceStage, setSourceStage] = useState<number>(0);
  const refreshVersion = useContext(IconRefreshContext);

  useEffect(() => {
    setSourceStage(0);
  }, [item.icon, item.customImage, refreshVersion]);

  const qs = refreshVersion > 0 ? `?v=${refreshVersion}` : '';
  const iconFolder = item.kind === 'character' ? 'Character' : 'Weapons';
  const localSrc = item.icon ? `./data/icons/${iconFolder}/${item.icon}.png${qs}` : null;
  const githubSrc = item.icon
    ? `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/icons/${iconFolder}/${item.icon}.png${qs}`
    : null;

  const src = item.customImage
    ? item.customImage
    : sourceStage === 0
      ? localSrc
      : sourceStage === 1
        ? githubSrc
        : null;

  const failed = sourceStage >= 2 || !src;

  const frameClass =
    item.rank === 5
      ? 'bg-gradient-to-b from-amber-500/20 to-amber-900/25 border-accent/40'
      : 'bg-gradient-to-b from-purple-500/20 to-purple-900/25 border-purple-400/35';

  const initials = item.name.trim().slice(0, 2).toUpperCase() || '?';

  return (
    <div
      className={`relative shrink-0 border overflow-hidden flex items-center justify-center select-none ${ICON_SIZE_CLASSES[size]} ${frameClass}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={item.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setSourceStage((s) => s + 1)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span
          className={`font-semibold ${
            item.rank === 5 ? 'text-accent-text' : 'text-purple-200'
          }`}
        >
          {initials}
        </span>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Brand Star Icon (Wish / Primogem emblem)                                   */
/* -------------------------------------------------------------------------- */

export function BrandStarIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id="brand-top" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#818cf8" />
        </linearGradient>
        <linearGradient id="brand-bottom" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#c084fc" />
          <stop offset="100%" stopColor="#f43f5e" />
        </linearGradient>
        <linearGradient id="brand-left" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#ec4899" />
          <stop offset="100%" stopColor="#818cf8" />
        </linearGradient>
        <linearGradient id="brand-right" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
        <radialGradient id="brand-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="45%" stopColor="#fef08a" stopOpacity="0.9" />
          <stop offset="75%" stopColor="#fbbf24" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g>
        <polygon points="32,7 39,26 32,32 25,26" fill="url(#brand-top)" />
        <polygon points="32,57 39,38 32,32 25,38" fill="url(#brand-bottom)" />
        <polygon points="7,32 26,25 32,32 26,39" fill="url(#brand-left)" />
        <polygon points="57,32 38,25 32,32 38,39" fill="url(#brand-right)" />
        <polygon points="32,32 39,26 45,32 38,39" fill="#38bdf8" fillOpacity="0.6" />
        <polygon points="32,32 25,26 19,32 26,39" fill="#ec4899" fillOpacity="0.6" />
        <polygon points="32,32 26,25 32,19 39,26" fill="#67e8f9" fillOpacity="0.5" />
        <polygon points="32,32 26,39 32,45 38,39" fill="#e11d48" fillOpacity="0.5" />
        <circle cx="32" cy="32" r="14" fill="url(#brand-glow)" />
        <polygon points="32,20 34.5,29.5 44,32 34.5,34.5 32,44 29.5,34.5 20,32 29.5,29.5" fill="#ffffff" />
        <polygon points="32,23 33.5,30.5 41,32 33.5,33.5 32,41 30.5,33.5 23,32 30.5,30.5" fill="#fef08a" />
      </g>
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Undo Toast with circular countdown timer                                   */
/* -------------------------------------------------------------------------- */

export interface UndoToastProps {
  label: string;
  durationMs?: number;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  label,
  durationMs = 5000,
  onUndo,
  onDismiss,
}: UndoToastProps) {
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const startTimeRef = useRef(Date.now());
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    startTimeRef.current = Date.now();
    setRemainingMs(durationMs);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const left = Math.max(0, durationMs - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(interval);
        onDismissRef.current();
      }
    }, 50);

    return () => window.clearInterval(interval);
  }, [durationMs]);

  const progress = Math.max(0, Math.min(1, remainingMs / durationMs));
  const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));
  const radius = 11;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div
      role="status"
      className="rounded-xl bg-surface-active border border-line-strong px-4 py-2.5 shadow-2xl flex items-center gap-3.5 text-sm backdrop-blur-xs select-none"
    >
      <span className="text-ink-soft">{label}</span>
      <button
        type="button"
        onClick={onUndo}
        className="text-accent-hover hover:text-accent-text font-medium whitespace-nowrap cursor-pointer flex items-center gap-2 transition-colors"
      >
        <span>Отменить</span>
        <span className="relative w-7 h-7 inline-flex items-center justify-center shrink-0">
          <svg
            viewBox="0 0 28 28"
            className="w-7 h-7 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="14"
              cy="14"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-line-strong"
            />
            <circle
              cx="14"
              cy="14"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="text-accent transition-[stroke-dashoffset] duration-75 ease-linear"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[11px] font-mono-nums font-semibold text-ink-soft">
            {secondsLeft}
          </span>
        </span>
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Unified Outcome Badge (Победа / Проигрыш / Гарант)                         */
/* -------------------------------------------------------------------------- */

const OUTCOME_BADGE_META: Record<
  BannerDropResult,
  { label: string; className: string }
> = {
  win: {
    label: 'Победа',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  loss: {
    label: 'Проигрыш',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
  guaranteed: {
    label: 'Гарант',
    className: 'bg-amber-500/15 text-accent-hover border-accent/30',
  },
};

export function OutcomeBadge({
  result,
  tooltip,
  className = '',
}: {
  result: BannerDropResult;
  tooltip?: string;
  className?: string;
}) {
  const meta = OUTCOME_BADGE_META[result];
  const badge = (
    <span
      className={`font-sans inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border leading-none whitespace-nowrap ${meta.className} ${className}`}
    >
      {meta.label}
    </span>
  );

  return tooltip ? (
    <Tooltip content={tooltip} className="inline-flex shrink-0">
      {badge}
    </Tooltip>
  ) : (
    badge
  );
}

/* -------------------------------------------------------------------------- */
/* Game Currency & Wish Icons (Primogem / Intertwined Fate / Acquaint Fate)   */
/* -------------------------------------------------------------------------- */

export type GameCurrencyType = 'primogem' | 'intertwined' | 'acquaint';

const GAME_CURRENCY_META: Record<
  GameCurrencyType,
  { icon: string; label: string }
> = {
  primogem: { icon: 'UI_ItemIcon_201', label: 'Камень Истока' },
  intertwined: { icon: 'UI_ItemIcon_223', label: 'Переплетающиеся судьбы' },
  acquaint: { icon: 'UI_ItemIcon_224', label: 'Судьбоносные встречи' },
};

const CURRENCY_ICON_SIZES = {
  xs: 'w-4 h-4',
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
} as const;

export function GameCurrencyIcon({
  type,
  size = 'sm',
  className = '',
}: {
  type: GameCurrencyType;
  size?: keyof typeof CURRENCY_ICON_SIZES;
  className?: string;
}) {
  const [sourceStage, setSourceStage] = useState(0);
  const refreshVersion = useContext(IconRefreshContext);
  const meta = GAME_CURRENCY_META[type];

  useEffect(() => {
    setSourceStage(0);
  }, [meta.icon, refreshVersion]);

  const qs = refreshVersion > 0 ? `?v=${refreshVersion}` : '';
  const src =
    sourceStage === 0
      ? `./data/icons/Resources/${meta.icon}.png${qs}`
      : sourceStage === 1
        ? `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/icons/Resources/${meta.icon}.png${qs}`
        : null;

  if (!src || sourceStage >= 2) return null;

  return (
    <img
      src={src}
      alt={meta.label}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setSourceStage((s) => s + 1)}
      className={`shrink-0 object-contain select-none ${CURRENCY_ICON_SIZES[size]} ${className}`}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Unified Status / Error Floating Notice Banner                              */
/* -------------------------------------------------------------------------- */

export type NoticeBannerTone = 'success' | 'error' | 'warning';

export function NoticeBanner({
  tone,
  message,
  onClose,
  action,
  autoDismissMs,
  className = '',
}: {
  tone: NoticeBannerTone;
  message: ReactNode;
  onClose: () => void;
  action?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    icon?: ReactNode;
  };
  autoDismissMs?: number;
  className?: string;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!autoDismissMs || autoDismissMs <= 0) return;
    const timer = window.setTimeout(() => {
      onCloseRef.current();
    }, autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [autoDismissMs, tone, message]);

  const borderClass =
    tone === 'error'
      ? 'border-rose-500/40'
      : tone === 'warning'
        ? 'border-amber-500/35'
        : 'border-emerald-500/35';

  const bodyClass =
    tone === 'error'
      ? 'bg-rose-500/10 text-rose-200'
      : tone === 'warning'
        ? 'bg-amber-500/10 text-accent-text'
        : 'bg-emerald-500/10 text-emerald-200';

  return (
    <div
      role={tone === 'success' ? 'status' : 'alert'}
      className={`w-full rounded-xl bg-surface shadow-2xl overflow-hidden border ${borderClass} ${className}`}
    >
      <div className={`px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${bodyClass}`}>
        <div className="flex items-center gap-2 min-w-0">
          {tone === 'success' ? (
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle
              className={`w-4 h-4 shrink-0 ${
                tone === 'error' ? 'text-rose-400' : 'text-accent-hover'
              }`}
            />
          )}
          <span className="leading-snug">{message}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              disabled={action.disabled}
              className="inline-flex items-center gap-1 font-medium text-accent-hover hover:text-accent-text transition-colors cursor-pointer disabled:opacity-50"
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть уведомление"
            className="p-1 -mr-1 rounded-md text-ink-muted hover:text-ink hover:bg-control/60 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pentagon pointer badge for fixed 2-digit values next to bars / sliders     */
/* -------------------------------------------------------------------------- */

interface PointerValueBadgeProps {
  value: number | string;
  direction: 'left' | 'right';
  size?: 'sm' | 'md';
  className?: string;
}

const PENTAGON_BADGE_PATH =
  'M 2.37 9.79 L 6.73 2.79 Q 8 0.75 10.4 0.75 L 30.75 0.75 Q 35.25 0.75 35.25 5.25 L 35.25 18.75 Q 35.25 23.25 30.75 23.25 L 10.4 23.25 Q 8 23.25 6.73 21.21 L 2.37 14.21 Q 1 12 2.37 9.79 Z';

export function PointerValueBadge({
  value,
  direction,
  size = 'sm',
  className = 'text-ink-soft',
}: PointerValueBadgeProps) {
  const sizeClass =
    size === 'md' ? 'w-[39px] h-[26px] text-xs' : 'w-9 h-6 text-xs';
  const paddingClass = direction === 'left' ? 'pl-[6px]' : 'pr-[6px]';

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none cursor-default ${sizeClass} ${className}`}
    >
      <svg
        viewBox="0 0 36 24"
        fill="none"
        aria-hidden="true"
        className={`absolute inset-0 w-full h-full pointer-events-none ${
          direction === 'right' ? '-scale-x-100' : ''
        }`}
      >
        <path
          d={PENTAGON_BADGE_PATH}
          vectorEffect="non-scaling-stroke"
          className="fill-surface stroke-line-strong/80"
          strokeWidth={1}
          strokeLinejoin="round"
        />
      </svg>
      <span
        className={`relative z-10 w-full text-center font-mono-nums font-semibold leading-none whitespace-nowrap ${paddingClass}`}
      >
        {value}
      </span>
    </span>
  );
}




