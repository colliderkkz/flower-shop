# Flower Feed —— 技术方案（待确认）

> 历史文档（2026-11-26 补注）：Flower Feed 已经实现，实现方式和本方案有出入。当前的实现见 `src/feed.ts`、`public/feed.js` 和 [architecture.md](architecture.md)。

目标：在不重构现有后端的前提下，把 Flower Feed 加进同一个 `FlowerShopDO`。玩家动态、回复、点赞、举报都落在 DO 的 SQLite 里，和花铺世界同一个一致性边界；**不进入** `readState()` 的全量 JSON，也不触发花铺 state 广播。

## 1. 身份：现在能保证什么，不能保证什么

| 身份 | 来源 | 能保证 | 不能保证 |
| --- | --- | --- | --- |
| X 用户 | Worker 验证签名 cookie 后设置 `X-Shop-User`，DO 得到 `xid` | 同一 X 账号跨设备是同一作者；`@handle` 可信 | — |
| 访客 | 浏览器生成的随机 `fs_vid`，服务端只存它的哈希 `owner` | 同一浏览器内稳定；别人猜不到；删除/编辑只认 `owner`，**不认昵称** | 清空浏览器数据即“换人”；拿到这台电脑的 localStorage 就能冒用；昵称可重名 |

方案：

- 所有写操作只通过已建立的 WebSocket 发送，作者 = `peer.owner`（服务端已知），客户端传来的名字只作为展示快照。
- 访客昵称旁显示由 `owner` 派生的 4 位小标记（如 `#a3f1`），X 用户显示 `@handle`。这样两个“小葵”能被区分，也不假装访客有账号级安全。
- 店主（`OWNER_X`）可以隐藏任何内容。
- 如果以后需要更强的访客身份，可以改成服务端签发的 HttpOnly 访客 cookie——这是兼容升级，不影响本方案的表结构。

## 2. 数据模型（新增表，全部 `CREATE TABLE IF NOT EXISTS`）

```sql
CREATE TABLE feed_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                 -- 'user' | 'sys'
  author TEXT NOT NULL,               -- peer.owner；系统动态为 ''
  author_name TEXT NOT NULL,          -- 发布时的昵称快照
  author_av TEXT NOT NULL DEFAULT '', -- 像素头像 key
  author_handle TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,                 -- 纯文本，≤280 字素
  sys_type TEXT NOT NULL DEFAULT '',  -- 'bloom' | 'claim' | 'season' ...
  plant_id INTEGER,                   -- 关联的花（可空）
  plant_snap TEXT NOT NULL DEFAULT '',-- 分享时的花朵快照 JSON（art、pot、名字、季节、种植者、状态、楼层）
  nonce TEXT NOT NULL DEFAULT '',     -- 客户端请求 id，防重复提交
  like_count INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  report_count INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,  -- 被举报自动隐藏 / 店主隐藏
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX feed_posts_time ON feed_posts (created_at DESC, id DESC);
CREATE UNIQUE INDEX feed_posts_nonce ON feed_posts (author, nonce) WHERE nonce != '';

CREATE TABLE feed_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  author TEXT NOT NULL, author_name TEXT NOT NULL, author_av TEXT NOT NULL DEFAULT '', author_handle TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL, nonce TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE INDEX feed_replies_post ON feed_replies (post_id, created_at, id);

CREATE TABLE feed_likes (
  post_id INTEGER NOT NULL, liker TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, liker)
);

CREATE TABLE feed_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_kind TEXT NOT NULL, target_id INTEGER NOT NULL,
  reporter TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
  UNIQUE (target_kind, target_id, reporter)
);

CREATE TABLE feed_seen (owner TEXT PRIMARY KEY, seen_at INTEGER NOT NULL, avatar TEXT NOT NULL DEFAULT '');
```

`feed_seen` 同时记住玩家选的像素头像（访客和 X 用户都按 `owner`），用于“有新回复”提示。

## 3. 一致性与并发

DO 单线程执行，SQLite 调用同步。点赞 = `INSERT OR IGNORE` / `DELETE` + 计数器更新，放在一个 `ctx.storage.transactionSync()` 里，没有 await，天然串行；计数器与 `feed_likes` 不会漂移。删除是软删除（`deleted_at`），回复计数同步维护。

## 4. 接口

- **读（HTTP GET，公开数据）**：`/api/feed?cursor=…&limit=20`、`/api/feed/:id/replies?cursor=…`。游标 = `base64url(created_at:id)`，查询 `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC`。响应里只带展示所需字段，不带 `owner` 原值，只带 `mine: boolean`——但 HTTP 请求没有访客身份，所以 `mine/liked` 由 WebSocket 补（见下）。
- **写（WebSocket 消息）**：`feed:post`、`feed:reply`、`feed:like`、`feed:unlike`、`feed:delete`、`feed:report`、`feed:hide`（店主），每条带 `req`（请求 id），服务端回 `{type:"feed:ack", req, ok, code?, item?}`。
- **个人标记**：`feed:mine` 请求一批 post id，返回其中哪些是我的、我赞过哪些。
- **实时（小消息，不发 state）**：
  - `{type:"feed:new", id, at}`：有新动态，客户端只累加计数，显示“有 N 条新的花房动态”；
  - `{type:"feed:counts", id, likes, replies}`：计数变化；
  - `{type:"feed:gone", id}`：删除/隐藏；
  - `{type:"feed:notify", kind:"reply"|"like", id}`：只发给作者本人的所有连接，用于工具栏小红点。

