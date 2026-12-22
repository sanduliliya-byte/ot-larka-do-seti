# Как выложить игру на GitHub

Инструкция для Windows, по шагам. Всё делается один раз, дальше — только пункт 6.

## Что понадобится

- Аккаунт GitHub: https://github.com/signup
- Git для Windows: https://git-scm.com/download/win (уже установлен, версия 2.44)
- Терминал в папке проекта: PowerShell или Git Bash

## 1. Завести пустой репозиторий на GitHub

1. Войдите на github.com → **New repository** (кнопка «+» справа сверху).
2. **Repository name:** `ot-larka-do-seti` (или любое другое латиницей).
3. **Public** — так преподаватель откроет его по ссылке.
4. Галочки «Add a README», «Add .gitignore», «Choose a license» **не ставьте** —
   эти файлы уже есть в проекте, иначе будет конфликт.
5. **Create repository**.

GitHub покажет страницу с командами — она нам и понадобится.

## 2. Представиться git-у (один раз на компьютере)

Без этого `git commit` откажется работать.

```bash
git config --global user.name "Ваше Имя"
git config --global user.email "ваш-email@example.com"
```

Email будет виден в истории коммитов. Если не хотите показывать — возьмите
`https://github.com/settings/emails` → «Keep my email addresses private», там же
показан технический адрес вида `12345+username@users.noreply.github.com`.

## 3. Создать репозиторий в папке проекта

Если репозиторий в папке уже создан (в этом проекте — да, коммит `3008288` на ветке
`main`), `git init` пропускайте.

В PowerShell, из папки `D:\work\games\test-shop`:

```bash
git init
git branch -M main
git add .
git status          # посмотрите список: node_modules и dist там быть не должно
git commit -m "От ларька до торговой сети: игра и документация"
```

`git status` перед коммитом — не формальность. Убедитесь, что в списке **нет**
`node_modules/`, `dist/`, `.env` и личных файлов: они перечислены в `.gitignore`,
и эта проверка ловит опечатку, если файл туда всё же попал.

## 4. Связать и залить

Скопируйте адрес своего репозитория со страницы GitHub (кнопка **Code → HTTPS**)
и выполните:

```bash
git remote add origin https://github.com/ВАШ-ЛОГИН/ot-larka-do-seti.git
git push -u origin main
```

Git спросит логин и пароль. **Пароль от аккаунта не подойдёт** — нужен
**Personal Access Token**: на GitHub → Settings → Developer settings → Personal
access tokens → Tokens (classic) → Generate new token → отметьте `repo` → скопируйте
сгенерированную строку и вставьте её вместо пароля. Токен показывают один раз.

## 5. Открыть игру в браузере (GitHub Pages)

Автоматическая публикация настроена: файл `.github/workflows/pages.yml`. Он сам
собирает проект и выкладывает его на Pages при каждом пуше в `main`.

Включить один раз: в репозитории → **Settings → Pages → Build and deployment →
Source** выбрать **GitHub Actions**. Дальше ссылка появится там же и в разделе
**Actions** (зелёная галочка = игра опубликована).

В `vite.config.ts` уже стоит `base: './'` — без него сборка на Pages открылась бы
белой страницей, потому что Vite по умолчанию ссылается на файлы от корня
(`/assets/...`), а на Pages проект живёт в подпапке `/ИМЯ-РЕПО/`. С относительными
путями работает и подпапка, и обычный домен.

Пока Pages не настроены, игру можно посмотреть локально:

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production-сборка в dist/
npm run preview  # посмотреть собранное
```

## 5b. Выложить на свой сервер

На сервер нужно **только содержимое папки `dist/`** — это готовые файлы (HTML,
CSS, JS). Node.js, `npm install` и исходники на сервере не нужны: игра целиком
работает в браузере.

```bash
npm run build
```

Что кладём: всё из `dist/` (включая `dist/assets/`). Что не кладём: `src/`,
`node_modules/`, `tests/`, `package.json` — серверу они не нужны.

**Вариант A — nginx.** Скопировать `dist/*` в корень сайта и разрешить отдавать
файлы:

```nginx
server {
    listen 80;
    server_name example.com;
    root /var/www/kiosk-to-chain;   # сюда скопировали dist/*
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
}
```

**Вариант B — Apache.** Скопировать `dist/*` в `public_html` (или `www`) и в
`.htaccess` рядом положить:

```apache
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteRule . /index.html [L]
```

**Вариант C — без настройки сервера.** Если сервер с SSH, одной командой:

```bash
npm run build
scp -r dist/* user@your-server:/var/www/kiosk-to-chain/
```

Проверка: открыть `http://ваш-сервер/` — должно появиться главное меню игры.

## 6. Как вносить правки потом

```bash
git add .
git commit -m "Кратко: что изменил"
git push
```

`git add .` берёт все изменённые файлы. Заливается только закоммиченное, а
`.gitignore` не даёт случайно отправить `node_modules` и `dist`.

Перед пушем полезно прогнать:

```bash
npm test
npm run build
```

## Что не должно попасть в репозиторий

Требование ТЗ: «Удалите из проекта и истории ключи, пароли и личные данные».
Проверено перед публикацией: в `src/` и `index.html` ключей, токенов, паролей и
личных контактов нет — игра целиком работает в браузере, без сервера и внешних
сервисов. `.env` и `*.local` перечислены в `.gitignore`: если когда-нибудь
появится ключ, он не уйдёт в репозиторий по неосторожности.

Скриншоты в `docs/screenshots/` — часть проекта, их надо залить.
