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
  KindFilterToggle,
  RankFilterToggle,
  SearchInput,
} from './CatalogFilterControls';
import { CatalogIcon } from './CatalogIcon';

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

  // Shared Create / Edit modal state
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [formName, setFormName] = useState(() => initialCreateName);
  const [formKind, setFormKind] = useState<ItemKind>('character');
  const [formRank, setFormRank] = useState<ItemRank>(5);
  const [formImage, setFormImage] = useState<string | undefined>(undefined);
  const [formResetImage, setFormResetImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isModalOpen = editingItem !== null || createModalOpen;
  const isEditMode = editingItem !== null;

  useEffect(() => {
    if (!createModalOpen) return;
    setEditingItem(null);
    setFormName(initialCreateName);
    setFormKind('character');
    setFormRank(5);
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
      if (!q) return true;
      return (
        normalizeNameKey(item.name).includes(q) ||
        Boolean(item.route && normalizeNameKey(item.route).includes(q)) ||
        Boolean(item.aliases?.some((a) => normalizeNameKey(a).includes(q)))
      );
    });
  }, [catalog, search, rankFilter, kindFilter]);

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

    if (editingItem) {
      onSaveItemEdit(editingItem.id, {
        name: trimmed,
        kind: formKind,
        rank: formRank,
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
      customImage: formImage,
    });
    setFormName('');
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
      <section className="rounded-xl bg-[#121927] border border-[#1E293B] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            Каталог персонажей, оружия и иконок
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1 font-mono-nums">
            Локальная база ({catalog.length}) · обновлено: {updatedLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openCreateModal}
            className="h-10 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#1E293B] text-[#F1F5F9] text-xs font-medium hover:bg-[#2A3950] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Добавить своего
          </button>

          <button
            type="button"
            disabled={syncingAll}
            onClick={onSyncAllCatalog}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-lg bg-amber-400 text-[#0B101B] text-xs font-semibold hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-wait"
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

      {/* Standardized Search & Two Unified Filters */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Поиск по каталогу..."
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <RankFilterToggle value={rankFilter} onChange={setRankFilter} />
          <KindFilterToggle value={kindFilter} onChange={setKindFilter} />
        </div>
      </div>

      {/* Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.slice(0, 120).map((item) => {
          const isIgnored = ignoredSet.has(item.id);
          const isModified =
            Boolean(iconOverrides[item.id]) || Boolean(itemOverrides[item.id]);
          const isSyncingOne = syncingItemId === item.id;

          return (
            <div
              key={item.id}
              className="rounded-xl bg-[#121927] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CatalogIcon item={item} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F1F5F9] truncate">
                    {item.name}
                  </div>
                  <div className="text-xs text-[#94A3B8] flex items-center gap-1.5 flex-wrap">
                    <span className={item.rank === 5 ? 'text-amber-300' : 'text-purple-300'}>
                      {item.rank}★
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.kind === 'character' ? 'Персонаж' : 'Оружие'}</span>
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
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditModal(item)}
                  title="Редактировать"
                  aria-label={`Редактировать ${item.name}`}
                  className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] transition-colors cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>

                {!item.isCustom ? (
                  <>
                    <button
                      type="button"
                      disabled={isIgnored || syncingAll || isSyncingOne}
                      onClick={() => onSyncOneItem(item.id)}
                      title={
                        isIgnored
                          ? 'Обновление запрещено (снимите запрет справа)'
                          : 'Обновить только эту запись из внешней базы'
                      }
                      aria-label={`Обновить ${item.name}`}
                      className="p-2 rounded-lg text-[#94A3B8] hover:text-amber-300 hover:bg-[#1E293B] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${isSyncingOne ? 'animate-spin text-amber-300' : ''}`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleIgnoreSync(item.id)}
                      title={
                        isIgnored
                          ? 'Запрещено для общего обновления (нажмите, чтобы разрешить)'
                          : 'Запретить перезапись при общем обновлении'
                      }
                      aria-label={`Переключить игнорирование обновления для ${item.name}`}
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        isIgnored
                          ? 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25'
                          : 'text-[#64748B] hover:text-[#F1F5F9] hover:bg-[#1E293B]'
                      }`}
                    >
                      <RefreshCwOff className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onDeleteCustomItem(item.id)}
                    title="Удалить свой предмет"
                    aria-label={`Удалить ${item.name}`}
                    className="p-2 rounded-lg text-[#64748B] hover:text-rose-300 hover:bg-[#1E293B] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length > 120 && (
        <p className="text-xs text-[#94A3B8] text-center">
          Показаны первые 120 записей. Уточните поиск или фильтры, чтобы увидеть остальные.
        </p>
      )}

      {/* Shared Create / Edit Item Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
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
            className="w-full max-w-md rounded-xl bg-[#121927] border border-[#1E293B] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-[#F1F5F9]">
                {isEditMode ? 'Редактирование записи' : 'Новый персонаж или оружие'}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Закрыть"
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Live Preview Card */}
              <div
                className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-3 ${
                  formRank === 5
                    ? 'bg-amber-500/[0.08] border-amber-400/40'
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
                      formRank === 5 ? 'text-amber-200' : 'text-purple-100'
                    }`}
                  >
                    {formName.trim() || editingItem?.name || 'Новая запись'}
                  </div>
                  <div className="text-xs text-[#94A3B8]">
                    {formRank}★ · {formKind === 'character' ? 'Персонаж' : 'Оружие'}
                  </div>
                </div>
              </div>

              {/* Image Upload */}
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#94A3B8]">
                  {isEditMode ? 'Картинка' : 'Картинка (необязательно)'}
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B101B] border border-[#1E293B] text-xs font-medium text-[#E2E8F0] hover:border-[#334155] cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-amber-300" />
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
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B101B] border border-[#1E293B] text-xs text-[#94A3B8] hover:text-amber-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isEditMode ? 'Сбросить картинку' : 'Убрать картинку'}
                    </button>
                  )}
                </div>
              </div>

              {/* Name */}
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#94A3B8]">Название</span>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Например: Коломбина"
                  autoFocus={!isEditMode}
                  className="w-full h-10 px-3 rounded-lg bg-[#0B101B] border border-[#1E293B] text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-amber-400/70"
                />
              </label>

              {/* Kind & Rank */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#94A3B8]">Тип</span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B101B] border border-[#1E293B]">
                    <button
                      type="button"
                      onClick={() => setFormKind('character')}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formKind === 'character'
                          ? 'bg-[#1E293B] text-[#F1F5F9]'
                          : 'text-[#94A3B8]'
                      }`}
                    >
                      Персонаж
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormKind('weapon')}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formKind === 'weapon'
                          ? 'bg-[#1E293B] text-[#F1F5F9]'
                          : 'text-[#94A3B8]'
                      }`}
                    >
                      Оружие
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#94A3B8]">Редкость</span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B101B] border border-[#1E293B]">
                    <button
                      type="button"
                      onClick={() => setFormRank(5)}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formRank === 5 ? 'bg-[#1E293B] text-amber-300' : 'text-[#94A3B8]'
                      }`}
                    >
                      5★
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormRank(4)}
                      className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                        formRank === 4 ? 'bg-[#1E293B] text-purple-300' : 'text-[#94A3B8]'
                      }`}
                    >
                      4★
                    </button>
                  </div>
                </div>
              </div>

              {formError && <p className="text-xs text-rose-300">{formError}</p>}
            </div>

            <div className="px-5 py-3.5 border-t border-[#1E293B] bg-[#0E1522] flex items-center justify-between gap-2">
              {isEditMode && editingItem.isCustom ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCustomItem(editingItem.id);
                    closeModal();
                  }}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-rose-300 hover:bg-[#1E293B] cursor-pointer"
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
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1E293B] text-[#E2E8F0] hover:bg-[#2A3950] cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-400 text-[#0B101B] hover:bg-amber-300 cursor-pointer"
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
