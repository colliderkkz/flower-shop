# 花铺 · 工程结构

最后整理：2026-11-26（dev 分支）。说明代码放在哪、数据怎么流动、玩家数据存在哪里。

## 目录

```
src/                      服务端：Cloudflare Worker + 一个 Durable Object（FlowerShopDO）
  index.ts                Worker 入口（静态资源、X 登录、/api/*、/ws）和 DO：植物、访客、小人、柜台、温室、广播
  feed.ts                 Flower Feed：动态、回复、点赞、举报、删除、个人主页、论坛头像
  avatars.ts              论坛头像的格式和校验（预设 key 或 16×16 手绘），没有依赖，测试可以直接引用
  perks.ts                饮品菜单、挂件图、种子包和温室规则
  templates.ts            花卉、水母、家具模板和季节
public/                   前端（Worker 以静态资源提供），纯 JS，无构建
  index.html              页面骨架和花房相关的内联样式
  app.js                  画布渲染、花房交互、柜台、小人编辑器；window.__shop 给 feed.js 用
  feed.js                 Flower Feed、个人主页、论坛头像编辑器
  pixel-icons.js          PX：像素图标、预设头像、调色板
  pixelize.js             PXIZE：图片转像素（小人照片导入和头像导入共用）
  ui.css · frames.css · shop.css · feed.css · fonts/
design/prototype/         原型：用模拟数据跑正式前端（不部署）
  serve.mjs               本地服务：/prototype/ = public/index.html + mock-server.js；/api/* 返回模拟数据
  mock-server.js          浏览器内的假服务端，消息格式和 src/index.ts、src/feed.ts 相同
  kit.html                UI 组件一览（使用 public/ 的样式）
  gen-frames.mjs          生成 public/frames.css（像素九宫格边框）
pages/                    Cloudflare Pages 项目 bloom-cottage：用服务绑定把请求转给 Worker
tests/                    node --test：feed · perks · pixelize · seasons · windows
docs/                     本文件、Flower Feed 方案（历史）、视觉重构审计（历史）、截图
.github/workflows/        deploy.yml：只能手动触发的部署
```

## 前端与服务端

```
浏览器
  app.js ── WebSocket /ws ──► Worker ──► FlowerShopDO（按 SHOP_ID 命名，一个店铺一个 DO）
  feed.js ─ window.__shop.send({type:"feed", op, req}) ─┘    （feed.js 不单独连接）
          ◄─ feed-result（按 req 对应） / feed-update（别人改了什么，刷新） ── app.js 转给 FlowerFeed
  GET /api/templates · /api/state · /api/drinks · /api/me
```

客户端发给 DO 的消息：`hello` `move` `plant` `water` `claim` `remove` `relocate` `spawn` `poke` `emote` `profile`（小人）`config` `buy` `charms` `grant` `grants` `ping` `feed`

`feed` 的 `op`：`list` `post` `reply` `like` `report` `delete` `profile`（看谁的主页：`of` 传那人的一条动态或回复的 id，不传就是自己）`avatar`（设置论坛头像）

DO 发给客户端的消息：`welcome` `state` `peer` `self` `spawn` `move` `leave` `emote` `poke` `perks` `grants` `code` `error` `feed-result` `feed-update`

## 玩家数据

**服务端：DO 的 SQLite。** 这是玩家数据，分支操作不会碰到，只有部署新代码时才会发生变化。

| 表 | 内容 |
|---|---|
| `plants` | 花、水母、家具、固定陈设 |
| `profiles` | X 用户的名字、外观、小人 |
| `settings` / `meta` | 店铺设置、内部状态 |
| `perks` / `purchases` / `ledger` | 柜台权益（挂件、种子、温室）、购买记录、花房日志 |
| `feed_items` / `feed_votes` / `feed_flags` | 动态和回复、点赞、举报 |
| `feed_avatars` | 每位玩家的论坛头像（2026-11 新增） |

玩家用 `owner` 标识：访客是 `fs_vid` 的哈希，X 用户是 X 账号的哈希。登录 X 时，访客的权益会合并到 X 账号。对外只显示 `#` 加 `owner` 的末 6 位。

**浏览器：localStorage。** `fs_vid`（访客身份，清掉就找不回自己的花和动态）、`fs_name`、`fs_look`、`fs_sprite`、`fs_sprite_draft`（13×20 小人）、`fs_pos`、`fs_sill`、`fs_art*`、`fs_kind`、`fs_cards`、`fs_night`、`fs_feed_av`（论坛头像的本地副本）、`fs_custom_av`（最近一次手绘的头像）。原型只用 `fs_proto_*`。

### 改动数据结构的规矩

- 只能新增：`CREATE TABLE IF NOT EXISTS`、`ALTER TABLE … ADD COLUMN`，不改、不删已有的列和表。
- 读取旧数据时要有回退：比如没有 `feed_avatars` 记录的旧动态，继续显示发帖时保存的头像。
- 先在本地（`npm run dev`）和 scratch 店铺（`SHOP_ID=scratch-…`）上验证，再手动部署。

## 原型和正式版

原型不再有自己的一份前端代码。`/prototype/` 加载的就是 `public/` 里的页面和脚本，只在 `app.js` 之前插入 `mock-server.js`，把 WebSocket 换成假的。所以：

- 功能直接在 `public/`（前端）和 `src/`（服务端）里开发，原型马上就能看到效果。
- 服务端新增或修改了消息时，在 `mock-server.js` 里补上同样的回应，原型才能演示。
- 只有设计草稿和工具放在 `design/`。

## 分支

- `main`：可以发布的代码；部署只能手动触发。
- `dev`：日常开发都在这里。每轮验收之后，通过 PR 合并到 `main`。
- 只有大功能或有风险的改动才临时开功能分支，合并后删除；已合并的分支保留为 `archive/*` tag。
