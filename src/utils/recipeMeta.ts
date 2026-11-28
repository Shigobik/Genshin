export interface RarityMeta {
  rank: number;
  shortLabel: string;
  fullLabel: string;
  stars: string;
  textColor: string;
  frameBg: string;
  frameBorder: string;
  barColor: string;
}

export const RARITY_META: Record<number, RarityMeta> = {
  5: {
    rank: 5,
    shortLabel: 'Золотые',
    fullLabel: 'Легендарное',
    stars: '5★',
    textColor: 'text-amber-300',
    frameBg: 'bg-amber-500/12',
    frameBorder: 'border-amber-400/35',
    barColor: 'bg-amber-400',
  },
  4: {
    rank: 4,
    shortLabel: 'Фиолетовые',
    fullLabel: 'Эпическое',
    stars: '4★',
    textColor: 'text-violet-300',
    frameBg: 'bg-violet-500/12',
    frameBorder: 'border-violet-400/35',
    barColor: 'bg-violet-400',
  },
  3: {
    rank: 3,
    shortLabel: 'Синие',
    fullLabel: 'Редкое',
    stars: '3★',
    textColor: 'text-sky-300',
    frameBg: 'bg-sky-500/12',
    frameBorder: 'border-sky-400/35',
    barColor: 'bg-sky-400',
  },
  2: {
    rank: 2,
    shortLabel: 'Зелёные',
    fullLabel: 'Необычное',
    stars: '2★',
    textColor: 'text-emerald-300',
    frameBg: 'bg-emerald-500/12',
    frameBorder: 'border-emerald-400/35',
    barColor: 'bg-emerald-400',
  },
  1: {
    rank: 1,
    shortLabel: 'Серые',
    fullLabel: 'Обычное',
    stars: '1★',
    textColor: 'text-slate-300',
    frameBg: 'bg-slate-500/15',
    frameBorder: 'border-slate-500/35',
    barColor: 'bg-slate-400',
  },
};

export const RARITY_ORDER = [5, 4, 3, 2, 1] as const;

export const EFFECT_LABELS: Record<string, string> = {
  UI_Buff_Item_Recovery_HpAdd: 'Восстановление HP',
  UI_Buff_Item_Recovery_Revive: 'Воскрешение',
  UI_Buff_Item_Recovery_HpAddAll: 'Лечение отряда',
  UI_Buff_Item_Atk_Add: 'Бонус атаки',
  UI_Buff_Item_Atk_CritRate: 'Шанс крита',
  UI_Buff_Item_Def_Add: 'Бонус защиты',
  UI_Buff_Item_Other_SPAdd: 'Восстановление выносливости',
  UI_Buff_Item_Other_SPReduceConsume: 'Экономия выносливости',
  UI_Buff_Item_Climate_Heat: 'Защита от мороза',
  UI_Buff_Item_Adventure: 'Приключения',
  UI_Buff_Item_SpecialEffect: 'Особые блюда',
};

export function getRarityMeta(rank: number): RarityMeta {
  return RARITY_META[rank] ?? RARITY_META[1];
}

export function getEffectLabel(effectIcon: string): string {
  return EFFECT_LABELS[effectIcon] ?? 'Прочее';
}
