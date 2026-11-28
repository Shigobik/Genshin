import { useState } from 'react';
import { Utensils } from 'lucide-react';
import { getRarityMeta } from '../utils/recipeMeta';

interface DishIconProps {
  icon: string;
  name: string;
  rank: number;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'w-10 h-10 rounded-lg',
  md: 'w-14 h-14 rounded-xl',
  lg: 'w-20 h-20 rounded-xl',
};

export function DishIcon({ icon, name, rank, size = 'md' }: DishIconProps) {
  const [hasError, setHasError] = useState(false);
  const rarity = getRarityMeta(rank);

  return (
    <div
      className={`relative shrink-0 overflow-hidden border ${SIZE_CLASSES[size]} ${rarity.frameBg} ${rarity.frameBorder} flex items-center justify-center`}
    >
      {icon && !hasError ? (
        <img
          src={`/api/icon/${icon}.png`}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          className="w-full h-full object-contain p-1 select-none"
        />
      ) : (
        <Utensils className={`w-1/2 h-1/2 ${rarity.textColor} opacity-80`} aria-hidden="true" />
      )}
      <span
        aria-hidden="true"
        className={`absolute bottom-0 inset-x-0 h-[2px] ${rarity.barColor} opacity-85`}
      />
    </div>
  );
}
