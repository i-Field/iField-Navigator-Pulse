
# iField Navigator Pulse

Тактический веб-навигатор, бортовая телеметрия перегрузок (G-метр / осциллограф / детектор неровностей дороги), проекционный режим HUD на лобовое стекло и автономная инерциальная навигация (INS / PDR без GPS) на полностью бесплатном стеке с интеграцией Telegram Mini App и оплатой в **Telegram Stars (`XTR`)**.

## Основные возможности

- **4 тактических слоя карт (без платных API-ключей):**
  - `Тактика` — ночная векторная карта OpenFreeMap Dark
  - `Спутник` — спутниковая съёмка Esri World Imagery
  - `Рельеф` — топографическая карта высот OpenTopoMap
  - `День` — светлая векторная карта OpenFreeMap Liberty
- **Навигация и метео-аналитика:** маршруты Авто / Вело / Пешком (OSRM + Nominatim), профиль уклона и высот, расчёт встречного/попутного ветра на маршруте (Open-Meteo), легальные дорожные камеры OSM (`highway=speed_camera`), сетка координат WGS84 DMS и артиллерийские деления угломера (`д.у.`).
- **Бортовая лаборатория телеметрии:** G-метр, таймер разгона 0–60 / 0–100 км/ч, креномер / тангаж, детектор ям и неровностей полотна, зеркальный режим HUD, экспорт треков и событий в **GPX** и **CSV**.
- **Автономный режим без GPS (INS / PDR):** счисление пути по шагомеру или ZUPT-алгоритму автомобиля через датчики смартфона (акселерометр, гироскоп, компас) от заданной стартовой точки.
- **Telegram Mini App и Stars (`XTR`):** единый **Cloudflare Worker** одновременно раздаёт собранный фронтенд (`dist/`) и обслуживает Telegram-бота, базу **Cloudflare D1**, инвойсы в Telegram Stars и команды `/start`, `/buy`, `/status`, `/terms`, `/paysupport`, `/refund`.

## Стек

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, MapLibre GL JS
- **Карты и геоданные:** OpenFreeMap, Esri World Imagery, OpenTopoMap, OpenStreetMap Overpass, OSRM, Nominatim, Open-Meteo
- **Backend и БД:** Cloudflare Worker (`[assets]` + API + Telegram Webhook), Cloudflare D1 (SQLite)

## Деплой на GitHub + Cloudflare Worker (без GitHub Actions)

Подробная инструкция находится в [DEPLOYMENT.md](./DEPLOYMENT.md). Кратко:

1. Создайте бота в `@BotFather` и включите **2FA** на аккаунте (обязательно для вывода Stars через Fragment).
2. Создайте базу D1 `ifield_pulse_db` в Cloudflare и впишите её `database_id` в `wrangler.toml`.
3. Залейте код в GitHub и импортируйте репозиторий в **Cloudflare Dashboard → Workers & Pages → Create → Import a repository** (`Build: npm install && npm run build`, `Deploy: npx wrangler deploy`).
4. Добавьте секреты в настройках Worker: `BOT_TOKEN`, `WEBHOOK_SECRET`, `TELEGRAM_ADMIN_ID`.
5. Откройте URL воркера в браузере — таблицы D1, Telegram webhook, команды бота и кнопка Mini App настроятся автоматически.

## Переменные и секреты

- `wrangler.toml` (`[vars]`): `SUPPORT_CONTACT`, `PRO_PRICE_STARS`
- **Cloudflare Secrets** (задаются только в панели Cloudflare, не в коде): `BOT_TOKEN`, `WEBHOOK_SECRET`, `TELEGRAM_ADMIN_ID`
- Локальная разработка фронтенда: см. `.env.example`
