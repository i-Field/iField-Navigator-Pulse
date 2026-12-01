import { useState } from 'react';
import { ShieldCheck, Star, X } from 'lucide-react';
import { TelegramUserContext } from '../types/navigation';
import { startStarsProCheckout } from '../utils/telegramWebApp';

interface ProModalProps {
  tgContext: TelegramUserContext;
  workerApiUrl: string;
  onUnlockedPro: () => void;
  onClose: () => void;
}

export function ProModal({
  tgContext,
  workerApiUrl,
  onUnlockedPro,
  onClose,
}: ProModalProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleBuyWithStars = async () => {
    if (!tgContext.isTelegram || !tgContext.initData) {
      setStatusMsg(
        'Оплата звёздами (Telegram Stars XTR) доступна при запуске Mini App внутри Telegram.'
      );
      return;
    }
    if (!workerApiUrl) {
      setStatusMsg(
        'Укажите VITE_WORKER_API_URL в переменных окружения Cloudflare Pages для создания счёта Stars.'
      );
      return;
    }

    setLoading(true);
    setStatusMsg(null);
    try {
      const result = await startStarsProCheckout(workerApiUrl, tgContext.initData);
      if (result === 'paid') {
        setStatusMsg('Оплата Stars подтверждена. Pro-доступ активирован.');
        onUnlockedPro();
      } else if (result === 'cancelled') {
        setStatusMsg('Оплата отменена пользователем.');
      } else if (result === 'pending') {
        setStatusMsg('Платёж обрабатывается Telegram.');
      } else {
        setStatusMsg('Не удалось открыть счёт Telegram Stars. Проверьте настройки воркера.');
      }
    } catch {
      setStatusMsg('Ошибка связи с сервером оплаты.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-emerald-900/70 bg-[#0B110D] text-slate-100 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
            <Star className="w-4 h-4 text-amber-400" />
            <span>iField Navigator Pulse Pro (Stars XTR)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="text-xs text-slate-300 space-y-2 leading-relaxed">
          <p>
            Цифровой доступ Pro на 30 дней: безлимитный экспорт телеметрии GPX/CSV, расширенный журнал неровностей и облачная синхронизация маршрутов через Cloudflare Worker.
          </p>
          <div className="rounded-lg border border-emerald-950 bg-[#080D0A] p-3 space-y-1.5 text-[11px] text-slate-400">
            <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Условия Telegram Stars (XTR):</span>
            </div>
            <p>• Оплата цифрового доступа принимается только в Telegram Stars (XTR).</p>
            <p>• Поддержка и возвраты: команда <span className="font-mono text-slate-200">/paysupport</span> в боте или <span className="font-mono text-slate-200">@ifield_lab</span>.</p>
            <p>• Полные условия использования: команда <span className="font-mono text-slate-200">/terms</span> до оплаты.</p>
          </div>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-300">
            {statusMsg}
          </div>
        )}

        <div className="flex items-center gap-2">
          {tgContext.isPro ? (
            <div className="w-full py-2.5 px-4 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-center text-xs font-semibold text-emerald-300">
              Pro-доступ активен
            </div>
          ) : (
            <button
              type="button"
              onClick={handleBuyWithStars}
              disabled={loading}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 disabled:opacity-50 transition-colors"
            >
              <Star className="w-4 h-4" />
              <span>{loading ? 'Создание счёта...' : 'Активировать за 100 Stars'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
