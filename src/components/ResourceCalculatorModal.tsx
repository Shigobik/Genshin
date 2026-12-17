import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, PackageOpen, Plus, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import type { CatalogItem } from '../types/wish';
import {
  calculateUpgradeResources,
  formatResourceCount,
  loadResourceData,
  type MaterialMeta,
  type ResourceDataPayload,
} from '../utils/resourceCalculator';
import { normalizeNameKey } from '../utils/wishCalculator';
import {
  CatalogIcon,
  IconRefreshContext,
  ModalCloseButton,
  PointerValueBadge,
  Tooltip,
  useBodyScrollLock,
} from './UiControls';

interface ResourceCalculatorModalProps {
  open: boolean;
  catalog: CatalogItem[];
  onClose: () => void;
}

type PickerKindFilter = 'character' | 'weapon';

const ASCENSION_LEVEL_BOUNDS: ReadonlyArray<{ min: number; max: number }> = [
  { min: 1, max: 20 },
  { min: 20, max: 40 },
  { min: 40, max: 50 },
  { min: 50, max: 60 },
  { min: 60, max: 70 },
  { min: 70, max: 80 },
  { min: 80, max: 90 },
];

const LEVEL_STEP_VALUES: ReadonlyArray<number> = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90];
const RESOURCE_PLACEHOLDER_SLOTS = 16;
const DEFAULT_LEVEL = 90;
const DEFAULT_ASCENSION = 6;
const DEFAULT_TALENT = 10;
const MAX_RECENT_ITEMS = 5;
const STORAGE_KEY_RECENT = 'genshin-wish-resource-recent-v1';

function loadRecentItemIds(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_RECENT);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const entry of parsed) {
      if (typeof entry === 'string' && entry && !seen.has(entry)) {
        seen.add(entry);
        result.push(entry);
        if (result.length >= MAX_RECENT_ITEMS) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

const VALID_ELEMENTS = new Set([
  'Wind',
  'Fire',
  'Ice',
  'Water',
  'Electric',
  'Rock',
  'Grass',
]);

const MATERIAL_RARITY_STYLES: Record<
  number,
  { bgClass: string; borderClass: string }
> = {
  5: {
    bgClass: 'bg-gradient-to-b from-[#5d4323] to-[#3a2a16]',
    borderClass: 'border-amber-500/45',
  },
  4: {
    bgClass: 'bg-gradient-to-b from-[#3f2c5b] to-[#261b39]',
    borderClass: 'border-purple-400/40',
  },
  3: {
    bgClass: 'bg-gradient-to-b from-[#244363] to-[#17283d]',
    borderClass: 'border-sky-400/35',
  },
  2: {
    bgClass: 'bg-gradient-to-b from-[#234b3c] to-[#162d24]',
    borderClass: 'border-emerald-400/35',
  },
  1: {
    bgClass: 'bg-gradient-to-b from-[#333c4b] to-[#1f2530]',
    borderClass: 'border-slate-500/40',
  },
};

function getRequiredAscensionForLevel(level: number, currentAscension: number): number {
  const bounds = ASCENSION_LEVEL_BOUNDS[currentAscension];
  if (bounds && level >= bounds.min && level <= bounds.max) {
    return currentAscension;
  }
  if (level <= 20) return 0;
  if (level <= 40) return 1;
  if (level <= 50) return 2;
  if (level <= 60) return 3;
  if (level <= 70) return 4;
  if (level <= 80) return 5;
  return 6;
}

function CatalogGridCardImage({
  item,
  eager = false,
  syncDecode = false,
}: {
  item: CatalogItem;
  eager?: boolean;
  syncDecode?: boolean;
}) {
  const [sourceStage, setSourceStage] = useState(0);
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
  const initials = item.name.trim().slice(0, 2).toUpperCase() || '?';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={item.name}
        loading={eager ? 'eager' : 'lazy'}
        decoding={syncDecode ? 'sync' : 'async'}
        referrerPolicy="no-referrer"
        onError={() => setSourceStage((s) => s + 1)}
        className={`w-full h-full object-contain select-none ${
          item.kind === 'weapon' ? 'p-1.5' : ''
        }`}
      />
    );
  }

  return (
    <span
      className={`text-sm font-semibold select-none ${
        item.rank === 5 ? 'text-accent-text' : 'text-purple-200'
      }`}
    >
      {initials}
    </span>
  );
}

