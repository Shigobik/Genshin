import { History } from 'lucide-react';
import changelogEntries from '../data/changelog.json';
import type { BannerId } from '../types/wish';
import { BANNER_META, BANNER_ORDER } from '../utils/wishCalculator';
import { ModalCloseButton, ToggleSwitch, useBodyScrollLock } from './UiControls';

interface SettingsModalProps {
  open: boolean;
  hiddenBanners: BannerId[];
  onToggleBannerVisibility: (bannerId: BannerId, visible: boolean) => void;
  showRecentInAddModal: boolean;
  onToggleShowRecentInAddModal: (show: boolean) => void;
  showDateColumn: boolean;
  onToggleShowDateColumn: (show: boolean) => void;
  onOpenChangelog?: () => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  hiddenBanners,
  onToggleBannerVisibility,
  showRecentInAddModal,
  onToggleShowRecentInAddModal,
  showDateColumn,
  onToggleShowDateColumn,
  onOpenChangelog,
  onClose,
}: SettingsModalProps) {
  useBodyScrollLock(open);

  if (!open) return null;

  const hiddenSet = new Set(hiddenBanners);
  const visibleCount = BANNER_ORDER.length - hiddenSet.size;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Настройки"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-surface border border-line shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-ink">Настройки</h2>
          <ModalCloseButton onClick={onClose} />
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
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
                Таблица истории
              </h3>
              <p className="text-xs text-ink-subtle mt-1">
                Настройка отображения столбцов в таблице выпадений.
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-line divide-y divide-line">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink">
                    Показывать столбец с датой
                  </div>
                  <div className="text-[11px] text-ink-subtle">
                    Отображать дату выпадения из игры в списке баннера
                  </div>
                </div>

                <ToggleSwitch
                  checked={showDateColumn}
                  ariaLabel="Показывать столбец с датой в таблице истории"
                  onChange={onToggleShowDateColumn}
                />
              </div>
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
            {onOpenChangelog ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChangelog();
                }}
                className="text-ink-muted hover:text-accent-hover underline underline-offset-2 cursor-pointer transition-colors"
              >
                Версия v{__APP_VERSION__}
              </button>
            ) : (
              <span>Версия v{__APP_VERSION__}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Changelog Modal                                                            */
/* -------------------------------------------------------------------------- */

interface ChangelogModalProps {
  open: boolean;
  onClose: () => void;
}

export function ChangelogModal({ open, onClose }: ChangelogModalProps) {
  useBodyScrollLock(open);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="История версий"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-xl bg-surface border border-line shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-accent-hover" />
            <h2 className="text-sm font-semibold text-ink">История изменений</h2>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto divide-y divide-line">
          {changelogEntries.map((entry, idx) => (
            <div
              key={entry.version}
              className={idx === 0 ? 'pb-4' : 'py-4 last:pb-0'}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className={`text-sm font-semibold font-mono-nums ${
                    idx === 0 ? 'text-accent-hover' : 'text-ink'
                  }`}
                >
                  v{entry.version}
                </span>
                <span className="text-xs text-ink-subtle font-mono-nums">
                  {entry.date}
                </span>
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-ink-body leading-relaxed list-disc pl-4">
                {entry.changes.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

