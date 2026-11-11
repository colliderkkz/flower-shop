# 花铺 · pixel flower shop

A tiny shared pixel-art flower shop. Everyone who opens the page walks around the same multi-storey building in real time. Visitors can:

- plant a seed (or draw their own flower), water other people's pots, and claim a flower once it blooms
- carry a claimed flower and set it down anywhere in the building
- float jellyfish in the air and put furniture on the floors, from presets or drawn by hand
- rename themselves, change outfits, or draw their own character pixel by pixel
- leave emotes, poke each other, and click the sky to release butterflies
- switch night mode (it also follows the clock)
- sign in with X to show a small avatar on their pots (under the shelf for pots on a wall) and keep the same character on every device (optional; guests work without it)

## How it is built

| Part | Where |
| --- | --- |
| Page, canvas renderer, UI | `public/index.html`, `public/app.js` (plain JS, no build step) |
| Worker: static assets, X login, routing | `src/index.ts` (`export default`) |
| Shop state and live sync | `FlowerShopDO` in `src/index.ts`: one Durable Object with SQLite storage, WebSocket hibernation, and an alarm that grows the plants |
| Preset art for flowers, jellyfish and furniture, and the built-in pieces | `src/templates.ts` (art), `FIXTURE_ART` in `public/app.js` (drawing) |
| Font | Fusion Pixel 12px, SIL OFL (`public/fonts/OFL.txt`) |

The whole shop is a single Durable Object, named by the `SHOP_ID` variable. Change `SHOP_ID` and you get a fresh, empty shop; set it back and the old one returns.

What lives where:

- **Server (Durable Object SQLite):** pots, the activity ledger, and the characters of signed-in X users.
- **Browser (`localStorage`):** a guest's id, name, look, drawn character, last position, claimed-flower shelf, and night-mode preference.

## Owner settings: house size and what visitors can add

Set `OWNER_X` to one or more X handles, separated by commas, without the `@`. When one of those accounts signs in with X, a key button appears next to the other buttons. It opens a panel where the owner sets:

- the size of the house: 2 to 12 floors (楼层), and 200 to 480 scene pixels wide (宽度) in steps of 20. The default is 8 floors, 320 wide.
- for flowers, jellyfish and furniture:
  - whether visitors can add that kind at all
  - which presets are allowed (click a preset to toggle it)
  - whether visitors may draw their own (自己画) instead of picking a preset

The shop's own pieces are furniture too: the counter, windows, jellyfish tank, notice board, clock, poster, pendant lamp and hanging plants. They appear as presets in the furniture row, so the owner can let visitors place them or not. Each piece has its own spot: windows, the board, the clock and the poster hang on a wall; the lamp and hanging plants hang from the ceiling; the tank stands on a floor or a window sill; the counter stands on the floor. Pots fit on a window sill too.

The owner can always add any piece, whatever the settings say. To move or remove pieces, open the panel and press 摆家具 (arrange). Clicking a piece then opens a card with ↔ (move) and 搬走 (remove). Press the key button or Escape to finish arranging. Outside arrange mode, the counter, board, tank, lamp and poster keep their click effects.

The server enforces these settings, and changes reach everyone in the shop straight away. They're stored in the shop's Durable Object, so they survive deploys. With no settings saved, everything is allowed.

When the house gets smaller, items that no longer fit stay saved but are hidden; they come back if the house grows again. Anyone standing outside the new walls is moved back inside.

`OWNER_X` only works when X sign-in is set up (see below). It is an environment variable on the worker, not part of the config files. Set it once, either in the Cloudflare dashboard (Workers → `pixel-flower-shop` → Settings → Variables and Secrets) or from the command line:

```bash
npx wrangler secret put OWNER_X
```

`wrangler.jsonc` has `"keep_vars": true`, so later deploys (local or from GitHub Actions) leave it in place.

To add a preset, add an entry to `RAW` in `src/templates.ts` with `kind: "jelly"` or `kind: "furniture"` (no `kind` means a flower). Each design is 11 columns by up to 15 rows, one palette digit per pixel. The palette is `PAL` in `public/app.js`, and `0` is transparent.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:8787. Two browser windows show each other live.

## Deploy

### Cloudflare Pages + Worker（中文部署指南）

本仓库的前端是 `public/` 中的原生 JavaScript 和 HTML，不是 Vue 项目，也不需要前端构建。Pages 托管静态文件，Pages Functions 通过服务绑定将 `/api/*`、`/auth/*` 和 `/ws` 转发给 Worker；现有 SQLite Durable Object 保存共享状态并使用 WebSocket Hibernation 同步。浏览器始终访问 Pages 域名，因此登录 cookie、OAuth 回调和 WebSocket 保持同源。

以下以 PowerShell 和 Direct Upload 为例。需要 Node.js、npm 和一个 Cloudflare 账号；项目名称须在账号内可用。如果更改 Worker 名称，务必同步修改 `pages/wrangler.jsonc` 中的 `services[0].service`，避免误连其他服务。若更改 Pages 名称，同步修改配置中的 `name` 和创建命令。

1. 在项目目录安装依赖并登录，按提示选择目标账号：

   ```powershell
   npm install
   npx wrangler login
   npx wrangler whoami
   ```

