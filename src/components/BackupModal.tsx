import { useRef, useState } from 'react';
import { Download, Trash2, Upload, X } from 'lucide-react';

interface BackupModalProps {
  open: boolean;
  ownedIds: number[];
  totalRecipes: number;
  onImport: (ids: number[]) => void;
  onResetAll: () => void;
  onClose: () => void;
}

export function BackupModal({
  open,
  ownedIds,
  totalRecipes,
  onImport,
  onResetAll,
  onClose,
}: BackupModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  const handleDownload = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      ownedIds,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `genshin-recipes-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ type: 'ok', text: `Сохранено отметок: ${ownedIds.length}` });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { ownedIds?: unknown } | unknown[];
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray(parsed.ownedIds)
          ? parsed.ownedIds
          : null;

      if (!rawList) {
        setFeedback({ type: 'err', text: 'Неподходящий формат файла.' });
        return;
      }

      const validIds = rawList
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0);

      onImport(validIds);
      setFeedback({ type: 'ok', text: `Загружено отметок: ${validIds.length}` });
      setConfirmReset(false);
    } catch {
      setFeedback({ type: 'err', text: 'Не удалось прочитать файл резервной копии.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
    >
      <div
        className="w-full max-w-md rounded-xl bg-[#121927] border border-[#1E293B] p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="backup-modal-title" className="text-lg font-semibold text-[#F1F5F9]">
              Резервная копия списка
            </h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Сейчас отмечено <span className="font-mono-nums text-[#F1F5F9]">{ownedIds.length}</span>{' '}
              из <span className="font-mono-nums text-[#F1F5F9]">{totalRecipes}</span> рецептов.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1E293B] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-[#94A3B8] leading-relaxed">
          Отметки сохраняются автоматически в памяти браузера. Вы можете скачать файл копии на
          компьютер, чтобы не потерять прогресс при очистке браузера или перенести на другое
          устройство.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleDownload}
            className="py-2.5 px-4 rounded-lg bg-amber-400 text-[#0B101B] font-medium text-sm hover:bg-amber-300 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Скачать файл
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="py-2.5 px-4 rounded-lg bg-[#1E293B] text-[#F1F5F9] font-medium text-sm hover:bg-[#28364C] transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Загрузить файл
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {feedback && (
          <p
            className={`text-sm ${
              feedback.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {feedback.text}
          </p>
        )}

        <div className="pt-4 border-t border-[#1E293B]">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              disabled={ownedIds.length === 0}
              className="text-sm text-rose-300 hover:text-rose-200 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-2 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Сбросить все отметки
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-rose-200">Точно очистить все {ownedIds.length} отметок?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1E293B] text-[#E2E8F0] hover:bg-[#2A3950]"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetAll();
                    setConfirmReset(false);
                    setFeedback({ type: 'ok', text: 'Все отметки сброшены.' });
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-500"
                >
                  Да, сбросить
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
