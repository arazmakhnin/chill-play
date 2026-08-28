# Chill & Play

Мобильное веб-приложение для кругового парного теннисного турнира: публичный live-счёт, расписание, результаты, таблица и закрытая админская панель.

## Локальный запуск

```bash
npm install
npm run dev
```

Без `.env.local` приложение работает в демонстрационном режиме. Вход администратора: `admin`, PIN `12345678`. Демо-данные сохраняются только в браузере и не используются в production.

Для подключения Firebase скопируйте `.env.example` в `.env.local`, заполните конфигурацию Web App и запустите приложение заново. Команды и порядок публикации описаны в [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Основные команды

- `npm run dev` — локальная разработка.
- `npm test` — тесты турнирной логики.
- `npm run lint` — статическая проверка.
- `npm run build` — статическая production-сборка в `dist/client/`.
- `npm run emulators` — локальные Firebase Auth, Firestore и Hosting.
- `npm run deploy:preview` — временный адрес Firebase Hosting.
- `npm run deploy` — публикация сайта и правил Firestore.

## Документация

- [Продукт и правила](docs/PRODUCT.md)
- [Архитектура](docs/ARCHITECTURE.md)
- [Развёртывание](docs/DEPLOYMENT.md)
- [Дизайн-система](docs/DESIGN.md)