2. 部署 Worker 和其 SQLite Durable Object：

   ```powershell
   npm run deploy
   ```

   首次部署使用 `wrangler.jsonc` 的 `new_sqlite_classes` 迁移。当前配置关闭 Worker 的 `workers.dev` 公网路由，Pages 通过服务绑定访问它；账号仍须先注册一个 Workers 子域名。`SHOP_ID` 决定共享花铺的对象名称；上线后保持 Worker 名称、Durable Object 绑定和 `SHOP_ID` 稳定，否则可能访问不到原有数据。现有同名 Worker 上线前请先核对，避免覆盖其他服务。

3. 创建 Pages 项目并部署。创建时生产分支填 `main`；若名称已存在，请先改配置和命令：

   ```powershell
   npx wrangler pages project create bloom-cottage --production-branch main
   npm run deploy:pages -- --branch main
   ```

   Wrangler 会使用 `pages/wrangler.jsonc` 配置服务绑定，并上传 `public/` 和 `pages/functions/`。请使用命令行部署，Pages 控制台的拖放上传不会编译 Functions。部署完成后打开命令输出的 `pages.dev` 地址。此方式创建的是 Direct Upload 项目；若希望通过 Pages Git 集成自动部署，请另建 Git 集成项目，先将这些修改推送到你有权限的仓库，Pages 项目根目录设为 `pages`，输出目录设为 `../public`。两种项目类型不能直接互相转换。

4. 打开两个浏览器窗口访问同一个 Pages 地址，确认人物互相可见、种花和浇水实时同步；刷新后确认花铺状态保留。开发者工具 Network 中 `/ws` 应返回 101，`/api/templates` 和 `/api/me` 应返回 JSON。如果需要私有测试，请注意新发布的 `pages.dev` 地址可公开访问。

5. 可选：在 Pages 的 Custom domains 中绑定域名，并将 X 应用的 OAuth 回调设置为 `https://你的Pages域名/auth/x/callback`。按照下方 X 登录说明把密钥设置到 **Worker**，而不是 Pages。访客模式无需 X 凭据。预览部署也会连接相同 Worker 和花铺数据；不要用它进行会影响正式数据的测试。

后续修改 Worker 后运行 `npm run deploy`；修改前端或 Pages Functions 后运行 `npm run deploy:pages -- --branch main`。两个部署相互独立。原有 GitHub Actions 工作流只部署 Worker，并不部署 Pages。

免费额度会变化：静态资源请求不调用 Functions 时免费；动态请求消耗 Workers 额度，Durable Object 请求、WebSocket 消息、存储和运行时间另有额度。免费计划超限后相应操作会失败，且多人频繁移动会增加消息量。请在 Cloudflare 控制台监控使用量，并查阅 [Pages 定价](https://developers.cloudflare.com/pages/functions/pricing/) 和 [Durable Objects 定价](https://developers.cloudflare.com/durable-objects/platform/pricing/)；不能保证任意访问量始终免费。

### 原有单 Worker 部署

```bash
npx wrangler login
npm run deploy
```

This publishes the worker `pixel-flower-shop` without a public `workers.dev` route (`workers_dev` is false). To serve it on your own domain (the zone must be on the same Cloudflare account), add this to `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "flowers.example.com", "custom_domain": true }],
```

### Keeping private settings out of git

`*.local.jsonc` is git-ignored. Copy `wrangler.jsonc` to `wrangler.local.jsonc`, put your domain and `SHOP_ID` in it, and deploy with:

```bash
npx wrangler deploy -c wrangler.local.jsonc
```

### Deploying from GitHub Actions

`.github/workflows/deploy.yml` runs when you trigger it by hand (Actions → Deploy → Run workflow). It needs these repository settings:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `CLOUDFLARE_API_TOKEN` | API token with the "Edit Cloudflare Workers" template |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account id |
| Variable (optional) | `SHOP_ID` | Durable Object name to serve; set it to keep an existing shop's data |
| Variable (optional) | `SHOP_DOMAIN` | Custom domain to attach, e.g. `flowers.example.com` |

## X (Twitter) sign-in (optional)

Without these two secrets the X button stays hidden and everyone is a guest.

1. Create an app at https://developer.x.com and open its **User authentication settings**.
2. Choose **OAuth 2.0**, type **Web App**, permissions **Read**.
3. Set the callback URL to `https://<your-domain>/auth/x/callback` and fill in a website URL.
4. Copy the OAuth 2.0 Client ID and Client Secret, then store them on the worker:

   ```bash
   npx wrangler secret put X_CLIENT_ID
   npx wrangler secret put X_CLIENT_SECRET
   ```

The login uses OAuth 2.0 with PKCE and the scopes `tweet.read users.read`. It keeps only the user's id, handle, name, and avatar, in a signed `HttpOnly` cookie that lasts 30 days. The cookie is signed with a key derived from `X_CLIENT_SECRET`, so rotating that secret signs everyone out.

For local testing, put the same two values in `.dev.vars` (git-ignored). Add `http://localhost:8787/auth/x/callback` as a second callback URL in the X app.

## Handy commands

```bash
# live request log
npx wrangler tail pixel-flower-shop --format pretty

# check that the worker bundles, without deploying
npx wrangler deploy --dry-run --outdir /tmp/flower-shop-dry
```
