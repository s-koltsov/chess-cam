import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'card' | 'button';
}

export function PWAInstallButton({ variant = 'button' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isMobile, install } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  // Never show once running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  // Show when browser fires beforeinstallprompt, on iOS Safari, or on mobile browsers as manual fallback
  if (!isInstallable && !isIOS && !isMobile) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') {
        return;
      }
    }
    setShowInstructions(true);
  };

  return (
    <>
      {variant === 'card' ? (
        <div className="flex flex-col gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-stone-900">Установить на телефон</p>
              <p className="text-xs leading-relaxed text-stone-600">
                Запускайте ШахКамеру с главного экрана без адресной строки браузера.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            data-testid="pwa-install-btn"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-stone-50 px-4 py-2 text-sm font-medium text-stone-900 transition-colors hover:bg-stone-100 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-4 w-4 text-emerald-800" aria-hidden="true" />
            Установить
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          data-testid="pwa-install-btn"
          className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-50 whitespace-nowrap cursor-pointer"
        >
          <Download className="h-4 w-4 text-emerald-800" aria-hidden="true" />
          На экран телефона
        </button>
      )}

      {showInstructions && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-dialog-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800">
                  {isIOS ? <Share className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                </div>
                <h2 id="pwa-install-dialog-title" className="font-display text-lg font-bold text-stone-950">
                  Установка веб-приложения
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                aria-label="Закрыть подсказку по установке"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-stone-700">
                <li>1. Нажмите кнопку <strong>«Поделиться»</strong> на панели Safari внизу экрана.</li>
                <li>2. Пролистайте меню и выберите <strong>«На экран «Домой»»</strong>.</li>
                <li>3. Нажмите <strong>«Добавить»</strong> в правом верхнем углу.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-stone-700">
                <li>1. Откройте сайт в браузере <strong>Chrome</strong> или <strong>Edge</strong> (не во встроенном браузере мессенджера).</li>
                <li>2. Нажмите меню браузера <strong>⋮</strong> в правом верхнем углу.</li>
                <li>3. Выберите <strong>«Установить приложение»</strong> или <strong>«Добавить на гл. экран»</strong>.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowInstructions(false)}
              className="mt-6 min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#166534] cursor-pointer"
            >
              Понятно
            </button>
          </div>
        </div>
      )}
    </>
  );
}
