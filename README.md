# Chill & Play

Мобильное веб-приложение для кругового парного теннисного турнира: публичный live-счёт, расписание, результаты, таблица и закрытая админская панель.

Production-инфраструктура работает на Cloudflare: Worker отдаёт сайт и API, D1 хранит данные, Durable Object рассылает realtime-обновления подключённым зрителям.

Production: <https://chillnplay.rs>

## Локальный запуск

```bash
npm install
npm run dev
```

Обычный локальный запуск использует демонстрационный режим. Вход администратора: `admin`, PIN `12345678`. Демо-данные сохраняются только в браузере и не используются в production.

Для production-подобного запуска с локальными Worker и D1:

```bash
npm run dev:cloudflare
```

## Основные команды

- `npm run dev` — быстрая разработка интерфейса с локальными демо-данными.
- `npm run dev:cloudflare` — production-подобный запуск с локальной D1.
- `npm test` — тесты турнирной логики.
- `npm run lint` — статическая проверка.
- `npm run build` — production-сборка в `dist/client/`.
- `npm run db:generate` — генерация SQL-миграции из `db/schema.ts`.
- `npm run db:migrate:remote` — применение миграций к Cloudflare D1.
- `npm run admin:create` — создание или обновление администратора в удалённой D1.
- `npm run deploy` — сборка и публикация Cloudflare Worker.

## Документация

- [Продукт и правила](docs/PRODUCT.md)
- [Канонические правила турнира и решения по реализации](docs/TOURNAMENT_RULES.md)
- [Архитектура](docs/ARCHITECTURE.md)
- [Развёртывание](docs/DEPLOYMENT.md)
- [Дизайн-система](docs/DESIGN.md)
