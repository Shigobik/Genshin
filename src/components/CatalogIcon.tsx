import { useState } from 'react';
import type { CatalogItem } from '../types/wish';

interface CatalogIconProps {
  item: Pick<CatalogItem, 'name' | 'rank' | 'icon' | 'customImage' | 'kind'>;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<CatalogIconProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-md text-[10px]',
  sm: 'w-9 h-9 rounded-lg text-xs',
  md: 'w-11 h-11 rounded-lg text-xs',
  lg: 'w-14 h-14 rounded-xl text-sm',
};

export function CatalogIcon({ item, size = 'sm' }: CatalogIconProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const src = item.customImage
    ? item.customImage
    : item.icon
      ? `/api/icon/${encodeURIComponent(item.icon)}`
      : null;

  const failed = Boolean(src && failedSrc === src);

  const frameClass =
    item.rank === 5
      ? 'bg-gradient-to-b from-amber-500/20 to-amber-900/25 border-amber-400/40'
      : 'bg-gradient-to-b from-purple-500/20 to-purple-900/25 border-purple-400/35';

  const initials = item.name.trim().slice(0, 2).toUpperCase() || '?';

  return (
    <div
      className={`relative shrink-0 border overflow-hidden flex items-center justify-center select-none ${SIZE_CLASSES[size]} ${frameClass}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={item.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span
          className={`font-semibold ${
            item.rank === 5 ? 'text-amber-200' : 'text-purple-200'
          }`}
        >
          {initials}
        </span>
      )}
    </div>
  );
}
