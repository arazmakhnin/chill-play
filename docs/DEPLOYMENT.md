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

Перед публикацией выполняются:

```bash
npm test
npm run lint
npx tsc --noEmit --incremental false
npm run build
```

Production-сборка обновляет `worker/csp.generated.ts`. Этот файл является частью Worker и должен быть включён в коммит. Поскольку `npm run deploy` повторно выполняет сборку, после публикации нужно проверить `git status` и зафиксировать изменившийся CSP-хеш, если генератор создал новый.

Если менялась интерпретация сохранённых результатов, перед публикацией отдельно проверяется актуальный снимок `tournament_state` из production D1 в режиме только чтения. Совместимые изменения расчёта должны применяться к старым матчам при чтении и не требовать ручного редактирования турнирного JSON.

После публикации проверяются основной адрес `https://chillnplay.rs/` и публичный маршрут `https://chillnplay.rs/api/tournament`; оба должны отвечать HTTP `200`.

## Резервирование

Перед турниром и после его завершения администратор скачивает JSON-экспорт из приложения. D1 также создаёт резервную точку перед применением каждой миграции.
