import { TelegramUserContext } from '../types/navigation';

interface TelegramWebAppApi {
  initData: string;
  initDataUnsafe?: {
    user?: {
      id: number;
      username?: string;
      first_name?: string;
    };
  };
  ready: () => void;
  expand: () => void;
  openInvoice: (
    url: string,
    callback?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void
  ) => void;
  openTelegramLink?: (url: string) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppApi;
    };
  }
}

export function initTelegramMiniApp(): TelegramUserContext {
  if (typeof window === 'undefined' || !window.Telegram?.WebApp) {
    return { isTelegram: false, isPro: false };
  }

  const tg = window.Telegram.WebApp;
  const hasInitData = Boolean(tg.initData && tg.initData.length > 0);
  if (!hasInitData && !tg.initDataUnsafe?.user) {
    return { isTelegram: false, isPro: false };
  }

  try {
    tg.ready();
    tg.expand();
  } catch {
    // Ignore outside Telegram
  }

  return {
    isTelegram: true,
    userId: tg.initDataUnsafe?.user?.id,
    username: tg.initDataUnsafe?.user?.username,
    firstName: tg.initDataUnsafe?.user?.first_name,
    initData: tg.initData,
    isPro: false,
  };
}

export async function fetchTelegramEntitlement(
  apiBaseUrl: string,
  initData: string
): Promise<boolean> {
  if (!apiBaseUrl || !initData) return false;
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/api/entitlement`, {
      method: 'GET',
      headers: {
        'X-Telegram-Init-Data': initData,
      },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { isPro?: boolean };
    return Boolean(data.isPro);
  } catch {
    return false;
  }
}

export async function startStarsProCheckout(
  apiBaseUrl: string,
  initData: string
): Promise<'paid' | 'cancelled' | 'failed' | 'pending' | 'unavailable'> {
  const tg = window.Telegram?.WebApp;
  if (!tg || !initData || !apiBaseUrl) {
    return 'unavailable';
  }

  const res = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/api/create-invoice`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': initData,
    },
    body: JSON.stringify({ sku: 'pro_navigator_30d' }),
  });

  if (!res.ok) {
    return 'failed';
  }

  const json = (await res.json()) as { invoiceUrl?: string };
  if (!json.invoiceUrl) {
    return 'failed';
  }

  return new Promise((resolve) => {
    tg.openInvoice(json.invoiceUrl!, (status) => {
      resolve(status);
    });
  });
}
