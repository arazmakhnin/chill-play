# Развёртывание Firebase

## Первый запуск

1. Создать Firebase-проект на бесплатном Spark-плане.
2. Создать Firestore Standard в регионе `europe-west8` (Милан).
3. Включить Email/Password в Firebase Authentication.
4. Зарегистрировать Web App и перенести его параметры в `.env.local` по образцу `.env.example`; в `NEXT_PUBLIC_SITE_URL` указать итоговый адрес `.web.app`.
5. Скопировать `.firebaserc.example` в `.firebaserc` и указать реальный project ID.
6. Выполнить `npm run deploy`.

## Администраторы

Администратор создаётся как Firebase Auth user с внутренним email `<login>@chill-play.invalid` и PIN в качестве пароля. Затем его UID добавляется в закрытый документ `admins/{uid}`:

```json
{
  "displayName": "Имя администратора",
  "active": true
}
```

Эту операцию выполняет bootstrap-скрипт или владелец проекта; публичное приложение не может назначать администраторов.

## Резервирование

На Spark автоматические резервные копии недоступны. Перед турниром и после его завершения администратор скачивает JSON-экспорт из приложения.
