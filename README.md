# Space Cat Map Importer

Модуль для Foundry VTT (12, 13, 14), который импортирует карты из
[Space Cat Map Builder](https://github.com/v-sergei-pyshnoi/space-cat-map-builder) одним действием.

## Установка

1. В Foundry откройте **Add-on Modules → Install Module** и вставьте в поле **Manifest URL**:

   ```
   https://github.com/v-sergei-pyshnoi/space-cat-map-import/releases/latest/download/module.json
   ```
2. В мире откройте **Game Settings → Manage Modules** и включите **Space Cat Map Importer**.

Без установщика: скачайте `module.zip` со страницы [релизов](https://github.com/v-sergei-pyshnoi/space-cat-map-import/releases) и распакуйте его в папку
`Data/modules/space-cat-map-importer` (должно получиться `Data/modules/space-cat-map-importer/module.json`),
затем перезапустите Foundry.

## Как пользоваться

1. В Space Cat Map Builder нажмите **«Скачать архив для Foundry»** — скачается файл `*.scmap.zip`.
   Распаковывать его не нужно.
2. В Foundry откройте вкладку **Scenes**: вверху появилась кнопка **«Импорт карты Space Cat»**.
3. Выберите один или несколько архивов (или перетащите их в окно), при желании поменяйте папку
   для картинок и нажмите **«Импортировать»**.

Модуль сам загрузит картинку в указанную папку (создаст её, если нужно), создаст сцену нужного
для вашей версии Foundry формата, пропишет в ней путь к картинке, расставит стены, двери, окна и
источники света и сделает миниатюру. Версию Foundry выбирать не нужно: в архиве лежат оба варианта сцены.

## Что внутри архива

| Файл             | Что это                                                         |
| ---------------- | --------------------------------------------------------------- |
| `map.json`       | Описание: формат `scmb-map/1`, имя сцены, тип, сид, размеры      |
| `scene-v14.json` | Сцена для Foundry 14                                            |
| `scene-v13.json` | Сцена для Foundry 12 и 13                                       |
| `<имя>.webp`     | Картинка карты (100 px на клетку)                               |

Вместо пути к картинке в сценах стоит метка `@scmb-image@`; модуль заменяет её настоящим путём.

## Для макросов

```js
const api = game.modules.get('space-cat-map-importer').api;
await api.openDialog();                               // то же, что кнопка
await api.importArchive(file, { folder: 'maps/x' });   // file — File или Blob архива
```

## Ограничения

- Импортировать может только мастер (нужны права на загрузку файлов и создание сцен).
- Картинки кладутся в пользовательские данные Foundry (`data`); S3 и другие хранилища не поддержаны.

## Выпуск версии

В GitHub: **Actions → Release → Run workflow**, в поле укажите версию (например `1.0.1`); пустое поле —
версия из `module.json`. Workflow запишет версию в `module.json`, соберёт `module.zip`, создаст тег
`v<версия>` и опубликует релиз с `module.json` и `module.zip`.
