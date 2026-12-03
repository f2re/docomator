# Roadmap завершения Оформлятора

Текущая версия: `0.9.0`.

Статус: `candidate / pilot`.

`0.9.0` исправляет геометрию документа в рабочей области, объединяет исправления файлового и вставленного импорта, сохраняет повторные колонки и добавляет шесть падежей ФИО с проверкой до выпуска и частичным восстановлением. Контракт и границы: [WORKBENCH_IMPORT_FIO_2026_12_03.md](WORKBENCH_IMPORT_FIO_2026_12_03.md). Это закрывает конкретные регрессии #153—155, но не всю UX/Office/target-приёмку.

`0.7.7` переносит разметку в рабочую область документа с контекстной панелью, редактированием назначений и точным переходом к выпуску. Контракт и сценарии проверки: [UI_STUDIO_2026_10_03.md](UI_STUDIO_2026_10_03.md).

`0.7.6` убирает обязательный ручной тест из сохранения шаблона и расширяет точечное сохранение статического DOCX-содержимого. Серверные гарантии исходника, пространства и обратного чтения остаются обязательными. Контракт: [TEMPLATE_COMPILER.md](TEMPLATE_COMPILER.md).

## Реализованный продуктовый контур

Кодовая часть основного пользовательского сценария включает пространства и данные, CSV/XLSX import с preview/repair, библиотеку шаблонов, deterministic DOCX/XLSX bindings и renderer, Visual Template Studio, публикации/доставку, persisted worker/schedules, backup/update/rollback, offline tooling, Project Control wrapper и публичный stateless `/gost`.

В `0.6.3` устранён отдельный password/login-контур и введён единый 4-значный код доступа без username/account/roles. В `0.6.4` завершён пользовательский PIN-flow. В `0.6.5` восстановлена доступность пользовательских полей в шаблонизаторе. В `0.6.6` исправлена компоновка Visual Template Studio. В `0.6.7` упрощён выпуск документов. В `0.6.8` persisted результаты стали строго space-scoped. В `0.7.0` устранён legacy/global knowledge bypass. В `0.7.1` primary navigation стала канонической при первой отрисовке. В `0.7.2` Home, topbar и «Управление» также перенесены из позднего DOM-composition слоя в исходную разметку; `interface-hierarchy.js` оставлен только для синхронизации состояния, а эксплуатационная диагностика стала вторичным уровнем «Управления». В `0.7.3` автоматический старт CSV/XLSX preview перенесён из 900-мс synthetic-click helper в отдельный import controller; ручной запуск сохранён как fallback. Security boundary ADR-0011 не изменена.

`0.7.5` устраняет запоздалые ответы и потерю ввода в проверенных сценариях карточек, групп, шаблонов и выпуска. Импорт использует один контроллер выбора файла и структурированных ошибок; мобильная навигация сохраняет пять основных действий. Результаты и границы проверки: [UI_AUDIT_2026_09_29.md](UI_AUDIT_2026_09_29.md).

## Незавершённый UX/UI backlog перед финальной приёмкой

Новый дизайн завершается без смены frontend framework и без расширения продуктовой модели:

1. Data/employee/import: проверить оставшиеся реальные файлы и композицию toolbar; file/drop/paste, сохранение настроек, исправления ячеек и структурированные ошибки объединены в контроллере;
2. Visual Template Studio: проверить реальный Office-корпус и доступность контекстного инспектора; геометрия исходника, единый масштаб и настройки ФИО исправлены;
3. Generation → Results: один пользовательский flow, без конкурирующего snapshot-мастера в «Разделах»;
4. Schedules: человеко-ориентированная последовательность «что → когда → куда» и явный переход к результатам;
5. visual system/help: убрать оставшиеся декоративные gradient/backdrop anti-patterns, сделать Help контекстным, усилить статические regression checks;
6. acceptance matrix: 320/768/1440, 200%, keyboard/screen reader, light/dark, длинные значения, реальные ошибки и восстановление состояния.

## Что осталось до stable

После завершения UX/UI backlog остаётся release acceptance одного точного candidate commit:

1. `npm run check:release` и применимые Chromium/real-stack checks exact candidate SHA; GitHub Actions при этом остаётся только read-only `Essential checks`;
2. сквозной acceptance `раздел данных → сотрудники/группа → пользовательские поля → шаблон → заполненный документ`, включая отрицательную изоляцию второго раздела и результатов;
3. чистая offline-установка и target act Debian x86-64;
4. чистая offline-установка и target act Astra Linux 1.7 x86-64;
5. первый запуск, legacy `/login` redirect, lock/reset/reboot/update/rollback/restore 4-значного кода без username/password browser challenge;
6. реальный LibreOffice и корпус минимум 20 DOCX + 20 XLSX, включая visual projection и renderer preservation;
7. import/generation 10/100/1000, restart/retry и partial SMTP/network-share failures;
8. отдельный backup/restore на чистой машине без потери данных или duplicate result;
9. ручная P5/accessibility-приёмка двумя новыми пользователями: 320/768/1440, 200%, keyboard/screen reader, light/dark;
10. `main` ruleset с единственным required source gate `Essential checks`, пустой `blockers.json` и успешный release-evidence gate exact version/commit/status/channel.

До выполнения этих пунктов статус остаётся `candidate / pilot`. Быстрый зелёный CI обязателен для разработки, но не заменяет browser/target/Office/recovery/P5 evidence перед выпуском.
