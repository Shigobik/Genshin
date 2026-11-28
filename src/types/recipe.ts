export interface RecipeSummary {
  id: number;
  name: string;
  rank: number;
  icon: string;
  route: string;
  effectIcon: string;
}

export interface RecipeIngredient {
  id: number;
  name: string;
  icon: string;
  count: number;
}

export interface RecipeDetail extends RecipeSummary {
  description: string;
  effects: string[];
  ingredients: RecipeIngredient[];
  sources: string[];
}

export type OwnershipFilter = 'all' | 'missing' | 'owned';
export type SortMode = 'rank-desc' | 'rank-asc' | 'missing-first' | 'name-asc' | 'effect';
export type ViewMode = 'grid' | 'table';
