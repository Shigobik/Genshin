import { useEffect, useMemo, useState } from 'react';
import {
  ImagePlus,
  Pencil,
  Plus,
  RefreshCw,
  RefreshCwOff,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { CatalogItem, ItemKind, ItemOverride, ItemRank } from '../types/wish';
import { compressImageFileToDataUrl, normalizeNameKey } from '../utils/wishCalculator';
import {
  CatalogIcon,
  ItemMetaLine,
  KindFilterToggle,
  RankFilterToggle,
  SearchInput,
  ShowMoreButton,
  StandardFilterToggle,
  ToggleSwitch,
  Tooltip,
  useBodyScrollLock,
} from './UiControls';

interface CatalogManagerViewProps {
  catalog: CatalogItem[];
  catalogUpdatedAt: number | null;
  iconOverrides: Record<string, string>;
  itemOverrides: Record<string, ItemOverride>;
  ignoredSyncIds: string[];
  syncingAll: boolean;
  syncingItemId: string | null;
  syncError: string | null;
  syncMessage: string | null;
  onSyncAllCatalog: () => void;
  onSyncOneItem: (itemId: string) => void;
  onToggleIgnoreSync: (itemId: string) => void;
  onSaveItemEdit: (
    itemId: string,
    patch: {
      name: string;
      kind: ItemKind;
      rank: ItemRank;
      isStandard?: boolean;
      customImage?: string;
      resetImage?: boolean;
    }
  ) => void;
  onCreateCustomItem: (item: Omit<CatalogItem, 'id' | 'isCustom'>) => void;
  onDeleteCustomItem: (itemId: string) => void;
  initialCreateName?: string;
  createModalOpen: boolean;
  onSetCreateModalOpen: (open: boolean) => void;
}

export function CatalogManagerView({
  catalog,
  catalogUpdatedAt,
  iconOverrides,
  itemOverrides,
  ignoredSyncIds,
  syncingAll,
  syncingItemId,
  syncError,
  syncMessage,
  onSyncAllCatalog,
  onSyncOneItem,
  onToggleIgnoreSync,
  onSaveItemEdit,
  onCreateCustomItem,
  onDeleteCustomItem,
  initialCreateName = '',
  createModalOpen,
  onSetCreateModalOpen,
}: CatalogManagerViewProps) {
  const [search, setSearch] = useState('');
  const [rankFilter, setRankFilter] = useState<'all' | 5 | 4>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'character' | 'weapon'>('all');
  const [standardFilter, setStandardFilter] = useState<'all' | 'event' | 'standard'>('all');
  const [visibleLimit, setVisibleLimit] = useState(120);

  useEffect(() => {
    setVisibleLimit(120);
  }, [search, rankFilter, kindFilter, standardFilter]);

  // Shared Create / Edit modal state
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [formName, setFormName] = useState(() => initialCreateName);
  const [formKind, setFormKind] = useState<ItemKind>('character');
  const [formRank, setFormRank] = useState<ItemRank>(5);
  const [formIsStandard, setFormIsStandard] = useState(false);
  const [formImage, setFormImage] = useState<string | undefined>(undefined);
  const [formResetImage, setFormResetImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isModalOpen = editingItem !== null || createModalOpen;
  const isEditMode = editingItem !== null;

  useBodyScrollLock(isModalOpen);

  useEffect(() => {
    if (!createModalOpen) return;
    setEditingItem(null);
    setFormName(initialCreateName);
    setFormKind('character');
    setFormRank(5);
    setFormIsStandard(false);
    setFormImage(undefined);
    setFormResetImage(false);
    setFormError(null);
  }, [createModalOpen, initialCreateName]);

  const ignoredSet = useMemo(() => new Set(ignoredSyncIds), [ignoredSyncIds]);

  const filtered = useMemo(() => {
    const q = normalizeNameKey(search);
    return catalog.filter((item) => {
      if (rankFilter !== 'all' && item.rank !== rankFilter) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (standardFilter === 'standard' && (item.rank !== 5 || !item.isStandard)) {
        return false;
      }
      if (standardFilter === 'event' && (item.rank !== 5 || item.isStandard)) {
        return false;
      }
      if (!q) return true;
      return (
        normalizeNameKey(item.name).includes(q) ||
        Boolean(item.route && normalizeNameKey(item.route).includes(q)) ||
        Boolean(item.aliases?.some((a) => normalizeNameKey(a).includes(q)))
      );
    });
  }, [catalog, search, rankFilter, kindFilter, standardFilter]);

  const closeModal = () => {
    setEditingItem(null);
    setFormError(null);
    if (createModalOpen) {
      onSetCreateModalOpen(false);
    }
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName(initialCreateName);
    setFormKind('character');
    setFormRank(5);
    setFormIsStandard(false);
    setFormImage(undefined);
    setFormResetImage(false);
    setFormError(null);
    onSetCreateModalOpen(true);
  };

  const openEditModal = (item: CatalogItem) => {
    if (createModalOpen) onSetCreateModalOpen(false);
    setEditingItem(item);
    setFormName(item.name);
    setFormKind(item.kind);
    setFormRank(item.rank);
    setFormIsStandard(item.rank === 5 && Boolean(item.isStandard));
    setFormImage(item.customImage);
    setFormResetImage(false);
    setFormError(null);
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 160);
      setFormImage(dataUrl);
      setFormResetImage(false);
      setFormError(null);
    } catch {
      setFormError('Не удалось прочитать картинку. Выберите PNG, JPG или WebP.');
    }
  };

  const handleSubmitModal = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = formName.trim();
    if (!trimmed) {
      setFormError('Введите имя персонажа или название оружия.');
      return;
    }

    const effectiveStandard = formRank === 5 ? formIsStandard : false;

    if (editingItem) {
      onSaveItemEdit(editingItem.id, {
        name: trimmed,
        kind: formKind,
        rank: formRank,
        isStandard: effectiveStandard,
        customImage: formImage,
        resetImage: formResetImage,
      });
      setEditingItem(null);
      setFormError(null);
      return;
    }

    onCreateCustomItem({
      name: trimmed,
      kind: formKind,
      rank: formRank,
      ...(effectiveStandard ? { isStandard: true } : {}),
      customImage: formImage,
    });
    setFormName('');
    setFormIsStandard(false);
    setFormImage(undefined);
    setFormResetImage(false);
    setFormError(null);
    onSetCreateModalOpen(false);
  };

  const updatedLabel = catalogUpdatedAt
    ? new Date(catalogUpdatedAt).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'ещё не обновлялся';

  return (
    <div className="space-y-5">
      {/* Header bar */}
      <section className="rounded-xl bg-surface border border-line p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Каталог персонажей, оружия и иконок
          </h2>
          <p className="text-xs text-ink-muted mt-1 font-mono-nums">
            Локальная база ({catalog.length}) · обновлено: {updatedLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openCreateModal}
            className="h-10 inline-flex items-center gap-1.5 px-4 rounded-lg bg-control text-ink text-xs font-medium hover:bg-control-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Добавить своего
          </button>

          <button
            type="button"
            disabled={syncingAll}
            onClick={onSyncAllCatalog}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-lg bg-accent text-canvas text-xs font-semibold hover:bg-accent-hover disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-wait"
          >
            <RefreshCw className={`w-4 h-4 ${syncingAll ? 'animate-spin' : ''}`} />
            {syncingAll ? 'Скачивание базы и иконок...' : 'Обновить всё'}
          </button>
        </div>
      </section>

      {syncError && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-200">
          {syncError}
        </div>
      )}

      {syncMessage && !syncError && (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-200">
          {syncMessage}
        </div>
      )}

      {/* Standardized Search & Three Unified Filters */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Поиск по каталогу..."
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <RankFilterToggle value={rankFilter} onChange={setRankFilter} />
          <KindFilterToggle value={kindFilter} onChange={setKindFilter} />
          <StandardFilterToggle value={standardFilter} onChange={setStandardFilter} />
        </div>
      </div>

      {/* Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.slice(0, visibleLimit).map((item) => {
          const isIgnored = ignoredSet.has(item.id);
          const isModified =
            Boolean(iconOverrides[item.id]) || Boolean(itemOverrides[item.id]);
          const isSyncingOne = syncingItemId === item.id;

          return (
            <div
              key={item.id}
              className="rounded-xl bg-surface border border-line p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CatalogIcon item={item} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink truncate">
                    {item.name}
                  </div>
                  <ItemMetaLine
                    item={item}
                    extra={
                      <>
                        {item.isCustom && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-300">Свой</span>
                          </>
                        )}
                        {!item.isCustom && isModified && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-300">Правка</span>
                          </>
                        )}
                      </>
                    }
                  />
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Tooltip content="Редактировать">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    aria-label={`Редактировать ${item.name}`}
                    className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-control transition-colors cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </Tooltip>

                {!item.isCustom ? (
                  <>
                    <Tooltip
                      content={
                        isIgnored
                          ? 'Обновление запрещено (снимите запрет справа)'
                          : 'Обновить только эту запись из внешней базы'
                      }
                    >
                      <button
                        type="button"
                        disabled={isIgnored || syncingAll || isSyncingOne}
                        onClick={() => onSyncOneItem(item.id)}
                        aria-label={`Обновить ${item.name}`}
                        className="p-2 rounded-lg text-ink-muted hover:text-accent-hover hover:bg-control disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${isSyncingOne ? 'animate-spin text-accent-hover' : ''}`}
                        />
                      </button>
                    </Tooltip>

                    <Tooltip
                      content={
                        isIgnored
                          ? 'Запрещено для общего обновления (нажмите, чтобы разрешить)'
                          : 'Запретить перезапись при общем обновлении'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => onToggleIgnoreSync(item.id)}
                        aria-label={`Переключить игнорирование обновления для ${item.name}`}
                        className={`p-2 rounded-lg transition-colors cursor-pointer ${
                          isIgnored
                            ? 'text-accent-hover bg-amber-500/15 hover:bg-amber-500/25'
                            : 'text-ink-subtle hover:text-ink hover:bg-control'
                        }`}
                      >
                        <RefreshCwOff className="w-4 h-4" />
                      </button>
                    </Tooltip>
                  </>
                ) : (
                  <Tooltip content="Удалить свой предмет">
                    <button
                      type="button"
                      onClick={() => onDeleteCustomItem(item.id)}
                      aria-label={`Удалить ${item.name}`}
                      className="p-2 rounded-lg text-ink-subtle hover:text-rose-300 hover:bg-control transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </Tooltip>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ShowMoreButton
        remainingCount={filtered.length - visibleLimit}
        onShowMore={() => setVisibleLimit((v) => v + 120)}
        variant="standalone"
      />

      {/* Shared Create / Edit Item Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            isEditMode
              ? `Редактирование: ${editingItem.name}`
              : 'Новый персонаж или оружие'
          }
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <form
            onSubmit={handleSubmitModal}
            className="w-full max-w-md rounded-xl bg-surface border border-line shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-ink">
                {isEditMode ? 'Редактирование записи' : 'Новый персонаж или оружие'}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Закрыть"
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-control cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Live Preview Card */}
              <div
                className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-3 ${
                  formRank === 5
                    ? 'bg-amber-500/[0.08] border-accent/40'
                    : 'bg-purple-500/[0.08] border-purple-400/35'
                }`}
              >
                <CatalogIcon
                  item={{
                    name: formName.trim() || editingItem?.name || '?',
                    kind: formKind,
                    rank: formRank,
                    icon: editingItem?.icon,
                    customImage: formResetImage ? undefined : formImage,
                  }}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-sm font-medium truncate ${
                      formRank === 5 ? 'text-accent-text' : 'text-rarity-4-text'
                    }`}
                  >
                    {formName.trim() || editingItem?.name || 'Новая запись'}
                  </div>
                  <ItemMetaLine
                    item={{
                      rank: formRank,
                      kind: formKind,
                      isStandard: formRank === 5 ? formIsStandard : false,
                    }}
                  />
                </div>
              </div>

              {/* Image Upload */}
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-ink-muted">
                  {isEditMode ? 'Картинка' : 'Картинка (необязательно)'}
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-canvas border border-line text-xs font-medium text-ink-soft hover:border-line-strong cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-accent-hover" />
                    <span>Загрузить свою</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageFile}
                      className="hidden"
                    />
                  </label>
                  {((isEditMode &&
                    (formImage || iconOverrides[editingItem.id]) &&
                    !formResetImage) ||
                    (!isEditMode && Boolean(formImage))) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormImage(undefined);
                        setFormResetImage(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-canvas border border-line text-xs text-ink-muted hover:text-accent-hover cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isEditMode ? 'Сбросить картинку' : 'Убрать картинку'}
                    </button>
                  )}
                </div>
              </div>

              {/* Name */}
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-ink-muted">Название</span>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Например: Коломбина"
                  autoFocus={!isEditMode}
                  className="w-full h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent/70"
                />
              </label>

              {/* Kind & Rank */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-ink-muted">Тип</span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-canvas border border-line">
                    <button
                      type="button"
                      onClick={() => setFormKind('character')}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formKind === 'character'
                          ? 'bg-control text-ink'
                          : 'text-ink-muted'
                      }`}
                    >
                      Персонаж
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormKind('weapon')}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formKind === 'weapon'
                          ? 'bg-control text-ink'
                          : 'text-ink-muted'
                      }`}
                    >
                      Оружие
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-ink-muted">Редкость</span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-canvas border border-line">
                    <button
                      type="button"
                      onClick={() => setFormRank(5)}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formRank === 5 ? 'bg-control text-accent-hover' : 'text-ink-muted'
                      }`}
                    >
                      5★
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormRank(4)}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formRank === 4 ? 'bg-control text-rarity-4' : 'text-ink-muted'
                      }`}
                    >
                      4★
                    </button>
                  </div>
                </div>
              </div>

              {formRank === 5 && (
                <div className="flex items-center justify-between gap-4 rounded-lg bg-canvas border border-line px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-ink">
                      Стандартный предмет (5★)
                    </div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Учитывается как проигрыш в ивентовых баннерах
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={formIsStandard}
                    onChange={setFormIsStandard}
                    ariaLabel="Стандартный предмет 5★"
                  />
                </div>
              )}

              {formError && <p className="text-xs text-rose-300">{formError}</p>}
            </div>

            <div className="px-5 py-3.5 border-t border-line bg-surface-sub flex items-center justify-between gap-2">
              {isEditMode && editingItem.isCustom ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCustomItem(editingItem.id);
                    closeModal();
                  }}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-rose-300 hover:bg-control cursor-pointer"
                >
                  Удалить
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-control text-ink-soft hover:bg-control-hover cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-accent text-canvas hover:bg-accent-hover cursor-pointer"
                >
                  {isEditMode ? 'Сохранить' : 'Сохранить в каталог'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
