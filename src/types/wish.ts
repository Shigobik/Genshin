declare global {
  const __APP_VERSION__: string;
}

export type BannerId = 'character' | 'weapon' | 'standard' | 'chronicled' | 'beginner';

export type ItemKind = 'character' | 'weapon';
export type ItemRank = 4 | 5;

export interface CatalogItem {
  id: string;
  kind: ItemKind;
  name: string;
  rank: ItemRank;
  icon?: string;
  customImage?: string;
  route?: string;
  aliases?: string[];
  element?: string;
  weaponType?: string;
  isCustom?: boolean;
  isStandard?: boolean;
}

export interface DropEvent {
  id: string;
  itemId: string;
  step: number;
  note?: string;
  gameTime?: string;
  createdAt: number;
}

export interface BannerState {
  drops: DropEvent[];
  emptyPulls: number;
}

export type BannersStore = Record<BannerId, BannerState>;

export interface ItemOverride {
  name?: string;
  kind?: ItemKind;
  rank?: ItemRank;
  isStandard?: boolean;
}

export interface CustomCatalogStore {
  customItems: CatalogItem[];
  iconOverrides: Record<string, string>;
  itemOverrides?: Record<string, ItemOverride>;
  ignoredSyncIds?: string[];
}

export interface WishTrackerBackup {
  version: 1;
  exportedAt: string;
  banners: BannersStore;
  customCatalog: CustomCatalogStore;
}

export type BannerDropResult = 'win' | 'loss' | 'guaranteed';

export interface ComputedDropRow {
  id: string;
  index: number;
  bannerId: BannerId;
  itemId: string;
  item: CatalogItem;
  step: number;
  totalPull: number;
  pityCount: number;
  occurrenceNumber: number;
  bannerResult?: BannerDropResult;
  note?: string;
  gameTime?: string;
  createdAt: number;
}

export interface ComputedBannerStats {
  bannerId: BannerId;
  totalPulls: number;
  emptyPulls: number;
  pity4Now: number;
  pity5Now: number;
  count4: number;
  count5: number;
  avgPity5: number | null;
  avgPity4: number | null;
  win5050Wins: number;
  win5050Losses: number;
  win5050Rate: number | null;
  nextIsGuaranteed: boolean;
  rows: ComputedDropRow[];
}

export interface AggregatedItemStat {
  item: CatalogItem;
  count: number;
  byBanner: Record<BannerId, number>;
  drops: Array<{
    dropId: string;
    bannerId: BannerId;
    totalPull: number;
    pityCount: number;
  }>;
}
