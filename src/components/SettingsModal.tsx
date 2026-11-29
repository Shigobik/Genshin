import { X } from 'lucide-react';
import type { BannerId } from '../types/wish';
import { BANNER_META, BANNER_ORDER } from '../utils/wishCalculator';
import { ToggleSwitch, useBodyScrollLock } from './UiControls';

interface SettingsModalProps {
  open: boolean;
  hiddenBanners: BannerId[];
  onToggleBannerVisibility: (bannerId: BannerId, visible: boolean) => void;
  showRecentInAddModal: boolean;
  onToggleShowRecentInAddModal: (show: boolean) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  hiddenBanners,
  onToggleBannerVisibility,
  showRecentInAddModal,
  onToggleShowRecentInAddModal,
  onClose,
}: SettingsModalProps) {
  useBodyScrollLock(open);

  if (!open) return null;

  const hiddenSet = new Set(hiddenBanners);
  const visibleCount = BANNER_ORDER.length - hiddenSet.size;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Настройки"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-surface border border-line shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-ink">Настройки</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-control cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Отображаемые баннеры
              </h3>
              <p className="text-xs text-ink-subtle mt-1">
                Скройте лишние баннеры, чтобы освободить место для остальных. Минимум один баннер должен оставаться включённым.
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-line divide-y divide-line">
              {BANNER_ORDER.map((id) => {
                const meta = BANNER_META[id];
                const isVisible = !hiddenSet.has(id);
                const isLastVisible = isVisible && visibleCount <= 1;

                return (
                  <div
                    key={id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink truncate">
                        {meta.title}
                      </div>
                      <div className="text-[11px] text-ink-subtle">
                        {meta.has5Star
                          ? `5★ гарант: ${meta.hardPity5} (софт ${meta.softPity5})`
                          : 'Без 5★ гаранта'}
                      </div>
                    </div>

                    <ToggleSwitch
                      checked={isVisible}
                      disabled={isLastVisible}
                      ariaLabel={`Показывать баннер «${meta.title}»`}
                      onChange={(nextVisible) =>
                        onToggleBannerVisibility(id, nextVisible)
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Окно добавления
              </h3>
              <p className="text-xs text-ink-subtle mt-1">
                Настройка отображения блока последних выпадений.
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-line divide-y divide-line">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink">
                    Отображать последние выпадения
                  </div>
                  <div className="text-[11px] text-ink-subtle">
                    Показывать 5 последних записей баннера под полем ввода
                  </div>
                </div>

                <ToggleSwitch
                  checked={showRecentInAddModal}
                  ariaLabel="Отображать последние выпадения в окне добавления"
                  onChange={onToggleShowRecentInAddModal}
                />
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-line flex items-center justify-between text-[11px] text-ink-subtle font-mono-nums">
            <span>Архив молитв</span>
            <span>Версия v{__APP_VERSION__}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