function MaterialCardIcon({ material }: { material: MaterialMeta }) {
  const [sourceStage, setSourceStage] = useState(0);
  const refreshVersion = useContext(IconRefreshContext);

  useEffect(() => {
    setSourceStage(0);
  }, [material.icon, refreshVersion]);

  const qs = refreshVersion > 0 ? `?v=${refreshVersion}` : '';
  const localSrc = material.icon ? `./data/icons/Resources/${material.icon}.png${qs}` : null;
  const githubSrc = material.icon
    ? `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/icons/Resources/${material.icon}.png${qs}`
    : null;

  const src =
    sourceStage === 0
      ? localSrc
      : sourceStage === 1
        ? githubSrc
        : null;

  if (src && sourceStage < 2) {
    return (
      <img
        src={src}
        alt={material.name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setSourceStage((s) => s + 1)}
        className="w-full h-full object-contain select-none"
      />
    );
  }

  return (
    <span className="text-[11px] font-medium text-ink-muted select-none">
      {material.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

function ElementCornerIcon({
  element,
  size = 'md',
}: {
  element?: string | null;
  size?: 'sm' | 'md';
}) {
  const [sourceStage, setSourceStage] = useState(0);
  const refreshVersion = useContext(IconRefreshContext);

  useEffect(() => {
    setSourceStage(0);
  }, [element, refreshVersion]);

  if (!element || !VALID_ELEMENTS.has(element)) return null;

  const qs = refreshVersion > 0 ? `?v=${refreshVersion}` : '';
  const iconName = `UI_Buff_Element_${element}`;
  const src =
    sourceStage === 0
      ? `./data/icons/Elements/${iconName}.png${qs}`
      : sourceStage === 1
        ? `https://raw.githubusercontent.com/Shigobik/Genshin/main/data/icons/Elements/${iconName}.png${qs}`
        : null;

  if (!src || sourceStage >= 2) return null;

  const sizeClass = size === 'sm' ? 'w-5 h-5 p-0.5 rounded' : 'w-6 h-6 p-0.5 rounded-md';

  return (
    <span
      className={`absolute top-1.5 left-1.5 border border-line-strong/60 bg-canvas/80 flex items-center justify-center ${sizeClass}`}
    >
      <img
        src={src}
        alt={element}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setSourceStage((s) => s + 1)}
        className="w-full h-full object-contain select-none"
      />
    </span>
  );
}

function RangeSliderField({
  label,
  value,
  min,
  max,
  step = 1,
  allowedValues,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  allowedValues?: ReadonlyArray<number>;
  onChange: (nextValue: number) => void;
}) {
  const atMin = value <= min;
  const atMax = value >= max;

  if (allowedValues && allowedValues.length > 1) {
    const currentIndex = allowedValues.reduce((closestIdx, val, idx) => {
      return Math.abs(val - value) < Math.abs(allowedValues[closestIdx] - value)
        ? idx
        : closestIdx;
    }, 0);
    const maxIdx = allowedValues.length - 1;
    const pct = (currentIndex / maxIdx) * 100;

    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] items-center gap-x-1.5">
        <span className="col-start-2 row-start-1 justify-self-center text-[10px] leading-none font-medium text-ink-muted text-center whitespace-nowrap select-none">
          {label}
        </span>

        <button
          type="button"
          disabled={currentIndex <= 0}
          onClick={() => onChange(allowedValues[Math.max(0, currentIndex - 1)])}
          aria-label={`${label}: уменьшить`}
          className="col-start-1 row-start-2 w-6 h-6 rounded-full shrink-0 border border-line-strong/80 bg-surface text-ink-muted hover:bg-control-hover hover:border-line-strong hover:text-ink flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-surface"
        >
          <Minus className="w-3 h-3" />
        </button>

        <input
          type="range"
          min={0}
          max={maxIdx}
          step={1}
          value={currentIndex}
          onChange={(e) => onChange(allowedValues[Number(e.target.value)])}
          aria-label={label}
          style={{
            background: `linear-gradient(to right, rgba(148, 163, 184, 0.45) 0%, rgba(148, 163, 184, 0.45) ${pct}%, #1e293b ${pct}%, #1e293b 100%)`,
          }}
          className="col-start-2 row-start-2 w-full min-w-0 h-1.5 block rounded-full appearance-none cursor-pointer focus:outline-none accent-slate-400 hover:accent-slate-300"
        />

        <button
          type="button"
          disabled={currentIndex >= maxIdx}
          onClick={() => onChange(allowedValues[Math.min(maxIdx, currentIndex + 1)])}
          aria-label={`${label}: увеличить`}
          className="col-start-3 row-start-2 w-6 h-6 rounded-full shrink-0 border border-line-strong/80 bg-surface text-ink-muted hover:bg-control-hover hover:border-line-strong hover:text-ink flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-surface"
        >
          <Plus className="w-3 h-3" />
        </button>

        <button
          type="button"
          disabled={currentIndex >= maxIdx}
          onClick={() => onChange(allowedValues[maxIdx])}
          aria-label={`${label}: максимум`}
          className="col-start-4 row-start-2 h-6 px-2.5 rounded-full shrink-0 border border-line-strong/80 bg-surface text-[11px] font-medium text-ink-muted hover:bg-control-hover hover:border-line-strong hover:text-ink transition-colors cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-surface"
        >
          Макс
        </button>

        <PointerValueBadge
          value={value}
          direction="left"
          size="sm"
          className="col-start-5 row-start-2 text-ink-muted justify-self-end ml-1"
        />
      </div>
    );
  }

  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] items-center gap-x-1.5">
      <span className="col-start-2 row-start-1 justify-self-center text-[10px] leading-none font-medium text-ink-muted text-center whitespace-nowrap select-none">
        {label}
      </span>

      <button
        type="button"
        disabled={atMin}
        onClick={() => onChange(Math.max(min, value - step))}
        aria-label={`${label}: уменьшить`}
        className="col-start-1 row-start-2 w-6 h-6 rounded-full shrink-0 border border-line-strong/80 bg-surface text-ink-muted hover:bg-control-hover hover:border-line-strong hover:text-ink flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-surface"
      >
        <Minus className="w-3 h-3" />
      </button>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        style={{
          background: `linear-gradient(to right, rgba(148, 163, 184, 0.45) 0%, rgba(148, 163, 184, 0.45) ${pct}%, #1e293b ${pct}%, #1e293b 100%)`,
        }}
        className="col-start-2 row-start-2 w-full min-w-0 h-1.5 block rounded-full appearance-none cursor-pointer focus:outline-none accent-slate-400 hover:accent-slate-300"
      />

      <button
        type="button"
        disabled={atMax}
        onClick={() => onChange(Math.min(max, value + step))}
        aria-label={`${label}: увеличить`}
        className="col-start-3 row-start-2 w-6 h-6 rounded-full shrink-0 border border-line-strong/80 bg-surface text-ink-muted hover:bg-control-hover hover:border-line-strong hover:text-ink flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-surface"
      >
        <Plus className="w-3 h-3" />
      </button>

      <button
        type="button"
        disabled={atMax}
        onClick={() => onChange(max)}
        aria-label={`${label}: максимум`}
        className="col-start-4 row-start-2 h-6 px-2.5 rounded-full shrink-0 border border-line-strong/80 bg-surface text-[11px] font-medium text-ink-muted hover:bg-control-hover hover:border-line-strong hover:text-ink transition-colors cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-surface"
      >
        Макс
      </button>

      <PointerValueBadge
        value={value}
        direction="left"
        size="sm"
        className="col-start-5 row-start-2 text-ink-muted justify-self-end ml-1"
      />
    </div>
  );
}

