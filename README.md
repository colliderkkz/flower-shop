# 花铺 · pixel flower shop

A tiny shared pixel-art flower shop. Everyone who opens the page walks around the same multi-storey building in real time. Visitors can:

- plant a seed (or draw their own flower) with 种花, water other people's pots, and claim a flower once it blooms
- carry a claimed flower and set it down in a room where its season allows it
- put furniture on the floors with 装饰, from presets or drawn by hand, and adopt jellyfish into a jellyfish tank
- rename themselves, change outfits, or draw their own character pixel by pixel
- leave emotes, poke each other, and click the sky to release butterflies
- switch night mode (it also follows the clock)
- sign in with X to show a small avatar on their pots (under the shelf for pots on a wall) and keep the same character on every device (optional; guests work without it)
- post to the Flower Feed, open each other's profiles, and pick, draw or import a forum avatar

## How it is built

| Part | Where |
| --- | --- |
| Page, canvas renderer, UI | `public/index.html`, `public/app.js` (plain JS, no build step) |
| Flower Feed, profiles, forum avatars | `public/feed.js`, `public/feed.css` (client), `src/feed.ts`, `src/avatars.ts` (server) |
| Counter café: drinks, charms, seed packs | `src/perks.ts` (menu and rules), the counter in `public/app.js` |
| Picture-to-pixel converter | `public/pixelize.js` (walker and avatar import) |
| Worker: static assets, X login, routing | `src/index.ts` (`export default`) |
| Shop state and live sync | `FlowerShopDO` in `src/index.ts`: one Durable Object with SQLite storage, WebSocket hibernation, and an alarm that grows the plants |
| Preset art for flowers, jellyfish and furniture, and the built-in pieces | `src/templates.ts` (art), `FIXTURE_ART` in `public/app.js` (drawing) |
| Font | Fusion Pixel 12px, SIL OFL (`public/fonts/OFL.txt`) |

The whole shop is a single Durable Object, named by the `SHOP_ID` variable. Change `SHOP_ID` and you get a fresh, empty shop; set it back and the old one returns.

What lives where:

- **Server (Durable Object SQLite):** pots, the activity ledger, the characters of signed-in X users, counter perks and purchases, and the Flower Feed (posts, replies, likes, reports, and each player's forum avatar).
- **Browser (`localStorage`):** a guest's id (`fs_vid`, which is what ties a guest to their pots, perks and posts), name, look, drawn character, last position, claimed-flower shelf, flower-card collection, saved custom flower and its season tag, night-mode preference, and a copy of the forum avatar (`fs_feed_av`, plus the last drawing in `fs_custom_av`).

See [docs/architecture.md](docs/architecture.md) for the modules, the WebSocket messages and the tables.

## Seasonal flower cards and the greenhouse

The flower picker has four collectible card sets: spring (March–May), summer (June–August), autumn (September–November), and winter (December–February). The current set opens first. Each flower card has a number, flower meaning, and one of three frame finishes; these are visual finishes, not random drops. Planting a preset records it in this browser's collection. Collection progress is local to that browser.

The 13 flower cards include autumn chrysanthemums and osmanthus, and winter camellias, narcissus and plum blossoms. Preset season tags are fixed. For a custom drawing, choose a 花期 (flowering season); its tag is saved with the drawing and the planted flower.

In-season flowers can be planted in any room. Out-of-season flowers can only be planted or moved inside the greenhouse. The greenhouse is its own floor, always on top of the ordinary floors: when the owner adds or removes floors it moves up or down, and everything in it moves along (the greenhouse floor trades places with the floor at its new height, so nothing is lost or lands on something else). The owner can switch it off with 顶楼温室 in the owner panel. Shops saved with the greenhouse on a lower floor keep that room as an ordinary floor and get the greenhouse on a new top floor. The greenhouse has pale green glass walls and a planting bed. Existing flowers stay where they are when seasons change or the greenhouse moves; these rules apply to new planting and relocation. Older custom drawings without tags are preserved and can still be moved freely.

The calendar uses the browser's local month, with the same Northern Hemisphere season names for every visitor. Plant and relocate messages include timezoneOffset (JavaScript getTimezoneOffset, minutes west of UTC); the server uses its own clock with that offset, defaults to UTC for old clients, derives preset tags from their art, and requires a valid season tag for custom flowers. Guests and owners follow the same seasonal placement rules.

## The counter café, charms, and seed packs

Click the menu board on the front of the 1F counter to open 花铺柜台. It sells eight drinks in three categories (咖啡 coffee, 牛奶 milk, 茶饮 tea) and a seed pack for each season. Each drink comes with a matching pixel charm. While the café is in trial operation, everything is free: prices in 花币 (shop coins) are shown crossed out. Every purchase is still recorded with its price in the `purchases` table (with `paid = 0`), so payment can be added later.

- **Charms:** a newly bought charm is hung straight away while fewer than five are up. The counter only sells; you choose which charms hang (up to five) under 挂件 in 编辑资料 on your Flower Feed profile. Hung charms swing from the rail on your profile and under your name tag when someone points at you, and are sent with every visitor (`charms` on each peer).
- **Seeds:** only the current season's flowers are free. Planting a flower from another season, preset or hand-drawn with that 花期, needs that season's seed pack and an open greenhouse.
- **Greenhouse access:** the greenhouse opens for a visitor after any purchase at the counter, or when the owner gives them a pass under 温室通行证 in the owner panel (visitors who are in the shop at the time). Flowers can't be planted on the greenhouse floor, or moved onto it from another floor, until it is open for you. The owner is never locked out and doesn't need seed packs.

Perks live on the server, per visitor (`owner`): the guest id of a browser, or the X account. Signing in with X carries a guest's purchases over to the account. The drink names, prices and charm art are in `src/perks.ts` and are served to the page at `/api/drinks`.

## Flower Feed, profiles and forum avatars

The 动态 button opens the Flower Feed: posts (optionally sharing a blooming flower), replies, likes, reports, and the shop's activity log (花房日志). Feed actions go over the shop's WebSocket as `{ type: "feed", op }` and are stored in the Durable Object (`src/feed.ts`).

- **Profiles:** click anyone's avatar or name to open their profile: avatar and name on top, then the charms they hang (on a swinging rail), their friend links (友链) and their posts. Other people's profiles have no editing controls. A profile is looked up from one of that player's posts or replies, so nobody's id is exposed beyond the short `#tag`.
- **我的:** the feed's 「我的」 tab is your profile (your own avatar anywhere leads there). Its one button, 编辑资料, opens a single window with four parts: 头像 (avatar), 昵称 (display name, also on your name tag; an X account's @handle stays as it is), 挂件 (which charms hang, up to five) and 友链 (up to eight links, added, edited, removed and reordered). Nothing changes until 保存; 取消 drops it all. Profiles are kept on the server (`feed_avatars`, `feed_profiles`), and everyone looking at your posts or profile sees the change straight away.
- **Forum avatar:** one per player, separate from the 13 × 20 walking character. Pick a preset, draw on a 16 × 16 board, or import a picture (file, drag or paste; background removal, outline and colour count, then edit by hand). It is shown on every post and reply you have made; the compose box (click 「今天花铺里发生了什么？」) simply uses it.



