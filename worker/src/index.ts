interface D1Result {
  meta: { changes?: number };
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export interface Env {
  DB?: D1Database;
  ASSETS: Fetcher;
  BOT_TOKEN: string;
  TELEGRAM_ADMIN_ID?: string;
  WEBHOOK_SECRET?: string;
  SUPPORT_CONTACT: string;
  PRO_PRICE_STARS: string;
  MINI_APP_URL?: string;
}

interface TelegramUpdate {
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number };
    text?: string;
    successful_payment?: {
      currency: string;
      total_amount: number;
      invoice_payload: string;
      telegram_payment_charge_id: string;
      provider_payment_charge_id?: string;
    };
  };
  pre_checkout_query?: {
    id: string;
    from: { id: number; username?: string };
    currency: string;
    total_amount: number;
    invoice_payload: string;
  };
}

const PRO_SKU = 'pro_navigator_30d';
const PRO_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

let memorySetupSignature = '';
let lastWebhookSetupStatus: { ok: boolean; error?: string; webhookUrl?: string } = {
  ok: false,
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const appOrigin = (env.MINI_APP_URL && env.MINI_APP_URL.trim()) || url.origin;
    const corsHeaders = buildCorsHeaders(request.headers.get('Origin') || '', appOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Auto-setup D1 schema + Telegram Webhook/Commands/Menu using ONLY BOT_TOKEN (+ optional TELEGRAM_ADMIN_ID)
    if (env.BOT_TOKEN) {
      ctx.waitUntil(ensureTelegramSetup(appOrigin, env));
    }

    if (url.pathname === '/health') {
      if (env.BOT_TOKEN) {
        await ensureTelegramSetup(appOrigin, env);
      }
      return json(
        {
          ok: true,
          service: 'ifield-navigator-pulse',
          appOrigin,
          hasBotToken: Boolean(env.BOT_TOKEN),
          hasAdminId: Boolean(env.TELEGRAM_ADMIN_ID),
          hasDb: Boolean(env.DB),
          webhook: lastWebhookSetupStatus,
        },
        200,
        corsHeaders
      );
    }

    // 1. Telegram Bot Webhook (verified automatically via token derived from BOT_TOKEN + TELEGRAM_ADMIN_ID)
    if (url.pathname === '/telegram/webhook' && request.method === 'POST') {
      if (!env.BOT_TOKEN) {
        return new Response('BOT_TOKEN is missing', { status: 500 });
      }
      const expectedSecret = await getWebhookSecret(env);
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
      if (secret !== expectedSecret) {
        return new Response('Unauthorized', { status: 401 });
      }
      const update = (await request.json()) as TelegramUpdate;
      await handleTelegramUpdate(update, appOrigin, env);
      return new Response('OK', { status: 200 });
    }

    // 2. Mini App: Check Pro Entitlement
    if (url.pathname === '/api/entitlement' && request.method === 'GET') {
      if (!env.BOT_TOKEN) {
        return json({ error: 'BOT_TOKEN not configured' }, 500, corsHeaders);
      }
      const initData = request.headers.get('X-Telegram-Init-Data') || '';
      const user = await verifyTelegramInitData(initData, env.BOT_TOKEN);
      if (!user) {
        return json({ error: 'Invalid Telegram initData' }, 401, corsHeaders);
      }

      if (!env.DB) {
        return json({ isPro: false, expiresAt: 0 }, 200, corsHeaders);
      }

      await ensureSchema(env.DB);
      const row = await env.DB.prepare(
        'SELECT pro_expires_at FROM users WHERE telegram_user_id = ?'
      )
        .bind(user.id)
        .first<{ pro_expires_at: number }>();

      const now = Date.now();
      const expiresAt = row?.pro_expires_at ?? 0;
      return json({ isPro: expiresAt > now, expiresAt }, 200, corsHeaders);
    }

    // 3. Mini App: Create Telegram Stars (XTR) Invoice Link
    if (url.pathname === '/api/create-invoice' && request.method === 'POST') {
      if (!env.BOT_TOKEN) {
        return json({ error: 'BOT_TOKEN not configured' }, 500, corsHeaders);
      }
      const initData = request.headers.get('X-Telegram-Init-Data') || '';
      const user = await verifyTelegramInitData(initData, env.BOT_TOKEN);
      if (!user) {
        return json({ error: 'Invalid Telegram initData' }, 401, corsHeaders);
      }

      const priceStars = Math.max(1, parseInt(env.PRO_PRICE_STARS || '100', 10));
      const payload = JSON.stringify({ sku: PRO_SKU, uid: user.id, ts: Date.now() });

      const tgRes = await callTelegramApi<{ ok: boolean; result?: string; description?: string }>(
        env.BOT_TOKEN,
        'createInvoiceLink',
        {
          title: 'iField Navigator Pulse Pro (30 дней)',
          description:
            'Цифровой Pro-доступ: безлимитный экспорт GPX/CSV, расширенный журнал неровностей и синхронизация маршрутов.',
          payload,
          provider_token: '', // MUST be empty string for Telegram Stars (XTR)
          currency: 'XTR',
          prices: [{ label: 'Pro-подписка 30 дней', amount: priceStars }],
        }
      );

      if (!tgRes.ok || !tgRes.result) {
        return json({ error: tgRes.description || 'Failed to create invoice' }, 502, corsHeaders);
      }

      return json({ invoiceUrl: tgRes.result }, 200, corsHeaders);
    }

    // 4. Serve built React/Vite frontend static assets from ./dist
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return json({ error: 'Not found' }, 404, corsHeaders);
  },
};