function filterCatalogItems(items: CatalogItem[], rawQuery: string): CatalogItem[] {
  const q = normalizeNameKey(rawQuery);
  if (!q) return items;

  const prefixMatches: CatalogItem[] = [];
  const substringMatches: CatalogItem[] = [];

  for (const item of items) {
    const nameNorm = normalizeNameKey(item.name);
    const routeNorm = item.route ? normalizeNameKey(item.route) : '';
    const aliasNorms = (item.aliases ?? []).map(normalizeNameKey);

    if (nameNorm.startsWith(q) || aliasNorms.some((a) => a.startsWith(q))) {
      prefixMatches.push(item);
    } else if (
      nameNorm.includes(q) ||
      routeNorm.includes(q) ||
      aliasNorms.some((a) => a.includes(q))
    ) {
      substringMatches.push(item);
    }
  }

  return [...prefixMatches, ...substringMatches];
}

export function ResourceCalculatorModal({
  open,
  catalog,
  onClose,
}: ResourceCalculatorModalProps) {
  useBodyScrollLock(open);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentItemIds());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMounted, setPickerMounted] = useState(false);
  const [kindFilter, setKindFilter] = useState<PickerKindFilter>('character');
  const [searchQuery, setSearchQuery] = useState('');

  // Level, ascension and character talents (start at max for quick full overview)
  const [level, setLevel] = useState(DEFAULT_LEVEL);
  const [ascension, setAscension] = useState(DEFAULT_ASCENSION);
  const [normalAttack, setNormalAttack] = useState(DEFAULT_TALENT);
  const [elementalSkill, setElementalSkill] = useState(DEFAULT_TALENT);
  const [elementalBurst, setElementalBurst] = useState(DEFAULT_TALENT);

  const [resourceData, setResourceData] = useState<ResourceDataPayload | null>(null);
  const [resourceLoading, setResourceLoading] = useState(false);

  const pickerRegionRef = useRef<HTMLDivElement | null>(null);
  const pickerScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    if (!resourceData) {
      setResourceLoading(true);
    }
    loadResourceData()
      .then((data) => {
        if (!cancelled && data) {
          setResourceData(data);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setResourceLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sortedCatalog = useMemo(() => {
    return [...catalog].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'character' ? -1 : 1;
      if (b.rank !== a.rank) return b.rank - a.rank;
      return a.name.localeCompare(b.name, 'ru');
    });
  }, [catalog]);

  const characterItems = useMemo(
    () => sortedCatalog.filter((item) => item.kind === 'character'),
    [sortedCatalog]
  );

  const weaponItems = useMemo(
    () => sortedCatalog.filter((item) => item.kind === 'weapon'),
    [sortedCatalog]
  );

  const selectedItem = useMemo(() => {
    if (!selectedItemId) return null;
    return sortedCatalog.find((item) => item.id === selectedItemId) ?? null;
  }, [sortedCatalog, selectedItemId]);

  const recentItems = useMemo(() => {
    const byId = new Map(sortedCatalog.map((item) => [item.id, item]));
    return recentIds
      .map((id) => byId.get(id))
      .filter((item): item is CatalogItem => Boolean(item))
      .slice(0, MAX_RECENT_ITEMS);
  }, [sortedCatalog, recentIds]);

  const warmPreviewItems = useMemo(() => {
    if (!selectedItem) return recentItems;
    if (recentItems.some((item) => item.id === selectedItem.id)) {
      return recentItems;
    }
    return [selectedItem, ...recentItems];
  }, [selectedItem, recentItems]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_RECENT, JSON.stringify(recentIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentIds]);

  const visibleItemIds = useMemo(() => {
    const matched = filterCatalogItems(sortedCatalog, searchQuery);
    return new Set(matched.map((item) => item.id));
  }, [sortedCatalog, searchQuery]);

  const visibleCharactersCount = useMemo(
    () =>
      characterItems.reduce(
        (count, item) => count + (visibleItemIds.has(item.id) ? 1 : 0),
        0
      ),
    [characterItems, visibleItemIds]
  );

  const visibleWeaponsCount = useMemo(
    () =>
      weaponItems.reduce(
        (count, item) => count + (visibleItemIds.has(item.id) ? 1 : 0),
        0
      ),
    [weaponItems, visibleItemIds]
  );

  const calculatedResources = useMemo(() => {
    return calculateUpgradeResources({
      item: selectedItem,
      resourceData,
      level,
      ascension,
      normalAttack,
      elementalSkill,
      elementalBurst,
    });
  }, [
    selectedItem,
    resourceData,
    level,
    ascension,
    normalAttack,
    elementalSkill,
    elementalBurst,
  ]);

  useEffect(() => {
    if (!open) {
      setPickerOpen(false);
      setPickerMounted(false);
      setSearchQuery('');
    }
  }, [open]);

  useEffect(() => {
    if (!pickerOpen) return;
    if (pickerScrollRef.current) {
      pickerScrollRef.current.scrollTop = 0;
    }
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(id);
  }, [pickerOpen]);

  useEffect(() => {
    if (pickerScrollRef.current) {
      pickerScrollRef.current.scrollTop = 0;
    }
  }, [kindFilter]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pickerOpen) {
          e.stopPropagation();
          setPickerOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, pickerOpen, onClose]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        pickerRegionRef.current &&
        !pickerRegionRef.current.contains(e.target as Node)
      ) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [pickerOpen]);

  const handleLevelChange = (nextLevel: number) => {
    const clamped = Math.max(1, Math.min(90, Math.round(nextLevel)));
    setLevel(clamped);
    setAscension((prev) => getRequiredAscensionForLevel(clamped, prev));
  };

  const handleAscensionChange = (nextAsc: number) => {
    const clampedAsc = Math.max(0, Math.min(6, Math.round(nextAsc)));
    setAscension(clampedAsc);
    const bounds = ASCENSION_LEVEL_BOUNDS[clampedAsc];
    setLevel((prev) => Math.max(bounds.min, Math.min(bounds.max, prev)));
  };

  const hasChangesToReset = Boolean(
    selectedItemId ||
      level !== DEFAULT_LEVEL ||
      ascension !== DEFAULT_ASCENSION ||
      normalAttack !== DEFAULT_TALENT ||
      elementalSkill !== DEFAULT_TALENT ||
      elementalBurst !== DEFAULT_TALENT
  );

  const handleReset = () => {
    setSelectedItemId(null);
    setPickerOpen(false);
    setKindFilter('character');
    setSearchQuery('');
    setLevel(DEFAULT_LEVEL);
    setAscension(DEFAULT_ASCENSION);
    setNormalAttack(DEFAULT_TALENT);
    setElementalSkill(DEFAULT_TALENT);
    setElementalBurst(DEFAULT_TALENT);
  };

  if (!open) return null;

  const isWeaponSelected = selectedItem?.kind === 'weapon';

  const headerSubtitle = selectedItem
    ? isWeaponSelected
      ? `${selectedItem.name} · Ур. ${level} · Возв. ${ascension}`
      : `${selectedItem.name} · Ур. ${level} · Таланты ${normalAttack}/${elementalSkill}/${elementalBurst}`
    : 'Выберите персонажа или оружие и задайте параметры прокачки';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Калькулятор ресурсов"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[700px] rounded-xl bg-surface border border-line shadow-2xl my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line rounded-t-xl flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">Калькулятор ресурсов</h2>
            <p className="text-xs text-ink-muted mt-0.5 font-mono-nums truncate">
              {headerSubtitle}
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Top row: Universal Selector on the left + Compact Single-Line Sliders on the right */}
          <div
            ref={pickerRegionRef}
            className="relative flex flex-col sm:flex-row items-center sm:items-stretch gap-4"
          >
            {/* Left Selector Frame */}
            <div className="w-40 sm:w-[166px] shrink-0 flex">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  if (!pickerOpen) {
                    setKindFilter(selectedItem?.kind ?? 'character');
                    setPickerMounted(true);
                    setPickerOpen(true);
                  } else {
                    setPickerOpen(false);
                  }
                }}
                aria-expanded={pickerOpen}
                aria-label={
                  selectedItem
                    ? `Выбрано: ${selectedItem.name}. Нажмите, чтобы сменить`
                    : 'Выбрать персонажа или оружие'
                }
                className={`w-full sm:h-[210px] flex flex-col rounded-xl overflow-hidden transition-colors cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                  selectedItem
                    ? `border ${
                        selectedItem.rank === 5
                          ? 'border-amber-500/55 hover:border-amber-400/85'
                          : 'border-purple-400/50 hover:border-purple-300/80'
                      } bg-canvas`
                    : 'border border-dashed border-line-strong bg-canvas hover:border-accent/65 hover:bg-surface-hover'
                } ${pickerOpen ? 'ring-2 ring-accent/55' : ''}`}
              >
                {selectedItem ? (
                  <>
                    <div
                      className={`relative w-full aspect-square shrink-0 flex items-center justify-center overflow-hidden ${
                        selectedItem.rank === 5
                          ? 'bg-gradient-to-b from-[#5d4323] to-[#3a2a16]'
                          : 'bg-gradient-to-b from-[#3f2c5b] to-[#261b39]'
                      }`}
                    >
                      {warmPreviewItems.map((cardItem) => {
                        const isActiveCard = cardItem.id === selectedItem.id;
                        return (
                          <div
                            key={cardItem.id}
                            aria-hidden={!isActiveCard}
                            className={`absolute inset-0 flex items-center justify-center ${
                              isActiveCard
                                ? 'opacity-100'
                                : 'opacity-0 pointer-events-none'
                            }`}
                          >
                            <CatalogGridCardImage item={cardItem} eager syncDecode />
                          </div>
                        );
                      })}
                      {selectedItem.kind === 'character' && (
                        <ElementCornerIcon element={selectedItem.element} size="md" />
                      )}
                      <span
                        className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono-nums font-semibold border bg-canvas/80 ${
                          selectedItem.rank === 5
                            ? 'text-accent-hover border-amber-500/40'
                            : 'text-rarity-4 border-purple-400/40'
                        }`}
                      >
                        {selectedItem.rank}★
                      </span>
                    </div>
                    <div className="flex-1 min-h-[2.75rem] px-2 py-1.5 bg-canvas border-t border-line flex items-center justify-center">
                      <span className="text-xs font-medium text-ink text-center leading-tight line-clamp-2 break-words">
                        {selectedItem.name}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-full aspect-square shrink-0 flex flex-col items-center justify-center gap-1.5 text-ink-muted">
                      <Plus className="w-7 h-7" />
                    </div>
                    <div className="flex-1 min-h-[2.75rem] px-2 py-1.5 border-t border-line/70 flex items-center justify-center">
                      <span className="text-xs font-medium text-ink-muted text-center leading-tight">
                        Выбрать
                      </span>
                    </div>
                  </>
                )}
              </button>
            </div>

            {/* Right Compact Single-Line Slider Block */}
            <div
              className={`w-full flex-1 min-w-0 rounded-xl bg-canvas border border-line px-4 flex flex-col justify-center min-h-[210px] ${
                selectedItem ? 'pt-1.5 pb-4' : 'py-4'
              }`}
            >
              {!selectedItem ? (
                <div className="flex flex-col items-center justify-center text-center p-6 gap-2.5">
                  <SlidersHorizontal className="w-7 h-7 text-ink-muted/50" />
                  <p className="text-xs text-ink-muted max-w-[260px] leading-relaxed">
                    Выберите персонажа или оружие, чтобы настроить параметры прокачки
                  </p>
                </div>
              ) : (
                <div className={isWeaponSelected ? 'space-y-6' : 'space-y-1'}>
                  <RangeSliderField
                    label="Уровень"
                    min={1}
                    max={90}
                    value={level}
                    allowedValues={LEVEL_STEP_VALUES}
                    onChange={handleLevelChange}
                  />

                  <RangeSliderField
                    label="Возвышение"
                    min={0}
                    max={6}
                    value={ascension}
                    onChange={handleAscensionChange}
                  />

                  {!isWeaponSelected && (
                    <>
                      <RangeSliderField
                        label="Обычная атака"
                        min={1}
                        max={10}
                        value={normalAttack}
                        onChange={setNormalAttack}
                      />

                      <RangeSliderField
                        label="Элементальный навык"
                        min={1}
                        max={10}
                        value={elementalSkill}
                        onChange={setElementalSkill}
                      />

                      <RangeSliderField
                        label="Взрыв стихии"
                        min={1}
                        max={10}
                        value={elementalBurst}
                        onChange={setElementalBurst}
                      />
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Collapsible 4x4 Picker Grid (Characters + Weapons, kept mounted while modal is open) */}
            {pickerMounted && (
              <div
                aria-hidden={!pickerOpen}
                className={
                  pickerOpen
                    ? 'absolute left-0 right-0 top-full mt-2 sm:left-[182px] sm:top-0 sm:mt-0 z-30 rounded-xl bg-surface border border-line-strong shadow-2xl overflow-hidden'
                    : 'hidden'
                }
                role="region"
                aria-label="Выбор персонажа или оружия"
              >
                <div className="p-3 border-b border-line bg-surface-sub flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <div className="relative flex-1 min-w-[140px]">
                    <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Поиск..."
                      className="w-full h-9 pl-9 pr-3 rounded-lg bg-canvas border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent/70"
                    />
                  </div>

                  <div
                    className="flex items-center h-9 p-1 rounded-lg bg-canvas border border-line shrink-0"
                    role="tablist"
                    aria-label="Фильтр типа"
                  >
                    {(
                      [
                        { id: 'character', label: 'Персонажи' },
                        { id: 'weapon', label: 'Оружие' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={kindFilter === tab.id}
                        onClick={() => setKindFilter(tab.id)}
                        className={`h-full px-2.5 flex items-center text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          kindFilter === tab.id
                            ? 'bg-control text-ink'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    aria-label="Скрыть список"
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-control transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* 4 columns x 4 visible rows (row 4 bottom at 594px, row 5 starts at 604px -> max-h 598px avoids row 5 peeking) */}
                <div ref={pickerScrollRef} className="p-3 overflow-y-auto max-h-[min(598px,78vh)]">
                  {(kindFilter === 'character' ? visibleCharactersCount : visibleWeaponsCount) === 0 && (
                    <div className="py-10 text-center text-xs text-ink-muted">
                      По запросу «{searchQuery.trim()}» ничего не найдено
                    </div>
                  )}

                  {(
                    [
                      { kind: 'character' as const, items: characterItems },
                      { kind: 'weapon' as const, items: weaponItems },
                    ] as const
                  ).map((group) => (
                    <div
                      key={group.kind}
                      className={
                        kindFilter === group.kind
                          ? 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'
                          : 'hidden'
                      }
                    >
                      {group.items.map((item) => {
                        const isSelected = item.id === selectedItemId;
                        const isFiveStar = item.rank === 5;
                        const isVisible = visibleItemIds.has(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setSelectedItemId(item.id);
                              setRecentIds((prev) =>
                                [item.id, ...prev.filter((id) => id !== item.id)].slice(
                                  0,
                                  MAX_RECENT_ITEMS
                                )
                              );
                              setPickerOpen(false);
                              setSearchQuery('');
                            }}
                            className={`${
                              isVisible ? 'flex' : 'hidden'
                            } h-[138px] box-border flex-col rounded-xl border overflow-hidden transition-colors cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                              isSelected
                                ? 'border-accent ring-1 ring-accent bg-canvas'
                                : isFiveStar
                                  ? 'border-amber-500/45 hover:border-amber-400/85 bg-canvas'
                                  : 'border-purple-400/40 hover:border-purple-300/80 bg-canvas'
                            }`}
                          >
                            <div
                              className={`relative h-[98px] w-full shrink-0 flex items-center justify-center overflow-hidden ${
                                isFiveStar
                                  ? 'bg-gradient-to-b from-[#5d4323] to-[#3a2a16]'
                                  : 'bg-gradient-to-b from-[#3f2c5b] to-[#261b39]'
                              }`}
                            >
                              <CatalogGridCardImage item={item} />
                              {item.kind === 'character' && (
                                <ElementCornerIcon element={item.element} size="sm" />
                              )}
                              <span
                                className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono-nums font-semibold border bg-canvas/80 ${
                                  isFiveStar
                                    ? 'text-accent-hover border-amber-500/40'
                                    : 'text-rarity-4 border-purple-400/40'
                                }`}
                              >
                                {item.rank}★
                              </span>
                            </div>

                            <div className="h-[38px] px-1.5 py-1 bg-canvas border-t border-line/80 flex items-center justify-center">
                              <span className="text-[11px] font-medium text-ink text-center leading-tight line-clamp-2 break-words">
                                {item.name}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Resources Grid (elongated cards: square icon + dark bottom quantity bar) */}
          <div className="rounded-xl bg-canvas border border-line p-4">

            {!selectedItem ? (
              <div className="sm:min-h-[196px] flex flex-col items-center justify-center text-center p-6 gap-2.5">
                <PackageOpen className="w-8 h-8 text-ink-muted/50" />
                <p className="text-xs text-ink-muted max-w-[300px] leading-relaxed">
                  Здесь появится список материалов, необходимых для возвышения и прокачки
                </p>
              </div>
            ) : resourceLoading && !resourceData ? (
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5 sm:min-h-[196px] content-start">
                {Array.from({ length: RESOURCE_PLACEHOLDER_SLOTS }, (_, idx) => (
                  <div
                    key={idx}
                    aria-hidden="true"
                    className="flex flex-col rounded-xl bg-surface/65 border border-line overflow-hidden animate-pulse"
                  >
                    <div className="w-full aspect-square" />
                    <div className="h-6 border-t border-line bg-surface-sub" />
                  </div>
                ))}
              </div>
            ) : calculatedResources.length === 0 ? (
              <div className="sm:min-h-[196px] flex items-center justify-center py-6 text-center text-xs text-ink-muted">
                {!resourceData
                  ? 'Не удалось загрузить базу материалов.'
                  : 'Для текущих параметров материалы не требуются.'}
              </div>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5 sm:min-h-[196px] content-start">
                {calculatedResources.map((entry) => {
                  const rarityStyle =
                    MATERIAL_RARITY_STYLES[entry.material.rank] ?? MATERIAL_RARITY_STYLES[1];
                  const exactCount = entry.count.toLocaleString('ru-RU');
                  return (
                    <Tooltip
                      key={entry.id}
                      content={`${entry.material.name} · ${exactCount}`}
                      className="block"
                    >
                      <div
                        className={`flex flex-col rounded-xl border overflow-hidden bg-canvas ${rarityStyle.borderClass}`}
                      >
                        <div
                          className={`w-full aspect-square flex items-center justify-center p-1.5 overflow-hidden ${rarityStyle.bgClass}`}
                        >
                          <MaterialCardIcon material={entry.material} />
                        </div>
                        <div className="h-6 px-1 bg-surface-sub border-t border-line/80 flex items-center justify-center">
                          <span className="font-mono-nums text-[11px] font-semibold text-ink whitespace-nowrap">
                            {formatResourceCount(entry.count)}
                          </span>
                        </div>
                      </div>
                    </Tooltip>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="min-h-[61px] px-5 py-2.5 border-t border-line rounded-b-xl bg-surface-sub flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0" aria-label="Недавние просмотры">
            {recentItems.map((item) => {
              const isActive = item.id === selectedItemId;
              return (
                <Tooltip key={item.id} content={item.name} className="inline-flex shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItemId(item.id);
                      setPickerOpen(false);
                      setSearchQuery('');
                    }}
                    aria-label={`Быстрый выбор: ${item.name}`}
                    aria-pressed={isActive}
                    className={`rounded-lg transition-opacity duration-75 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                      isActive
                        ? 'ring-2 ring-accent'
                        : 'opacity-85 hover:opacity-100 hover:ring-1 hover:ring-line-strong'
                    }`}
                  >
                    <CatalogIcon item={item} size="sm" />
                  </button>
                </Tooltip>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!hasChangesToReset}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-control text-ink-soft hover:bg-control-hover hover:text-ink transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Сбросить</span>
          </button>
        </div>
      </div>
    </div>
  );
}
