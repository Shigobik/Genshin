import { Search } from 'lucide-react';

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
  className = 'flex-1 max-w-md',
}: SearchInputProps) {
  return (
    <div className={`relative ${className}`}>
      <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full h-10 pl-10 pr-3 rounded-lg bg-[#121927] border border-[#1E293B] text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-amber-400/70"
      />
    </div>
  );
}

interface RankFilterToggleProps {
  value: 'all' | 5 | 4;
  onChange: (value: 'all' | 5 | 4) => void;
  surface?: 'page' | 'modal';
}

export function RankFilterToggle({
  value,
  onChange,
  surface = 'page',
}: RankFilterToggleProps) {
  const bgClass = surface === 'modal' ? 'bg-[#0B101B]' : 'bg-[#121927]';
  const padClass = surface === 'modal' ? 'px-2.5' : 'px-3';

  return (
    <div
      className={`inline-flex items-center gap-1 p-1 rounded-lg ${bgClass} border border-[#1E293B] shrink-0`}
    >
      {(
        [
          { key: 'all', label: 'Все' },
          { key: 5, label: 'Только 5★' },
          { key: 4, label: 'Только 4★' },
        ] as const
      ).map((f) => (
        <button
          key={String(f.key)}
          type="button"
          onClick={() => onChange(f.key)}
          className={`${padClass} py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            value === f.key
              ? 'bg-[#1E293B] text-[#F1F5F9]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

interface KindFilterToggleProps {
  value: 'all' | 'character' | 'weapon';
  onChange: (value: 'all' | 'character' | 'weapon') => void;
  surface?: 'page' | 'modal';
}

export function KindFilterToggle({
  value,
  onChange,
  surface = 'page',
}: KindFilterToggleProps) {
  const bgClass = surface === 'modal' ? 'bg-[#0B101B]' : 'bg-[#121927]';
  const padClass = surface === 'modal' ? 'px-2.5' : 'px-3';

  return (
    <div
      className={`inline-flex items-center gap-1 p-1 rounded-lg ${bgClass} border border-[#1E293B] shrink-0`}
    >
      {(
        [
          { key: 'all', label: 'Все' },
          { key: 'character', label: 'Персонаж' },
          { key: 'weapon', label: 'Оружие' },
        ] as const
      ).map((k) => (
        <button
          key={k.key}
          type="button"
          onClick={() => onChange(k.key)}
          className={`${padClass} py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            value === k.key
              ? 'bg-[#1E293B] text-[#F1F5F9]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          {k.label}
        </button>
      ))}
    </div>
  );
}
