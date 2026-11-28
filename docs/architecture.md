# 花铺 · 工程结构

最后整理：2026-11-29（PR #5 合并后）。每轮的改动记在 [changelog.md](changelog.md)。说明代码放在哪、数据怎么流动、玩家数据存在哪里。

## 目录

```
src/                      服务端：Cloudflare Worker + 一个 Durable Object（FlowerShopDO）
  index.ts                Worker 入口（静态资源、X 登录、/api/*、/ws）和 DO：植物、访客、小人、柜台、温室、广播
  feed.ts                 Flower Feed：动态、回复、点赞、举报、删除、个人主页、论坛头像
  avatars.ts              论坛头像的格式和校验（预设 key 或 16×16 手绘），没有依赖，测试可以直接引用
  profiles.ts             主页昵称和友链的校验，没有依赖
  jellies.ts              水母和水母缸：表结构、旧水母迁移、认养/改名/转移的规则（测试直接用 SQLite 跑它）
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
tests/                    node --test：feed · jellies · perks · pixelize · seasons · windows
docs/                     本文件、开发记录 changelog.md、Flower Feed 方案（历史）、视觉重构审计（历史）、截图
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

客户端发给 DO 的消息：`hello` `move` `plant` `water` `claim` `remove` `relocate` `spawn` `poke` `emote` `profile`（小人）`config` `buy` `charms` `grant` `grants` `ping` `feed` `jelly`（`op`: `adopt` 认养进某个缸、`rename` 改名、`move` 转移到另一个缸）

`feed` 的 `op`：`list` `post` `reply` `like` `report` `delete` `profile`（看谁的主页：`of` 传那人的一条动态或回复的 id，不传就是自己）`save`（编辑资料：`av` 头像、`name` 昵称、`links` 友链，可以只传其中几项）`avatar`（旧接口，只设头像）。挂件仍然走 `charms` 消息。

DO 发给客户端的消息：`welcome` `state` `peer` `self` `spawn` `move` `leave` `emote` `poke` `perks` `grants` `code` `error` `feed-result` `feed-update`

## 玩家数据

**服务端：DO 的 SQLite。** 这是玩家数据，分支操作不会碰到，只有部署新代码时才会发生变化。

| 表 | 内容 |
|---|---|
| `plants` | 花、家具（包括水母缸）、固定陈设；以前的漂浮水母也还在这里，已迁移到 `jellies`，不再显示 |
| `profiles` | X 用户的名字、外观、小人 |
| `settings` / `meta` | 店铺设置、内部状态 |
| `perks` / `purchases` / `ledger` | 柜台权益（挂件、种子、温室）、购买记录、花房日志 |
| `feed_items` / `feed_votes` / `feed_flags` | 动态和回复、点赞、举报 |
| `feed_avatars` | 每位玩家的论坛头像（2026-11 新增） |
| `feed_profiles` | 每位玩家在主页上的昵称和友链（2026-11 新增） |
| `jellies` | 每只水母一行：所在的缸 `tank_id`（`plants.id`，0 表示待安置）、认养人、名字、品种、外观、认养时间、状态、心情、饱腹度、`data`（留给以后的养成系统）、`legacy_plant_id`（从旧的漂浮水母迁移来的，记下原记录 id）（2026-11 新增） |
| `jelly_tanks` | 某个缸自己的容量；没有记录时用缸类型的默认值（水母缸 4 只）（2026-11 新增） |

玩家用 `owner` 标识：访客是 `fs_vid` 的哈希，X 用户是 X 账号的哈希。登录 X 时，访客的权益会合并到 X 账号。对外只显示 `#` 加 `owner` 的末 6 位。

**浏览器：localStorage。** `fs_vid`（访客身份，清掉就找不回自己的花和动态）、`fs_name`、`fs_look`、`fs_sprite`、`fs_sprite_draft`（13×20 小人）、`fs_pos`、`fs_sill`、`fs_art*`、`fs_kind`、`fs_cards`、`fs_night`、`fs_feed_av`（论坛头像的本地副本）、`fs_custom_av`（最近一次手绘的头像）。原型只用 `fs_proto_*`。

### 改动数据结构的规矩