async function getWebhookSecret(env: Env): Promise<string> {
  if (env.WEBHOOK_SECRET && env.WEBHOOK_SECRET.trim().length > 0) {
    return env.WEBHOOK_SECRET.trim();
  }
  const raw = `ifield-wh:${env.BOT_TOKEN}:${env.TELEGRAM_ADMIN_ID || ''}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 48);
}

async function ensureSchema(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS users (
        telegram_user_id INTEGER PRIMARY KEY,
        username TEXT,
        pro_expires_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS star_payments (
        telegram_payment_charge_id TEXT PRIMARY KEY,
        telegram_user_id INTEGER NOT NULL,
        payload TEXT NOT NULL,
        total_amount INTEGER NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'paid',
        created_at INTEGER NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS bot_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`
    )
    .run();
}

async function ensureTelegramSetup(appOrigin: string, env: Env): Promise<void> {
  try {
    const webhookUrl = `${appOrigin}/telegram/webhook`;
    const secretToken = await getWebhookSecret(env);
    const signature = `${webhookUrl}|${secretToken.slice(0, 10)}`;

    if (memorySetupSignature === signature && lastWebhookSetupStatus.ok) {
      return;
    }

    if (env.DB) {
      await ensureSchema(env.DB);
      const existing = await env.DB.prepare(
        "SELECT value FROM bot_config WHERE key = 'webhook_sig'"
      ).first<{ value: string }>();

      if (existing?.value === signature) {
        memorySetupSignature = signature;
        lastWebhookSetupStatus = { ok: true, webhookUrl };
        return;
      }
    }

    const whRes = await callTelegramApi<{ ok: boolean; description?: string }>(
      env.BOT_TOKEN,
      'setWebhook',
      {
        url: webhookUrl,
        secret_token: secretToken,
        allowed_updates: ['message', 'pre_checkout_query'],
      }
    );

    if (!whRes.ok) {
      lastWebhookSetupStatus = {
        ok: false,
        webhookUrl,
        error: whRes.description || 'setWebhook failed',
      };
      return;
    }

    await callTelegramApi(env.BOT_TOKEN, 'setMyCommands', {
      commands: [
        { command: 'start', description: 'Открыть iField Navigator Pulse' },
        { command: 'buy', description: 'Оформить Pro за Telegram Stars' },
        { command: 'status', description: 'Проверить статус подписки' },
        { command: 'terms', description: 'Условия использования' },
        { command: 'paysupport', description: 'Поддержка по платежам и возвратам' },
      ],
    });

    await callTelegramApi(env.BOT_TOKEN, 'setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'Навигатор',
        web_app: { url: appOrigin },
      },
    });

    if (env.DB) {
      await env.DB.prepare(
        `INSERT INTO bot_config (key, value) VALUES ('webhook_sig', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
        .bind(signature)
        .run();
    }

    memorySetupSignature = signature;
    lastWebhookSetupStatus = { ok: true, webhookUrl };
  } catch (err) {
    lastWebhookSetupStatus = {
      ok: false,
      error: err instanceof Error ? err.message : 'Setup error',
    };
  }
}

async function handleTelegramUpdate(
  update: TelegramUpdate,
  appOrigin: string,
  env: Env
): Promise<void> {
  // Mandatory: answer pre_checkout_query within 10 seconds
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const expectedAmount = Math.max(1, parseInt(env.PRO_PRICE_STARS || '100', 10));
    const valid = q.currency === 'XTR' && q.total_amount === expectedAmount;

    await callTelegramApi(env.BOT_TOKEN, 'answerPreCheckoutQuery', {
      pre_checkout_query_id: q.id,
      ok: valid,
      error_message: valid
        ? undefined
        : 'Сумма или валюта платежа не совпадает с актуальным тарифом.',
    });
    return;
  }

  const msg = update.message;
  if (!msg) return;

  if (env.DB) {
    await ensureSchema(env.DB);
  }

  // Handle Successful Telegram Stars Payment (Idempotent via D1 PRIMARY KEY)
  if (msg.successful_payment && msg.from) {
    const pay = msg.successful_payment;
    const now = Date.now();

    let isNewPayment = true;
    if (env.DB) {
      const insertRes = await env.DB.prepare(
        `INSERT OR IGNORE INTO star_payments
         (telegram_payment_charge_id, telegram_user_id, payload, total_amount, currency, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'paid', ?)`
      )
        .bind(
          pay.telegram_payment_charge_id,
          msg.from.id,
          pay.invoice_payload,
          pay.total_amount,
          pay.currency,
          now
        )
        .run();

      isNewPayment = (insertRes.meta.changes ?? 0) > 0;
      if (isNewPayment) {
        const existing = await env.DB.prepare(
          'SELECT pro_expires_at FROM users WHERE telegram_user_id = ?'
        )
          .bind(msg.from.id)
          .first<{ pro_expires_at: number }>();

        const baseTime = Math.max(now, existing?.pro_expires_at ?? 0);
        const nextExpiry = baseTime + PRO_DURATION_MS;

        await env.DB.prepare(
          `INSERT INTO users (telegram_user_id, username, pro_expires_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(telegram_user_id) DO UPDATE SET
             username = excluded.username,
             pro_expires_at = excluded.pro_expires_at,
             updated_at = excluded.updated_at`
        )
          .bind(msg.from.id, msg.from.username || '', nextExpiry, now)
          .run();
      }
    }

    if (isNewPayment) {
      await sendMessage(
        env.BOT_TOKEN,
        msg.chat.id,
        `Оплата получена (${pay.total_amount} XTR). Pro-доступ активирован на 30 дней.\n\nID транзакции: ${pay.telegram_payment_charge_id}\nПо вопросам возврата и поддержки используйте /paysupport.`
      );
    }
    return;
  }

  const text = (msg.text || '').trim();
  const cmd = text.split(' ')[0].toLowerCase();

  if (cmd === '/start') {
    await callTelegramApi(env.BOT_TOKEN, 'sendMessage', {
      chat_id: msg.chat.id,
      text:
        'iField Navigator Pulse — тактический навигатор, детектор неровностей, телеметрия и режим без GPS (INS).\n\nКоманды:\n/buy — Pro-доступ за Telegram Stars\n/status — статус подписки\n/terms — условия использования\n/paysupport — поддержка по платежам',
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: 'Открыть iField Navigator Pulse',
              web_app: { url: appOrigin },
            },
          ],
        ],
      },
    });
    return;
  }

  if (cmd === '/terms') {
    await sendMessage(
      env.BOT_TOKEN,
      msg.chat.id,
      `Условия использования iField Navigator Pulse (Digital Goods Terms):\n\n1. Цифровой доступ Pro предоставляется сроком на 30 дней и оплачивается исключительно в Telegram Stars (XTR).\n2. Приобретённые Stars и цифровой доступ не подлежат обналичиванию или перепродаже третьим лицам.\n3. Приложение использует открытые картографические и телеметрические данные; запрещено использование в противоправных целях.\n4. По вопросам возврата средств обращайтесь через /paysupport или ${env.SUPPORT_CONTACT}.`
    );
    return;
  }

  if (cmd === '/paysupport') {
    await sendMessage(
      env.BOT_TOKEN,
      msg.chat.id,
      `Поддержка по платежам и возвратам (Telegram Stars):\n\nЕсли цифровой доступ не активировался после списания Stars или произошла ошибка, напишите ${env.SUPPORT_CONTACT} и укажите ваш Telegram ID (${msg.from?.id ?? ''}) и ID транзакции (charge_id) из чека.\n\nВозврат средств при обоснованном обращении выполняется без комиссии через официальный механизм Telegram refundStarPayment.`
    );
    return;
  }

  if (cmd === '/status' && msg.from) {
    if (!env.DB) {
      await sendMessage(
        env.BOT_TOKEN,
        msg.chat.id,
        'База D1 ещё не подключена к Worker (привяжите D1 в Cloudflare с именем DB).'
      );
      return;
    }

    const row = await env.DB.prepare(
      'SELECT pro_expires_at FROM users WHERE telegram_user_id = ?'
    )
      .bind(msg.from.id)
      .first<{ pro_expires_at: number }>();

    if (row && row.pro_expires_at > Date.now()) {
      const dateStr = new Date(row.pro_expires_at).toLocaleDateString('ru-RU');
      await sendMessage(env.BOT_TOKEN, msg.chat.id, `Статус Pro: активен до ${dateStr}.`);
    } else {
      await sendMessage(
        env.BOT_TOKEN,
        msg.chat.id,
        'Статус Pro: не активен. Используйте /buy для оформления за Telegram Stars.'
      );
    }
    return;
  }

  if (cmd === '/buy' && msg.from) {
    const priceStars = Math.max(1, parseInt(env.PRO_PRICE_STARS || '100', 10));
    await callTelegramApi(env.BOT_TOKEN, 'sendInvoice', {
      chat_id: msg.chat.id,
      title: 'iField Navigator Pulse Pro (30 дней)',
      description:
        'Перед покупкой ознакомьтесь с /terms. Цифровой Pro-доступ: безлимитный экспорт GPX/CSV и облачная синхронизация.',
      payload: JSON.stringify({ sku: PRO_SKU, uid: msg.from.id, ts: Date.now() }),
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: 'Pro-доступ 30 дней', amount: priceStars }],
    });
    return;
  }

  // Admin-only refund helper: /refund <telegram_payment_charge_id> <user_id>
  if (
    cmd === '/refund' &&
    msg.from &&
    env.TELEGRAM_ADMIN_ID &&
    String(msg.from.id) === String(env.TELEGRAM_ADMIN_ID)
  ) {
    const parts = text.split(/\s+/);
    const chargeId = parts[1];
    const targetUserId = parseInt(parts[2] || '', 10);
    if (!chargeId || !Number.isFinite(targetUserId)) {
      await sendMessage(
        env.BOT_TOKEN,
        msg.chat.id,
        'Формат: /refund <telegram_payment_charge_id> <user_id>'
      );
      return;
    }

    const res = await callTelegramApi<{ ok: boolean; description?: string }>(
      env.BOT_TOKEN,
      'refundStarPayment',
      {
        user_id: targetUserId,
        telegram_payment_charge_id: chargeId,
      }
    );

    if (res.ok) {
      if (env.DB) {
        await env.DB.prepare(
          "UPDATE star_payments SET status = 'refunded' WHERE telegram_payment_charge_id = ?"
        )
          .bind(chargeId)
          .run();
        await env.DB.prepare('UPDATE users SET pro_expires_at = 0 WHERE telegram_user_id = ?')
          .bind(targetUserId)
          .run();
      }
      await sendMessage(env.BOT_TOKEN, msg.chat.id, `Возврат выполнен: ${chargeId}`);
    } else {
      await sendMessage(
        env.BOT_TOKEN,
        msg.chat.id,
        `Ошибка возврата: ${res.description || 'unknown'}`
      );
    }
  }
}

async function verifyTelegramInitData(
  initData: string,
  botToken: string
): Promise<{ id: number; username?: string } | null> {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const authDate = parseInt(params.get('auth_date') || '0', 10);
  if (!authDate || Math.floor(Date.now() / 1000) - authDate > 86400) {
    return null;
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') pairs.push(`${key}=${value}`);
  });
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const enc = new TextEncoder();
  const secretKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretBytes = await crypto.subtle.sign('HMAC', secretKey, enc.encode(botToken));

  const hmacKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBytes = await crypto.subtle.sign('HMAC', hmacKey, enc.encode(dataCheckString));
  const computedHex = Array.from(new Uint8Array(sigBytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (computedHex !== hash) return null;

  const userRaw = params.get('user');
  if (!userRaw) return null;
  return JSON.parse(userRaw) as { id: number; username?: string };
}

async function callTelegramApi<T = Record<string, unknown>>(
  botToken: string,
  method: string,
  body: Record<string, unknown>
): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

async function sendMessage(botToken: string, chatId: number, text: string): Promise<void> {
  await callTelegramApi(botToken, 'sendMessage', { chat_id: chatId, text });
}

function buildCorsHeaders(origin: string, allowedOrigin: string): Record<string, string> {
  const allow = origin && allowedOrigin && origin === allowedOrigin ? origin : allowedOrigin || '*';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data',
  };
}

function json(
  data: unknown,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      ...extraHeaders,
    },
  });
}