现有 `webSocketMessage` 有 2048 字节上限，280 个中文字约 840 字节 UTF-8 + JSON 外壳，放得下。

## 5. 校验与安全

- 正文：必须是字符串；`normalize("NFC")`；去掉控制字符（保留 `\n`），连续空行压到 2 行；首尾空白裁掉；1–280 个字素（Workers 支持 `Intl.Segmenter`）；回复 1–140 字素。
- 只存纯文本；前端渲染一律 `textContent` / 现有 `esc()`；v1 不自动转链接，不支持富文本。
- 频率：每个 `owner` 发帖 30 秒 1 条、每小时 10 条；回复 5 秒 1 条；点赞每秒 3 次；举报每小时 10 次。与现有 `lastActAt` 节流分开计。
- 防重复：客户端为每次提交生成 `nonce`，`(author, nonce)` 唯一；另拒绝 60 秒内同作者同正文。前端提交中禁用按钮（原型已实现）。
- 基础反垃圾：超过 2 个网址拒绝；同一字符重复 >20 次拒绝；3 个不同举报人 → 自动隐藏，等店主处理；店主可在 Feed 里看到被隐藏的内容并恢复。
- 权限：删除只认 `author === peer.owner`；店主可隐藏任何内容但不能“冒充删除”；系统动态任何人不可删。

## 6. 花朵关联

- `plants.id` 是 `AUTOINCREMENT`，不会被复用，所以 `plant_id` 可以安全长期引用。
- 分享时服务端从 `plants` 读出当前数据写入 `plant_snap`（不信任客户端快照）。
- 读取时：`plant_id` 仍在且 `art` 与快照一致 → 活卡片，可点击定位；否则 → 褪色的“已不在花铺”快照卡（原型已有样式）。花会因为店主移除、满 100 盆时猫叼走最老的花而消失。
- 只有开花的花可分享；谁都可以分享任何看到的花，卡片上始终显示原种植者。

## 7. 系统动态（只写真实发生的事）

现有代码里真实存在的事件：

| 事件 | 触发点 | 文案示例 | 防刷 |
| --- | --- | --- | --- |
| 花开了 | `advanceGrowth()` 把状态改成 `bloom`，或浇水催开 | 花园日志：3F 的一盆向日葵开花了。 | 10 分钟窗口内合并：“这十分钟里开了 4 朵花” |
| 被认领 | `claim` | 阿蓝 认领了 Rin 种的花。 | 每 10 分钟最多 3 条 |
| 新季节卡包 | 服务端时钟跨季后的第一次请求 | 秋季卡包上新：菊花、桂花、彼岸花。 | 每季 1 条 |
| 花铺改建 | 店主修改楼层/温室 | 花铺加盖到了 10 层，温室搬到 10F。 | 每小时 1 条 |

**不做**：天气、夜间小访客——现在的窗景天气和店里的猫都是客户端插画效果，不是服务端事件，写成动态就是编造。如果以后加了真实天气或访客机制，再接进来。不引入任何 LLM 调用。

## 8. 存储增长

动态单独成表，分页读取，不进 `readState()`。软删除 30 天后物理删除；被隐藏内容保留给店主。v1 不设总量上限，但在 `meta` 记录计数，超过 2 万条时按时间清理最老的未被引用动态（阈值可调）。

## 9. 迁移与回滚

- 只新增表和索引，不改 `plants` 等现有表；DO 类不变，不需要新的 wrangler migration tag。
- 加一个开关变量 `FEED`（默认关）：关时不注册 Feed 路由、不显示入口。上线步骤：部署 → 在测试 `SHOP_ID` 上打开 → 正式店打开。
- 回滚：重新部署上一版 worker 即可；新表留在 SQLite 里不影响旧代码，再次上线时数据还在。
- 模拟数据只存在于 `design/prototype/`，不在 `public/`，不会被部署。

## 10. 测试计划

沿用 `tests/` 里“打包 worker + 一次性 SQLite”的集成方式，新增：发帖/校验边界（0、280、281 字素、emoji 组合字素、控制字符）、重复 nonce、频率限制、点赞幂等与计数、回复计数、删除权限（别人删不了、店主只能隐藏）、游标分页不重不漏、举报阈值自动隐藏、花朵消失后的快照卡、系统动态合并、确认花铺 state 广播次数不因 Feed 操作增加。前端用 Playwright 做桌面/手机截图与控制台检查。

## 11. 风险

| 风险 | 处理 |
| --- | --- |
| 访客身份可被清除/冒用 | 明确告知；`#a3f1` 小标记；鼓励 X 登录；不承诺账号级安全 |
| 单个 DO 承担花铺 + Feed，热点时变慢 | Feed 读走 HTTP 分页、小消息广播；如果以后需要，可把 Feed 拆到第二个 DO（表结构不变） |
| 举报被滥用来隐藏正常内容 | 需要 3 个不同 `owner`；店主可恢复 |
| 新消息打断阅读 | 只计数提示，不插入、不滚动（原型已实现） |
| 视觉改造波及现有功能 | Phase 3 先在 CSS 层替换（`.cta/.tog/.inp` 等保持类名），再逐个改面板结构，每步截图对比 |