- 只能新增：`CREATE TABLE IF NOT EXISTS`、`ALTER TABLE … ADD COLUMN`，不改、不删已有的列和表。
- 读取旧数据时要有回退：比如没有 `feed_avatars` 记录的旧动态，继续显示发帖时保存的头像。
- 动了表结构或迁移的，做一次升级演练：用上一个 `main` 的代码建库、写入数据，再用新代码打开同一个库（打开两次，确认不会重复迁移），逐项核对。做法见 changelog.md 2026-11-29。
- 先在本地（`npm run dev`）和 scratch 店铺（`SHOP_ID=scratch-…`）上验证，再手动部署。

## 楼层和温室

`settings` 里的 `config.house` 是 `{ floors, stories, width, greenhouse }`：`floors` 是普通楼层数；温室永远在它们的上面一层，所以 `stories = floors + 1`，`greenhouse = stories`（1 起算；没有温室时为 0）。`cleanHouse()`（src/index.ts）是唯一的规则来源，前端和原型只读它给出的值。

- 物品用场景坐标 `y` 存放，每层高 70 px。所有 12 层的位置都一直存在，房子矮的时候，上面几层只是暂时不显示，里面的东西不会被删。
- 普通楼层数改变时，温室所在的那一层会和新高度上的那一层整体互换（`swapStories`），所以温室里的花会跟着温室走，两层的东西都不会丢失或重叠。
- 旧的设置（`{ stories, greenhouse: 某一层 }`）会自动换算：温室原本在顶楼的，保持不变；在中间某层的，那一层变回普通楼层（里面的花不动），并在顶上新加一层作为温室。

## 水母和水母缸

- 水母缸是家具（`plants` 里 `deco = 'tank'` 的一行），一个缸对应多只水母（`jellies.tank_id`）。`state.jellies` 和 `state.tanks`（每个缸的容量）跟着每次 `state` 一起广播。
- 只有认养人能改名和转移自己的水母；花铺自己的水母（没有认养人）由店主管理。缸里还有水母时不能删除缸；移动缸时，水母跟着缸走。
- **旧数据迁移**：以前漂浮在空中的水母是 `plants` 里 `kind = 'jelly'` 的行。DO 每次启动都会运行 `migrateLegacyJellies()`：每只旧水母生成一只认养人、外观、时间都不变的水母，放进同一层离它最近、还有空位的缸；没有合适的缸就进入待安置（`tank_id = 0`），不会自动在房间里摆新的缸。原来的 `plants` 行原样保留，只是不再画在场景里，也不计入花铺的物品上限；它的字段同时复制一份到 `jellies.data.legacy`。因为有 `legacy_plant_id`（唯一）约束，重复运行不会产生重复数据。
- 自带的那个水母缸会放进一只「花铺的水母」（只放一次，由 `meta.shop_jelly` 标记），让它保留原来就有的那只小水母。

## 种花和装饰

两个入口，同一个编辑器（`openEditor(group)`，在 public/app.js）：「种花」只管花，保留季节、种子和温室的规则；「装饰」管家具和固定陈设（包括水母缸）。认养水母也用这个编辑器（`group = "adopt"`），从水母缸的窗口打开。两者共用像素画板、调色板、预设和放置逻辑，只是标题、图标、分类、按钮和提示文字不同。服务端的权限和摆放规则没有区分它们。

## 原型和正式版

原型不再有自己的一份前端代码。`/prototype/` 加载的就是 `public/` 里的页面和脚本，只在 `app.js` 之前插入 `mock-server.js`，把 WebSocket 换成假的。所以：

- 功能直接在 `public/`（前端）和 `src/`（服务端）里开发，原型马上就能看到效果。
- 服务端新增或修改了消息时，在 `mock-server.js` 里补上同样的回应，原型才能演示。
- 只有设计草稿和工具放在 `design/`。

## 分支

- `main`：可以发布的代码；部署只能手动触发。
- `dev`：日常开发都在这里。每轮验收之后，通过 PR 合并到 `main`。
- 只有大功能或有风险的改动才临时开功能分支，合并后删除；已合并的分支保留为 `archive/*` tag。