The window view follows the browser's local clock: daylight, dawn and sunset colours, the sun moving across the sky, and stars and the current moon phase at night. Seasonal scenery includes spring petals, summer fireflies at night, autumn leaves and winter snow. These are illustrated seasonal effects, not a live weather feed. Sunrise and sunset use an approximate seasonal daylight curve for 35°N; no location permission is needed. Toggling indoor night mode does not change the window's clock.

## Jellyfish tanks

Jellyfish live in jellyfish tanks (水母缸), a piece of furniture placed from 装饰; a room can have several. Click a tank to open its window: the tank enlarged and alive on top (every jellyfish in it drifting and waving), and below, the jellyfish in it and 认养水母. Adopting picks or draws a jellyfish (the owner's jellyfish settings still decide presets and drawing) and names it; it goes straight into that tank. A tank holds 4 by default; capacity belongs to each tank, so other kinds of tank can hold more later. There is no limit on how many one player adopts.

Click a jellyfish for its details: name, species, keeper, adoption date, age, mood and fullness (kept for raising features to come; they do not change yet). Its keeper can rename it and move it to another tank with room; everyone else can only look. A tank with jellyfish in it cannot be removed. In the scene each tank shows its jellyfish as small swimmers in their own colours.

Jellyfish from before tanks (floating in the air) were moved in automatically: each one into the nearest tank with room on its floor, or, if there is none, it waits (待安置) until its keeper opens any tank and chooses 住进这个缸. No tanks are added to anyone's room, and the old records are kept unchanged (see docs/architecture.md).

## Owner settings: house size and what visitors can add

Set `OWNER_X` to one or more X handles, separated by commas, without the `@`. When one of those accounts signs in with X, a key button appears next to the other buttons. It opens a panel where the owner sets:

- the size of the house: the number of ordinary floors (楼层, 1 to 11 with the greenhouse on top, 2 to 12 without), and 200 to 480 scene pixels wide (宽度) in steps of 20. The default is 7 floors with the greenhouse as 8F, 320 wide.
- whether there is a greenhouse (顶楼温室：开/关). It is always the top floor.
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

With Node 22.18+ (or Node 24+), run `npm test` for calendar, window drawing, picture conversion, counter, feed and WebSocket planting tests. The integration test bundles the worker and creates a disposable SQLite shop with fake owner credentials; it never changes the live shop or the local preview's saved data.

### The prototype

`node design/prototype/serve.mjs` serves http://localhost:8790/prototype/ (`?owner=1` to be the owner): the real page, `app.js` and `feed.js` from `public/`, with `design/prototype/mock-server.js` standing in for the server. It needs no Cloudflare account and never touches a shop; what you do there stays in that browser (`fs_proto_*`). `/prototype/kit.html` is the UI kit.

## Branches

`main` is what can be deployed; deploys are only ever run by hand. Day-to-day work happens on `dev`, and `dev` goes to `main` through a pull request after each round of acceptance testing. Use a short-lived feature branch only for large or risky work, and delete it once merged. Merged branches are kept as `archive/*` tags. What each merged round changed, and how it was checked, is in `docs/changelog.md`.

## Deploy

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
