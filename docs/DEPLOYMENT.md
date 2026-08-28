# Развёртывание Cloudflare

## Первый запуск

1. Авторизоваться: `npx wrangler login`.
2. Создать D1: `npx wrangler d1 create chill-play`.
3. Перенести выданный `database_id` в `cloudflare.worker.jsonc`.
4. Применить схему: `npm run db:migrate:remote`.
5. Создать секрет подписи сессий: `npx wrangler secret put SESSION_SECRET --config cloudflare.worker.jsonc`.
6. Создать первого администратора: `npm run admin:create`.
7. Опубликовать: `npm run deploy`.

Worker отдаёт сайт, API и WebSocket на основном HTTPS-домене `chillnplay.rs`. Домен `www.chillnplay.rs` подключён к тому же Worker и перенаправляется на адрес без `www`. Технический адрес `*.workers.dev` остаётся доступен как резервный. D1 и Durable Object привязаны через `cloudflare.worker.jsonc`.

## Домен

DNS-зона `chillnplay.rs` делегирована Cloudflare через nameserver регистратора. Оба hostname объявлены в `cloudflare.worker.jsonc` как Custom Domains, поэтому Cloudflare автоматически поддерживает их DNS-записи и TLS-сертификаты. Менять A-, AAAA- или CNAME-записи у регистратора не нужно; DNS управляется в Cloudflare.

## Администраторы

По умолчанию команда создаёт логин `admin`, отображаемое имя «Администратор» и случайный 8-значный PIN, который печатается один раз в терминале.

Параметры можно задать окружением:

```bash
ADMIN_LOGIN=organizer ADMIN_NAME="Организатор" ADMIN_PIN=12345678 npm run admin:create
```

Повторный запуск с тем же логином безопасно заменяет PIN и активирует администратора. PIN и хеши не записываются в исходный код.

## Обновления

Для следующей версии достаточно выполнить `npm run deploy`. Если менялась `db/schema.ts`, сначала запускаются `npm run db:generate` и `npm run db:migrate:remote`; сгенерированная миграция коммитится вместе с кодом.

## Резервирование

Перед турниром и после его завершения администратор скачивает JSON-экспорт из приложения. D1 также создаёт резервную точку перед применением каждой миграции.
