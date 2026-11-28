import { useEffect, useState } from 'react';
import { Check, Copy, RotateCcw, X } from 'lucide-react';
import type { RecipeDetail, RecipeSummary } from '../types/recipe';
import { copyTextToClipboard } from '../utils/clipboard';
import { getEffectLabel, getRarityMeta } from '../utils/recipeMeta';
import { DishIcon } from './DishIcon';

interface RecipeDetailDrawerProps {
  recipe: RecipeSummary | null;
  isOwned: boolean;
  onToggleOwned: (id: number) => void;
  onClose: () => void;
}

export function RecipeDetailDrawer({
  recipe,
  isOwned,
  onToggleOwned,
  onClose,
}: RecipeDetailDrawerProps) {
  const [detail, setDetail] = useState<RecipeDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!recipe) return;

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);
    setCopied(false);

    fetch(`/api/recipes/${recipe.id}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Не удалось загрузить подробности рецепта.');
        }
        return (await res.json()) as RecipeDetail;
      })
      .then((data) => {
        setDetail(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError('Не удалось загрузить описание и ингредиенты. Проверьте соединение.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [recipe, reloadNonce]);

  useEffect(() => {
    if (!recipe) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [recipe, onClose]);

  if (!recipe) return null;

  const rarity = getRarityMeta(recipe.rank);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-drawer-title"
    >
      <div
        className="w-full max-w-lg bg-[#121927] border-l border-[#1E293B] h-full overflow-y-auto p-6 flex flex-col gap-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <DishIcon icon={recipe.icon} name={recipe.name} rank={recipe.rank} size="lg" />
            <div className="min-w-0 pt-0.5">
              <div className="flex items-start gap-2">
                <h2
                  id="recipe-drawer-title"
                  className="text-xl font-semibold text-[#F1F5F9] leading-snug tracking-[0.01em]"
                >
                  {recipe.name}
                </h2>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(recipe.name);
                    if (ok) {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    }
                  }}
                  aria-label="Копировать название блюда"
                  title={copied ? 'Скопировано' : 'Копировать название'}
                  className={`mt-0.5 p-1.5 rounded-md transition-colors shrink-0 cursor-pointer ${
                    copied
                      ? 'text-emerald-300 bg-emerald-500/15'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B]'
                  }`}
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#94A3B8]">
                <span className={`font-medium ${rarity.textColor}`}>
                  {rarity.stars} {rarity.shortLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{getEffectLabel(recipe.effectIcon)}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно рецепта"
            className="p-2.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onToggleOwned(recipe.id)}
          className={`w-full py-3 px-4 rounded-lg font-medium text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 ${
            isOwned
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25'
              : 'bg-amber-400 text-[#0B101B] hover:bg-amber-300'
          }`}
        >
          <Check className="w-4 h-4" />
          {isOwned ? 'Рецепт отмечен как собранный (нажмите, чтобы снять)' : 'Отметить рецепт как собранный'}
        </button>

        {loading ? (
          <div className="space-y-4 animate-pulse" aria-busy="true">
            <div className="h-4 bg-[#1E293B] rounded w-1/3" />
            <div className="h-16 bg-[#1E293B] rounded" />
            <div className="h-4 bg-[#1E293B] rounded w-1/4 mt-6" />
            <div className="h-24 bg-[#1E293B] rounded" />
          </div>
        ) : error ? (
          <div className="p-4 rounded-lg border border-rose-500/30 bg-rose-500/10 text-sm text-rose-200 space-y-3">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E293B] text-[#F1F5F9] hover:bg-[#2A3950] transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Повторить
            </button>
          </div>
        ) : detail ? (
          <div className="space-y-6 text-sm leading-relaxed">
            {detail.sources.length > 0 && (
              <section className="space-y-2 pt-2 border-t border-[#1E293B]">
                <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                  Где получить
                </h3>
                <ul className="space-y-1.5 text-[#E2E8F0]">
                  {detail.sources.map((src, idx) => (
                    <li key={idx} className="leading-snug">
                      {src}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {detail.effects.length > 0 && (
              <section className="space-y-2 pt-4 border-t border-[#1E293B]">
                <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                  Эффект блюда
                </h3>
                <div className="space-y-1.5 text-[#E2E8F0]">
                  {detail.effects.map((line, idx) => (
                    <p key={idx}>{line}</p>
                  ))}
                </div>
              </section>
            )}

            {detail.ingredients.length > 0 && (
              <section className="space-y-3 pt-4 border-t border-[#1E293B]">
                <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                  Ингредиенты
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {detail.ingredients.map((ing) => (
                    <div
                      key={ing.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#0B101B] border border-[#1E293B]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DishIcon icon={ing.icon} name={ing.name} rank={1} size="sm" />
                        <span className="text-[#E2E8F0] truncate">{ing.name}</span>
                      </div>
                      <span className="font-mono-nums text-xs font-semibold text-amber-300 shrink-0">
                        ×{ing.count}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {detail.description && (
              <section className="space-y-2 pt-4 border-t border-[#1E293B]">
                <h3 className="text-xs font-semibold text-[#94A3B8] tracking-wide">
                  Описание
                </h3>
                <p className="text-[#94A3B8] whitespace-pre-line">{detail.description}</p>
              </section>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
