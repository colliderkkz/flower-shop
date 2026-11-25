// Flower Feed — interactive prototype with MOCK data. Nothing here talks to a server.
// It lives in design/prototype/ (never deployed). The real feed will read the same shapes
// from the Durable Object (see docs/flower-feed-plan.md).
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const MAX = 280;
  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("zh", { granularity: "grapheme" }) : null;
  const glen = (s) => (seg ? [...seg.segment(s)].length : Array.from(s).length);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const params = new URLSearchParams(location.search);

  const feedEl = $("#feed");
  const layer = $("#composer-layer");
  const btn = $("#b-feed");
  const AV_KEYS = Object.keys(PX.AVATARS).filter((k) => k !== "custom");

  // ---------- custom avatar: a 16 x 16 drawing kept in this browser ----------
  const AV_N = 16;
  const AV_INKS = ["k", "w", "m", "s", "S", "g", "G", "l", "b", "B", "c", "r", "R", "p", "P", "y", "Y", "o", "O", "n", "N", "v", "V"];
  const AV_BGS = ["#ffe3ea", "#fff3c4", "#e3f4d6", "#dcefff", "#ece4ff", "#f4efe6"];
  const validRows = (rows) => Array.isArray(rows) && rows.length === AV_N && rows.every((r) => typeof r === "string" && r.length === AV_N && [...r].every((ch) => ch === "." || PX.PAL[ch]));
  function loadCustomAv() {
    try {
      const v = JSON.parse(localStorage.getItem("fs_custom_av") || "null");
      if (v && validRows(v.rows)) PX.AVATARS.custom = { name: "我画的", bg: AV_BGS.includes(v.bg) ? v.bg : AV_BGS[0], rows: v.rows };
    } catch {}
  }
  function saveCustomAv(rows, bg) {
    PX.AVATARS.custom = { name: "我画的", bg, rows };
    try { localStorage.setItem("fs_custom_av", JSON.stringify({ rows, bg })); } catch {}
  }
  loadCustomAv();
  const avKeys = () => (PX.AVATARS.custom ? [...AV_KEYS, "custom"] : AV_KEYS);

  const ME = { id: "me", name: "小园丁", av: "leaf" };
  const now = Date.now();
  const min = 60_000;

  // ---------- mock world ----------
  const plantBy = (key) => {
    const t = (window.__shop.templates() || []).find((x) => x.key === key);
    return t && window.__shop.plants().find((p) => p.art === t.art);
  };
  const snap = (key, extra = {}) => {
    const p = plantBy(key);
    const t = window.__shop.templates().find((x) => x.key === key) || {};
    return p ? { id: p.id, key, name: t.name, rare: t.rare || 1, art: p.art, pot: p.pot, status: p.status, by: p.plantedBy, floor: Math.floor((172 - p.y) / 70) + 1, ...extra }
      : { id: -1, key, name: t.name, rare: t.rare || 1, art: t.art, pot: 0, status: "bloom", by: "路人", floor: 2, ...extra };
  };
  let seq = 100;
  function mockPosts() {
    return [
      { id: seq++, kind: "user", author: { id: "u1", name: "小葵", av: "bud" }, at: now - 2 * min,
        text: "今天我的小花终于开啦！浇了三天水，早上一看已经冒出红色的花瓣了。", flower: snap("rose"),
        likes: 12, liked: true, replies: [
          { id: seq++, author: { id: "u2", name: "momo", av: "bee" }, at: now - 1 * min, text: "好漂亮！我刚刚路过还给它浇了一下 ✿" },
          { id: seq++, author: { id: "u4", name: "阿蓝", av: "cloud" }, at: now - 40_000, text: "红配白盆，好看" },
        ], open: true },
      { id: seq++, kind: "sys", icon: "bloom", at: now - 9 * min, html: `花园日志：<b>3F</b> 的一盆<b>向日葵</b>开花了。`, plantKey: "sunflower" },
      { id: seq++, kind: "user", author: { id: "u3", name: "夜猫子", av: "snail" }, at: now - 26 * min,
        text: "深夜两点还在给大家的花浇水，花铺晚上的窗户真好看。\n晚安～", likes: 5, liked: false, replies: [], mine: false },
      { id: seq++, kind: "user", author: ME, at: now - 58 * min, mine: true,
        text: "在温室种了一株冬天的水仙，等它慢慢长。", flower: snap("narcissus"), likes: 3, liked: false,
        replies: [{ id: seq++, author: { id: "u5", name: "Rin", av: "chick" }, at: now - 50 * min, text: "温室原来在 8 楼！学到了" }] },
      { id: seq++, kind: "sys", icon: "heart", at: now - 70 * min, html: `<b>阿蓝</b> 认领了 <b>Rin</b> 种的花。` },
      { id: seq++, kind: "user", author: { id: "u6", name: "茉莉", av: "shroom" }, at: now - 3 * 60 * min,
        text: "花铺满了，我的郁金香被店里的猫叼回家了……留个纪念。", flower: { ...snap("tulip"), id: -1, gone: true, name: "郁金香" }, likes: 8, liked: false, replies: [] },
      { id: seq++, kind: "sys", icon: "dex", at: now - 6 * 60 * min, html: `秋季卡包上新：<b>菊花</b>、<b>桂花</b>、<b>彼岸花</b>。` },
    ];
  }
  function olderPosts(page) {
    const base = now - (20 + page * 24) * 60 * min;
    const who = [{ id: "u7", name: "Kai", av: "bug" }, { id: "u8", name: "豆豆", av: "chick" }, { id: "u2", name: "momo", av: "bee" }];
    const lines = ["第一次来花铺，在一楼柜台旁边种了一盆。", "今天的水母游得特别慢。", "有没有人知道怎么画自己的小人？找到了，点自己就行。", "早安，花铺。", "下雨天适合来浇花（虽然屋里不下雨）"];
    return lines.map((t, i) => ({ id: seq++, kind: "user", author: who[(i + page) % who.length], at: base - i * 47 * min, text: t, likes: (i * 3 + page) % 7, liked: false, replies: [] }));
  }

  const st = {
    open: false,
    tab: "all",
    posts: [],
    pending: [],
    page: 0,
    loading: false,
    done: false,
    unread: 3,
    myAv: (() => {
      try { const k = localStorage.getItem("fs_feed_av"); if (k && avKeys().includes(k)) return k; } catch {}
      return PX.AVATARS.custom ? "custom" : ME.av;
    })(),
  };

  // ---------- time ----------
  function ago(t) {
    const d = Date.now() - t;
    if (d < 45_000) return "刚刚";
    if (d < 3600_000) return Math.round(d / min) + " 分钟前";
    if (d < 86400_000) return Math.round(d / 3600_000) + " 小时前";
    const x = new Date(t);
    return `${x.getMonth() + 1}月${x.getDate()}日`;
  }

  // a short stable tag from the author's server id, so two "小葵" can be told apart
  const uid = (a) => a.handle ? "@" + a.handle : "#" + [...(a.id + "flower")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).slice(-4);

  // ---------- rendering ----------
  function flowerCard(f) {
    const rare = f.rare || 1;
    const status = { seed: 1, sprout: 2, bloom: 3 }[f.status] || 3;
    return `<button class="fcard r${rare} ${f.gone ? "gone" : ""}" data-plant="${f.id}" ${f.gone ? 'aria-disabled="true"' : ""} aria-label="${esc(f.name)}${f.gone ? "（已不在花铺）" : "，在花铺中查看"}">
      <span class="well" data-art="${esc(f.art)}" data-pot="${f.pot}"></span>
      <span class="meta">
        <span class="t"><b>${esc(f.name)}</b><small>${f.floor}F</small><span class="pips">${"<i></i>".repeat(rare)}</span></span>
        <span class="row2"><span class="meter ${status === 3 ? "bloom" : ""}">${[1, 2, 3].map((i) => `<i class="${i <= status ? "on" : ""}"></i>`).join("")}</span>${["", "种子", "发芽", "开花"][status]}</span>
        <span class="row3">${PX.icon("plant", 12)}${esc(f.by || "路人")} 种的</span>
      </span>
      <span class="go">${PX.icon("pin", 12)}去看看</span>
      ${f.gone ? `<span class="stamp">已不在花铺</span>` : ""}
    </button>`;
  }
  function paintArt(root) {
    root.querySelectorAll(".well[data-art]").forEach((w) => {
      const c = window.__shop.art({ art: w.dataset.art, pot: Number(w.dataset.pot) || 0, status: "bloom", kind: "flower" });
      c.className = "";
      w.replaceChildren(c);
      w.removeAttribute("data-art");
    });
  }
  // an avatar that opens its owner's profile
  const whoAv = (a, size) => PX.avatar(a.id === ME.id ? st.myAv : a.av, size)
    .replace('class="avatar"', `class="avatar who" data-who="${esc(a.id)}" role="button" tabindex="0" aria-label="看看 ${esc(a.id === ME.id ? ME.name : a.name)} 的主页"`);
  function replyHtml(r) {
    const mine = r.author.id === ME.id;
    return `<div class="reply ${mine ? "mine" : ""}">${whoAv(r.author, 20)}
      <div class="bub"><div class="post-head"><span class="name who" data-who="${esc(r.author.id)}">${esc(mine ? ME.name : r.author.name)}</span><time>${ago(r.at)}</time></div>
      <div class="post-body">${esc(r.text)}</div></div></div>`;
  }
  function postHtml(p) {
    if (p.kind === "sys") {
      return `<article class="post sys" data-id="${p.id}">
        <span class="sys-ico">${PX.icon(p.icon, 24)}</span>
        <div class="slip"><div class="post-head"><span class="chip sys">${PX.icon("log", 12)}花房日志</span><time>${ago(p.at)}</time></div>
        <div class="post-body">${p.html}${p.plantKey ? ` <span class="go" data-go="${p.plantKey}" role="link" tabindex="0">去看看 →</span>` : ""}</div></div>
      </article>`;
    }
    const mine = p.author.id === ME.id;
    return `<article class="post" data-id="${p.id}">
      ${whoAv(p.author, 32)}
      <div class="post-head"><span class="name who" data-who="${esc(p.author.id)}">${esc(mine ? ME.name : p.author.name)}</span><span class="uid">${uid(p.author)}</span>${mine ? `<span class="chip sage">我</span>` : ""}<time datetime="${new Date(p.at).toISOString()}">${ago(p.at)}</time></div>
      <div>
        <div class="post-body">${esc(p.text)}</div>
        ${p.flower ? flowerCard(p.flower) : ""}
        <div class="post-acts">
          <button class="pg like" data-act="like" aria-pressed="${p.liked}" aria-label="点赞，${p.likes} 个">${PX.icon(p.liked ? "heart" : "heart-off", 12)}<span class="n">${p.likes || ""}</span></button>
          <button class="pg" data-act="reply" aria-expanded="${!!p.open}" aria-label="回复，${p.replies.length} 条">${PX.icon("reply", 12)}<span class="n">${p.replies.length || ""}</span></button>
          <span class="spacer"></span>
          <button class="pg" data-act="more" aria-label="更多">${PX.icon("more", 12)}</button>
        </div>
      </div>
      ${p.open ? `<div class="replies">${p.replies.map(replyHtml).join("")}
        <form class="reply-form" data-reply="${p.id}"><input class="pin" maxlength="280" placeholder="回复 ${esc(mine ? "大家" : p.author.name)}…" aria-label="写回复" />
        <button class="pb sage" type="submit">${PX.icon("post", 12)}回复</button></form></div>` : ""}
    </article>`;
  }
  function emptyHtml() {
    return `<div class="feed-empty">
      <div class="scene">
        <span class="bee">${PX.avatar("bee", 24).replace('class="avatar"', 'class="avatar" style="--av-bg:transparent;box-shadow:none"')}</span>
        <span class="sign">${PX.icon("feed", 24)}</span>
        ${PX.icon("sprout", 48)}
      </div>
      <b class="display">静悄悄…</b>
      <p>这里还静悄悄的，<br />留下第一句话吧。</p>
      <button class="pb sage" data-act="compose">${PX.icon("post", 12)}写第一条</button>
    </div>`;
  }
  function listHtml() {
    const who = st.view ? st.view.who : st.tab === "mine" ? ME.id : null;
    if (who) {
      const mine = st.posts.filter((p) => p.kind === "user" && p.author.id === who);
      return mine.length ? mine.map(postHtml).join("") + `<div class="end">— 到底啦 —</div>`
        : `<div class="end">— ${who === ME.id ? "你" : "TA"}还没有发过动态 —</div>`;
    }
    const items = st.posts.filter((p) => st.tab === "all" || (st.tab === "sys" ? p.kind === "sys" : p.kind === "user" && p.author.id === ME.id && params.get("empty") !== "mine"));
    if (st.tab === "mine" && params.get("mine") === "empty") return emptyHtml();
    if (!items.length) return emptyHtml();
    return items.map(postHtml).join("") +
      (st.tab !== "all" ? `<div class="end">— 到底啦 —</div>`
        : st.done ? `<div class="end">— 花铺开张的第一天 —</div>`
        : `<div class="feed-loading" aria-live="polite"><span class="pspin"></span>正在翻找更早的动态…</div>`);
  }

  function renderShell() {
    if (st.view) return renderProfile();
    stopCharms();
    feedEl.innerHTML = `
      <div class="pw-title"><span class="pw-badge">${PX.icon("feed", 18)}</span><span class="pw-name">Flower Feed</span><span class="pw-sub">花铺动态</span><span class="pw-seam"></span>
        <span class="pw-keys"><button class="pw-key" data-act="fold" aria-label="收起" aria-expanded="true">${PX.icon("fold", 12)}</button><button class="pw-key" data-act="close" aria-label="关闭 Flower Feed">${PX.icon("close", 12)}</button></span></div>
      <div class="feed-banner">
        <div class="logo"><b class="display">Flower Feed</b><small>花铺的公共记忆</small></div>
        <div class="spr" aria-hidden="true">${PX.icon("sprout", 24)}<span class="s2">${PX.icon("bloom", 24)}</span>${PX.icon("plant", 24)}</div>
        <i class="twinkle" style="left:58%;top:10px"></i><i class="twinkle" style="left:66%;top:34px;animation-delay:.6s"></i>
      </div>
      <div class="feed-tabs">
        <div class="ptabs" role="tablist">
          ${[["all", "全部"], ["sys", "花房日志"], ["mine", "我的"]].map(([k, n]) => `<button class="ptab" role="tab" data-tab="${k}" aria-selected="${st.tab === k}">${n}</button>`).join("")}
        </div>
        <span class="live"><i></i>LIVE</span>
      </div>
      <div class="feed-prompt">${whoAv(ME, 24)}<button class="fake-input" data-act="compose"><span class="caret"></span>今天花铺里发生了什么？</button>
        <button class="pb sage sq" data-act="compose" aria-label="发布动态">${PX.icon("post", 12)}</button></div>
      <div class="feed-scroll" tabindex="-1">${st.tab === "mine" ? profileBodyHtml(ME.id, true) : `
        <div class="feed-new" hidden><button class="pb sun sm" data-act="show-new">${PX.icon("sprout", 12)}<span></span></button></div>
        <div class="feed-list" role="feed" aria-busy="false"></div>`}
      </div>
      <div class="pw-status" aria-hidden="true">
        <span>${PX.icon("face", 12)}在花铺 4</span><span class="grow">${PX.icon("feed", 12)}今天 12 条动态</span><span id="feed-clock"></span>
      </div>`;
    const ck = $("#feed-clock", feedEl);
    if (ck) { const d = new Date(); ck.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
    renderList();
    if (st.tab === "mine") startCharms();
  }
  function renderList(keepScroll = true) {
    const sc = $(".feed-scroll", feedEl);
    const top = sc.scrollTop;
    const list = $(".feed-list", feedEl);
    if (st.loadingFirst) {
      list.innerHTML = '<div class="skel"><i class="a"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i></div>'.repeat(4);
      return;
    }
    list.innerHTML = listHtml();
    paintArt(list);
    if (keepScroll) sc.scrollTop = top;
    syncPill();
  }
  function syncPill() {
    const pill = $(".feed-new", feedEl);
    if (!pill) return;
    pill.hidden = !st.pending.length;
    $("span", pill).textContent = `有 ${st.pending.length} 条新的花房动态`;
  }
  function syncDot() {
    const dot = $(".dot", btn);
    dot.hidden = !st.unread;
    dot.textContent = st.unread > 9 ? "9+" : st.unread ? String(st.unread) : "";
    btn.setAttribute("aria-label", st.unread ? `Flower Feed，${st.unread} 条新动态` : "Flower Feed");
  }

  // ---------- peek: the resting state in the corner ----------
  const peekEl = $("#feed-peek");
  let peekFolded = false;
  function renderPeek() {
    if (!st.posts.length) st.posts = mockPosts();
    const latest = [...st.pending, ...st.posts].slice(0, 3);
    const n = st.unread;
    peekEl.classList.toggle("folded", peekFolded);
    peekEl.innerHTML = `
      <div class="pw-title" data-p="open"><span class="pw-badge">${PX.icon("feed", 18)}</span><span class="pw-name">Flower Feed</span>
        ${n ? `<span class="chip sun">${n} 新</span>` : ""}<span class="pw-seam"></span>
        <span class="pw-keys"><button class="pw-key" data-p="fold" aria-label="${peekFolded ? "展开" : "收起"}最新动态" aria-expanded="${!peekFolded}">${PX.icon("fold", 12)}</button></span></div>
      <div class="rows">${latest.map((p) => p.kind === "sys"
        ? `<button class="row sys" data-p="open"><span class="sys-ico">${PX.icon(p.icon, 18)}</span><span class="txt"><b>花房日志</b><span>${p.html.replace(/<[^>]+>/g, "")}</span></span><span class="meta">${ago(p.at)}</span></button>`
        : `<button class="row" data-p="open">${PX.avatar(p.author.id === ME.id ? st.myAv : p.author.av, 20)}<span class="txt"><b>${esc(p.author.id === ME.id ? ME.name : p.author.name)}</b><span>${esc(p.text)}</span></span><span class="meta">${PX.icon("heart" + (p.liked ? "" : "-off"), 12)}${p.likes || ""}</span></button>`).join("")}</div>
      <div class="open-all"><button class="pb sage sm" data-p="open">${PX.icon("feed", 12)}打开 Flower Feed</button></div>`;
  }
  peekEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-p]");
    if (!t) return;
    if (t.dataset.p === "fold") { e.stopPropagation(); peekFolded = !peekFolded; renderPeek(); return; }
    open();
  });

  // ---------- floor guide ----------
  const floorsEl = $("#floors");
  function renderFloors() {
    const fl = window.__shop.floors().slice().reverse();
    const ghLocked = !window.__shop.greenhouseOpen();
    floorsEl.innerHTML = `<div class="cap">楼层导览</div>` + fl.map((f) => { const lock = f.key === "green" && ghLocked; return `<button class="fl ${f.key === "green" ? "gh" : ""} ${lock ? "locked" : ""}" data-k="${f.k}" aria-label="${f.k + 1} 楼 ${f.name}${lock ? "（未开放）" : ""}，${f.count} 盆花" ${lock ? 'title="在一楼柜台任意消费一次就能解锁温室"' : ""}>
      <span class="n">${f.k + 1}F</span><span>${f.name}${lock ? PX.icon("key", 12) : ""}</span><span class="c">${f.count ? PX.icon("sprout", 12) + f.count : ""}</span></button>`; }).join("");
    syncFloor();
  }
  function syncFloor() {
    const mid = innerHeight / 2;
    let best = 0, bd = Infinity;
    for (const f of window.__shop.floors()) { const d = Math.abs(window.__shop.floorClientY(f.k) - mid); if (d < bd) { bd = d; best = f.k; } }
    floorsEl.querySelectorAll(".fl").forEach((b) => b.setAttribute("aria-current", String(Number(b.dataset.k) === best)));
  }
  floorsEl.addEventListener("click", (e) => {
    const b = e.target.closest(".fl");
    if (!b) return;
    $(".wrap").scrollBy({ top: window.__shop.floorClientY(Number(b.dataset.k)) - innerHeight / 2, behavior: reduced ? "auto" : "smooth" });
  });
  $(".wrap").addEventListener("scroll", () => requestAnimationFrame(syncFloor), { passive: true });

  // ---------- profiles: who someone is, their posts, and the drink charms they hang up ----------
  const PK = window.Perks;
  const hashOf = (id) => [...String(id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 11);
  function authorOf(id) {
    if (id === ME.id) return { ...ME, av: st.myAv };
    for (const p of st.posts) {
      if (p.kind === "user" && p.author.id === id) return p.author;
      for (const r of p.replies || []) if (r.author.id === id) return r.author;
    }
    return { id, name: "路人", av: "bud" };
  }
  // mock: other visitors' charms are picked from their id; mine are what I bought at the counter
  function charmsOf(id) {
    if (!PK) return [];
    if (id === ME.id) return PK.shown().map(PK.drink);
    const h = hashOf(id);
    const n = h % 5;
    const all = PK.DRINKS;
    return Array.from({ length: n }, (_, i) => all[(h + i * 3) % all.length]).filter((d, i, a) => a.indexOf(d) === i);
  }
  const STR = [22, 36, 28, 42, 30]; // string lengths, so the charms hang at different heights
  function stageHtml(id) {
    const list = charmsOf(id);
    const mine = id === ME.id;
    if (!list.length) {
      return `<div class="charm-rail" aria-hidden="true"><i></i><i></i></div>
        <p class="charm-empty">${mine ? `还没有挂件 · 在一楼柜台买杯喝的，就会送一个` : "TA 还没有挂上挂件"}</p>`;
    }
    return `<div class="charm-rail" aria-hidden="true"><i></i><i></i></div>` + list.map((d, i) => {
      const L = STR[i % STR.length];
      return `<div class="charm" data-k="${d.key}" data-len="${L}" style="left:${((i + 1) / (list.length + 1)) * 100}%;--d:${i * 70}ms">
        <div class="charm-swing" style="--len:${L - 2}px"><i class="charm-str" style="height:${L}px"></i>
          <button class="charm-body" type="button" aria-label="${esc(d.name)} 挂件">${PX.art(d.rows, 36)}</button></div>
        <span class="charm-tip">${esc(d.name)}</span></div>`;
    }).join("");
  }
  function pickHtml() {
    if (!PK) return "";
    const got = PK.charms();
    const shown = PK.shown();
    if (!got.length) return `<p class="muted">还没有挂件。</p><button class="pb sun sm" data-act="cafe">${PX.icon("pin", 12)}去柜台看看</button>`;
    return `<p class="muted">点一下挂上或取下 · 最多挂 ${PK.SHOW_MAX} 个（${shown.length}/${PK.SHOW_MAX}）</p>
      <div class="charm-grid">${got.map((d) => `<button type="button" class="cg" data-charm="${d.key}" aria-pressed="${shown.includes(d.key)}" title="${esc(d.name)}">
        ${PX.art(d.rows, 24)}<span>${esc(d.name)}</span><small>×${d.count}</small></button>`).join("")}</div>`;
  }
  function toggleCharm(key) {
    const shown = PK.shown();
    if (shown.includes(key)) PK.setShown(shown.filter((k) => k !== key));
    else if (shown.length < PK.SHOW_MAX) PK.setShown([...shown, key]);
    else { toast("warn", `最多挂 ${PK.SHOW_MAX} 个，先取下一个吧`); return; }
  }
  // friend links: nobody can add one yet, so every profile keeps an empty slot for them
  function linksOf(id) { return []; }
  function linksHtml(id) {
    const list = linksOf(id);
    if (!list.length) return `<p class="links-empty">${id === ME.id ? "还没有友链" : "TA 还没有友链"}</p>`;
    return `<ul class="links">${list.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.name)}</a></li>`).join("")}</ul>`;
  }
  // the profile body: identity on top, then the three modules — charms, friend links, posts.
  // Used by someone's profile page and by my own 「我的」 tab.
  function profileBodyHtml(id, inTab) {
    const a = authorOf(id);
    const mine = id === ME.id;
    return `
        <section class="prof-card">
          <div class="charm-stage" role="group" aria-label="${esc(a.name)} 的挂件">${stageHtml(id)}</div>
          <div class="prof-id">${mine ? `<button type="button" class="prof-av" data-act="edit-av" aria-label="换头像" title="换头像">${PX.avatar(a.av, 48)}<span class="prof-av-pen">${PX.icon("post", 12)}</span></button>` : PX.avatar(a.av, 48)}
            <div class="prof-name"><b>${esc(a.name)}</b><span class="uid">${uid(a)}</span>${mine ? `<span class="chip sage">我</span>` : ""}</div>
          </div>
          ${mine ? `<div class="prof-acts"><button class="pb sm" data-act="edit-av">${PX.icon("face", 12)}编辑资料</button>
            <button class="pb sun sm" data-act="pick-charms" aria-expanded="false">${PX.icon("gear", 12)}换挂件</button>
            ${inTab ? `<button class="pb sm" data-act="my-profile">${PX.icon("feed", 12)}个人主页</button>` : ""}</div>
            <div class="charm-pick" hidden>${pickHtml()}</div>` : ""}
        </section>
        <section class="prof-links" aria-label="${esc(a.name)} 的友链">
          <div class="prof-h">友链</div>
          ${linksHtml(id)}
        </section>
        <div class="prof-h">个人动态</div>
        <div class="feed-list" role="feed"></div>`;
  }
  function renderProfile() {
    const id = st.view.who;
    const a = authorOf(id);
    feedEl.innerHTML = `
      <div class="pw-title"><span class="pw-badge">${PX.icon("face", 18)}</span><span class="pw-name">${esc(a.name)}</span><span class="pw-sub">PROFILE</span><span class="pw-seam"></span>
        <span class="pw-keys"><button class="pw-key" data-act="fold" aria-label="收起" aria-expanded="true">${PX.icon("fold", 12)}</button><button class="pw-key" data-act="close" aria-label="关闭 Flower Feed">${PX.icon("close", 12)}</button></span></div>
      <div class="prof-bar"><button class="pb sm" data-act="back">${PX.icon("back", 12)}返回动态</button><span class="muted">个人主页</span></div>
      <div class="feed-scroll" tabindex="-1">${profileBodyHtml(id, false)}
      </div>`;
    renderList(false);
    startCharms();
  }
  function profile(id) {
    if (!st.open) open();
    st.view = { who: id };
    renderShell();
    $(".feed-scroll", feedEl).scrollTop = 0;
  }
  // my charms changed (bought one, or hung / took one down): refresh my profile in place
  if (PK) PK.onChange(() => {
    renderFloors();
    if (!st.open || (st.view ? st.view.who !== ME.id : st.tab !== "mine")) return;
    const stage = $(".charm-stage", feedEl);
    const pick = $(".charm-pick", feedEl);
    if (stage) { stage.innerHTML = stageHtml(ME.id); startCharms(); }
    if (pick) pick.innerHTML = pickHtml();
  });

  // ---- the hanging motion: a string swinging from the rail, and the charm swinging on the string ----
  // Two damped springs: the string (a1) behaves like a pendulum whose speed depends on its length,
  // and the charm (a2) lags behind the string's acceleration, which gives it its weight.
  let charmRaf = 0;
  let charms = [];
  function stopCharms() { cancelAnimationFrame(charmRaf); charmRaf = 0; charms = []; }
  function startCharms() {
    stopCharms();
    const stage = $(".charm-stage", feedEl);
    if (!stage) return;
    charms = [...stage.querySelectorAll(".charm")].map((el, i) => ({
      el, sw: $(".charm-swing", el), body: $(".charm-body", el), L: Number(el.dataset.len) || 28,
      a1: reduced ? 0 : (i % 2 ? 1 : -1) * (0.3 + Math.random() * 0.2), v1: 0, a2: 0, v2: 0, ph: Math.random() * 6.28, kick: 0,
    }));
    const paint = (c) => {
      c.sw.style.transform = `rotate(${c.a1.toFixed(4)}rad)`;
      c.body.style.transform = `rotate(${c.a2.toFixed(4)}rad)`;
    };
    if (reduced || !charms.length) { charms.forEach(paint); return; }
    // brush past them with the pointer and they swing the way you moved
    stage.onpointermove = (e) => {
      for (const c of charms) {
        const r = c.body.getBoundingClientRect();
        if (e.clientX > r.left - 6 && e.clientX < r.right + 6 && e.clientY > r.top - c.L && e.clientY < r.bottom + 4) {
          c.v1 += Math.max(-1.2, Math.min(1.2, e.movementX * 0.05));
        }
      }
    };
    // tap one: it jingles and shows its name
    stage.onclick = (e) => {
      const el = e.target.closest(".charm");
      if (!el) return;
      const c = charms.find((x) => x.el === el);
      c.v1 += (Math.random() < 0.5 ? -1 : 1) * 2.6;
      c.v2 += (Math.random() < 0.5 ? -1 : 1) * 6;
      el.classList.remove("tip"); void el.offsetWidth; el.classList.add("tip");
      clearTimeout(c.tipT);
      c.tipT = setTimeout(() => el.classList.remove("tip"), 1400);
    };
    let last = performance.now();
    const step = (t) => {
      if (!stage.isConnected || feedEl.hidden) { charmRaf = 0; return; }
      // a few small steps per frame keep the springs steady even when a frame is late
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const n = 3, h = dt / n;
      for (const c of charms) {
        const k1 = 1100 / (c.L + 26); // shorter strings swing faster
        for (let i = 0; i < n; i++) {
          const breeze = Math.sin(t / 1900 + c.ph) * 0.7 + Math.sin(t / 700 + c.ph * 1.7) * 0.2; // a light draught keeps them moving
          const acc1 = -k1 * Math.sin(c.a1) - 0.9 * c.v1 + breeze;
          c.v1 += acc1 * h;
          c.a1 += c.v1 * h;
          const acc2 = -150 * c.a2 - 5.5 * c.v2 - acc1 * 0.85;
          c.v2 += acc2 * h;
          c.a2 += c.v2 * h;
        }
        c.a1 = Math.max(-1.1, Math.min(1.1, c.a1));
        c.a2 = Math.max(-0.9, Math.min(0.9, c.a2));
        paint(c);
      }
      charmRaf = requestAnimationFrame(step);
    };
    charmRaf = requestAnimationFrame(step);
  }

  // ---------- open / close ----------
  function sideRoom() {
    const shell = $("#shell").getBoundingClientRect();
    return (innerWidth - shell.width) / 2;
  }
  function open() {
    if (st.open) return;
    st.open = true;
    if (!st.posts.length) {
      st.posts = mockPosts();
      st.loadingFirst = !params.has("instant");
      setTimeout(() => { st.loadingFirst = false; renderList(false); }, 500);
    }
    feedEl.hidden = false;
    feedEl.classList.remove("out");
    if (!reduced) feedEl.classList.add("in");
    document.documentElement.classList.add("feed-open");
    // when the shop would end up under the feed, slide the shop over instead
    $(".wrap").classList.toggle("make-room", innerWidth > 720 && sideRoom() < 384 && innerWidth - 384 > $("#shell").offsetWidth);
    $("#floors").classList.toggle("compact", $(".wrap").classList.contains("make-room"));
    btn.setAttribute("aria-expanded", "true");
    renderShell();
    st.unread = 0;
    syncDot();
    renderPeek();
    setTimeout(() => feedEl.classList.remove("in"), 200);
  }
  function close() {
    if (!st.open) return;
    st.open = false;
    btn.setAttribute("aria-expanded", "false");
    stopCharms();
    st.view = null; // the feed button always opens the feed itself
    document.documentElement.classList.remove("feed-open");
    $("#floors").classList.remove("compact");
    const done = () => { feedEl.hidden = true; feedEl.classList.remove("out"); renderPeek(); };
    if (reduced || innerWidth <= 720) done();
    else { feedEl.classList.add("out"); setTimeout(done, 110); }
    btn.focus({ preventScroll: true });
  }
  btn.onclick = () => (st.open ? close() : open());

  // ---------- feed interactions ----------
  feedEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act], [data-tab], .fcard, [data-go], [data-who], [data-charm]");
    if (!t) return;
    if (t.dataset.who) { profile(t.dataset.who); return; }
    if (t.dataset.charm) { toggleCharm(t.dataset.charm); return; }
    if (t.dataset.tab) {
      st.tab = t.dataset.tab;
      renderShell(); // 「我的」 swaps the list for my profile, so redraw the window body
      $(".feed-scroll", feedEl).scrollTop = 0;
      return;
    }
    if (t.classList.contains("fcard")) {
      if (t.classList.contains("gone")) return;
      locate(Number(t.dataset.plant));
      return;
    }
    if (t.dataset.go) {
      const p = plantBy(t.dataset.go);
      if (p) locate(p.id);
      return;
    }
    const act = t.dataset.act;
    const post = st.posts.find((p) => p.id === Number(t.closest("[data-id]")?.dataset.id));
    if (act === "fold") { const f = feedEl.classList.toggle("folded"); t.setAttribute("aria-expanded", String(!f)); }
    else if (act === "close") close();
    else if (act === "back") { st.view = null; renderShell(); }
    else if (act === "edit-av") openAvEditor();
    else if (act === "my-profile") profile(ME.id);
    else if (act === "pick-charms") { const pk = $(".charm-pick", feedEl); pk.hidden = !pk.hidden; t.setAttribute("aria-expanded", String(!pk.hidden)); }
    else if (act === "cafe") { if (innerWidth <= 720) close(); window.__shop.openCafe(); }
    else if (act === "compose") compose();
    else if (act === "show-new") showNew();
    else if (act === "like" && post) like(post, t);
    else if (act === "reply" && post) { post.open = !post.open; renderList(); if (post.open) $(`[data-reply="${post.id}"] input`, feedEl)?.focus(); }
    else if (act === "more" && post) menu(post, t);
  });
  feedEl.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && (e.target.dataset.go || e.target.dataset.who)) { e.preventDefault(); e.target.click(); }
  });
  feedEl.addEventListener("submit", (e) => {
    const f = e.target.closest(".reply-form");
    if (!f) return;
    e.preventDefault();
    const inp = $("input", f);
    const text = inp.value.trim();
    if (!text) { inp.classList.add("is-error"); inp.focus(); return; }
    const post = st.posts.find((p) => p.id === Number(f.dataset.reply));
    const b = $("button", f);
    b.classList.add("is-loading");
    inp.disabled = true;
    setTimeout(() => {
      post.replies.push({ id: seq++, author: { ...ME, av: st.myAv }, at: Date.now(), text });
      renderList();
      $(`[data-reply="${post.id}"] input`, feedEl)?.focus();
    }, 450);
  });

  function like(post, b) {
    post.liked = !post.liked;
    post.likes += post.liked ? 1 : -1;
    b.setAttribute("aria-pressed", String(post.liked));
    b.setAttribute("aria-label", `点赞，${post.likes} 个`);
    b.querySelector(".px").outerHTML = PX.icon(post.liked ? "heart" : "heart-off", 12);
    $(".n", b).textContent = post.likes || "";
    if (post.liked && !reduced) {
      b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
      const plus = document.createElement("span");
      plus.className = "plus";
      plus.textContent = "+1";
      b.appendChild(plus);
      setTimeout(() => plus.remove(), 650);
      for (let i = 0; i < 6; i++) {
        const s = document.createElement("i");
        s.className = "spark";
        const a = (i / 6) * Math.PI * 2;
        s.style.setProperty("--dx", Math.round(Math.cos(a) * 12) + "px");
        s.style.setProperty("--dy", Math.round(Math.sin(a) * 12) + "px");
        b.appendChild(s);
        setTimeout(() => s.remove(), 450);
      }
    }
  }

  function menu(post, anchor) {
    document.querySelector(".pmenu")?.remove();
    const mine = post.author.id === ME.id;
    const m = document.createElement("div");
    m.className = "pmenu pw c-blue";
    m.setAttribute("role", "menu");
    m.innerHTML = mine
      ? `<button role="menuitem" data-m="copy">${PX.icon("share", 12)}复制链接</button><hr /><button role="menuitem" class="danger" data-m="delete">${PX.icon("trash", 12)}删除这条</button>`
      : `<button role="menuitem" data-m="copy">${PX.icon("share", 12)}复制链接</button><hr /><button role="menuitem" class="danger" data-m="report">${PX.icon("flag", 12)}举报</button>`;
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth) + "px";
    m.style.top = Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 6) + "px";
    m.querySelector("button").focus();
    m.onclick = (e) => {
      const b = e.target.closest("[data-m]");
      if (!b) return;
      m.remove();
      if (b.dataset.m === "delete") {
        const el = feedEl.querySelector(`[data-id="${post.id}"]`);
        st.posts = st.posts.filter((p) => p !== post);
        if (el && !reduced) { el.style.transition = "opacity 120ms steps(3)"; el.style.opacity = "0"; setTimeout(() => renderList(), 130); } else renderList();
        toast("check", "删掉了");
      } else if (b.dataset.m === "report") toast("flag", "谢谢，店主会看一看");
      else toast("check", "链接已复制");
    };
    setTimeout(() => document.addEventListener("click", function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener("click", off); } }), 0);
  }

  function locate(id) {
    if (innerWidth <= 720) close();
    if (!window.__shop.focus(id)) toast("warn", "这朵花已经不在花铺里了");
  }

  // older posts as you near the bottom
  feedEl.addEventListener("scroll", (e) => {
    const sc = e.target;
    if (!sc.classList || !sc.classList.contains("feed-scroll")) return;
    if (st.tab !== "all" || st.loading || st.done || st.loadingFirst) return;
    if (sc.scrollTop + sc.clientHeight < sc.scrollHeight - 120) return;
    st.loading = true;
    setTimeout(() => {
      st.page++;
      st.posts.push(...olderPosts(st.page));
      st.done = st.page >= 2;
      st.loading = false;
      renderList();
    }, 700);
  }, true);

  // new posts arrive while you read: count them, never jump
  function arrive() {
    const p = { id: seq++, kind: "user", author: { id: "u9", name: "豆豆", av: "chick" }, at: Date.now(), text: "有人给我的花点了赞！谢谢不认识的你～", likes: 0, liked: false, replies: [] };
    const s = { id: seq++, kind: "sys", icon: "bloom", at: Date.now(), html: `花园日志：<b>2F</b> 的一盆<b>菊花</b>开花了。`, plantKey: "mum" };
    st.pending.unshift(p, s);
    if (!st.open) { st.unread += 2; syncDot(); renderPeek(); } else syncPill();
  }
  function showNew() {
    const ids = new Set(st.pending.map((p) => p.id));
    st.posts.unshift(...st.pending);
    st.pending = [];
    const sc = $(".feed-scroll", feedEl);
    renderList(false);
    sc.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    ids.forEach((id) => feedEl.querySelector(`[data-id="${id}"]`)?.classList.add("flash"));
  }
  setTimeout(arrive, Number(params.get("arrive") || 9000));

  // ---------- my forum avatar: one choice (a preset, or my 16 x 16 drawing) used everywhere in the feed ----------
  // Kept in this browser as fs_feed_av (+ fs_custom_av for the drawing); the 13 x 20 walker in the shop is separate.
  function setMyAv(key) {
    st.myAv = key;
    try { localStorage.setItem("fs_feed_av", key); } catch {}
    renderPeek();
    if (st.open) {
      const top = $(".feed-scroll", feedEl)?.scrollTop || 0;
      renderShell();
      const sc = $(".feed-scroll", feedEl);
      if (sc) sc.scrollTop = top;
    }
  }
  function avRow(sel) {
    return avKeys().map((k) => `<button type="button" data-av="${k}" aria-pressed="${k === sel}" title="${PX.AVATARS[k].name}">${PX.avatar(k, 32)}</button>`).join("");
  }

  // the avatar editor: its own small pixel window with three ways in — a preset, the 16 x 16 board, or a picture
  const avLayer = document.createElement("div");
  avLayer.className = "composer-layer av-layer";
  avLayer.hidden = true;
  document.body.appendChild(avLayer);
  let onAvPaste = null;
  function closeAvEditor() {
    avLayer.hidden = true;
    avLayer.innerHTML = "";
    if (onAvPaste) document.removeEventListener("paste", onAvPaste);
    onAvPaste = null;
  }
  function openAvEditor(tab = "preset") {
    closeAvEditor();
    let sel = st.myAv; // a preset key, or "draft" once the board has been drawn on or a picture imported
    const start = PX.AVATARS[st.myAv];
    const px = start && validRows(start.rows) ? start.rows.map((r) => [...r]) : Array.from({ length: AV_N }, () => Array(AV_N).fill("."));
    let bg = start ? PXIZE.closestHex(start.bg, AV_BGS) : AV_BGS[0];
    let ink = "k";
    const SC = 12;
    const TABS = [["preset", "预设头像"], ["draw", "像素画板"], ["import", "图片导入"]];
    avLayer.innerHTML = `
      <form class="composer avwin pw c-sun" role="dialog" aria-modal="true" aria-labelledby="avw-t" novalidate>
        <div class="pw-title"><span class="pw-badge">${PX.icon("face", 18)}</span><span class="pw-name" id="avw-t">换头像</span><span class="pw-sub">AVATAR</span><span class="pw-seam"></span>
          <span class="pw-keys"><button type="button" class="pw-key" data-d="cancel" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
        <div class="pw-body">
          <div class="who"><span class="avd-prev"></span><span>${esc(ME.name)} <span class="muted">${uid(ME)}</span><br /><span class="muted">论坛头像 · 动态、评论、主页都用它</span></span></div>
          <div class="ptabs" role="tablist">${TABS.map(([k, n]) => `<button type="button" class="ptab" role="tab" data-t="${k}" aria-selected="${k === tab}">${n}</button>`).join("")}</div>
          <div class="avw-pane" data-pane="preset"><div class="avs">${avRow(sel)}</div></div>
          <div class="avw-pane av-draw" data-pane="draw">
            <div class="avd-main">
              <canvas width="${AV_N * SC}" height="${AV_N * SC}" aria-label="头像画板，16 × 16 格"></canvas>
              <div class="avd-side">
                <span class="avd-cap">底色</span>
                <div class="avd-bgs">${AV_BGS.map((c) => `<button type="button" data-bg="${c}" style="background:${c}" aria-label="底色 ${c}" aria-pressed="${c === bg}"></button>`).join("")}</div>
                <button type="button" class="pb sm" data-d="clear">清空</button>
              </div>
            </div>
            <div class="avd-inks">${AV_INKS.map((ch) => `<button type="button" data-ink="${ch}" style="background:${PX.PAL[ch]}" aria-label="颜色 ${PX.PAL[ch]}" aria-pressed="${ch === ink}"></button>`).join("")}<button type="button" data-ink="." class="erase" aria-label="橡皮" aria-pressed="false">✕</button></div>
          </div>
          <div class="avw-pane" data-pane="import">
            <button type="button" class="avw-drop" data-d="import">${PX.icon("post", 24)}<span>选择图片 · 拖到这里 · 或直接粘贴</span><small>自动变成 16 × 16 像素头像</small></button>
            <input type="file" accept="image/*" hidden />
            <div class="avd-imp" hidden>
              <span class="avw-src"></span>
              <label><input type="checkbox" data-o="removeBg" checked />去背景</label>
              <label><input type="checkbox" data-o="outline" checked />描边</label>
              <label>颜色 <select data-o="colors"><option value="4">4</option><option value="6">6</option><option value="8" selected>8</option><option value="12">12</option><option value="0">全部</option></select></label>
              <button type="button" class="pb sm" data-t="draw">${PX.icon("post", 12)}去画板接着改</button>
            </div>
          </div>
          <p class="hint" aria-live="polite"></p>
          <div class="foot"><span class="sp"></span>
            <button type="button" class="pb" data-d="cancel">取消</button>
            <button type="submit" class="pb sage">${PX.icon("check", 12)}用这个</button></div>
        </div>
      </form>`;
    avLayer.hidden = false;
    const form = $(".avwin", avLayer);
    const cv = $("canvas", form);
    const g = cv.getContext("2d");
    const hint = (t, ok) => { const h = $(".hint", form); h.textContent = t; h.classList.toggle("ok", !!ok); };
    const rowsOf = () => px.map((r) => r.join(""));
    const show = (t) => {
      tab = t;
      form.querySelectorAll("[role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t === t)));
      form.querySelectorAll(".avw-pane").forEach((p) => { p.hidden = p.dataset.pane !== t; });
    };
    const preview = () => {
      if (sel !== "draft") { $(".avd-prev", form).innerHTML = PX.avatar(sel, 48); return; }
      PX.AVATARS.__draft = { name: "", bg, rows: rowsOf() };
      $(".avd-prev", form).innerHTML = PX.avatar("__draft", 48);
      delete PX.AVATARS.__draft;
    };
    const paint = () => {
      g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
      for (let y = 0; y < AV_N; y++) for (let x = 0; x < AV_N; x++) {
        const ch = px[y][x];
        if (ch !== ".") { g.fillStyle = PX.PAL[ch]; g.fillRect(x * SC, y * SC, SC, SC); }
      }
      g.fillStyle = "rgba(38,34,30,.12)";
      for (let i = 1; i < AV_N; i++) { g.fillRect(i * SC, 0, 1, cv.height); g.fillRect(0, i * SC, cv.width, 1); }
      preview();
    };
    const toDraft = () => {
      sel = "draft";
      form.querySelectorAll("[data-av]").forEach((x) => x.setAttribute("aria-pressed", "false"));
    };
    // drawing: fill every cell between the last point and this one, so a quick stroke stays unbroken
    let down = false, last = null;
    const cell = (e) => {
      const r = cv.getBoundingClientRect();
      return [Math.floor(((e.clientX - r.left) / r.width) * AV_N), Math.floor(((e.clientY - r.top) / r.height) * AV_N)];
    };
    const dot = (x, y) => { if (x >= 0 && y >= 0 && x < AV_N && y < AV_N) px[y][x] = ink; };
    const at = (e) => {
      const [x, y] = cell(e);
      const [x0, y0] = last || [x, y];
      const n = Math.max(Math.abs(x - x0), Math.abs(y - y0));
      for (let i = 0; i <= n; i++) dot(Math.round(x0 + ((x - x0) * i) / (n || 1)), Math.round(y0 + ((y - y0) * i) / (n || 1)));
      last = [x, y];
      toDraft();
      paint();
    };
    cv.onpointerdown = (e) => { down = true; last = null; cv.setPointerCapture(e.pointerId); at(e); };
    cv.onpointermove = (e) => { if (down) at(e); };
    cv.onpointerup = cv.onpointercancel = () => { down = false; last = null; };

    // a picture becomes a 16 x 16 drawing through the shared pixelize engine (public/pixelize.js), then stays editable
    let src = null; // the decoded picture, kept so the options can redo the conversion
    const file = $("input[type=file]", form);
    const imp = $(".avd-imp", form);
    const convert = () => {
      if (!src) return;
      const opt = (k) => $(`[data-o=${k}]`, imp);
      const keys = Object.keys(PX.PAL);
      const r = PXIZE.fromImage(src, { w: AV_N, h: AV_N, palette: keys.map((k) => PX.PAL[k]), ink: keys.indexOf("k"),
        removeBg: opt("removeBg").checked, outline: opt("outline").checked, colors: Number(opt("colors").value) });
      r.idx.forEach((v, i) => { px[(i / AV_N) | 0][i % AV_N] = v < 0 ? "." : keys[v]; });
      if (r.bgHex) {
        bg = PXIZE.closestHex(r.bgHex, AV_BGS);
        form.querySelectorAll("[data-bg]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.bg === bg)));
      }
      toDraft();
      paint();
    };
    async function load(f) {
      if (!f) return;
      const bmp = await PXIZE.decode(f);
      if (!bmp) { hint("这张图打不开，换成 15MB 以内的 JPG 或 PNG 试试"); return; }
      src = bmp;
      $(".avw-src", imp).textContent = f.name ? f.name.slice(0, 18) : "粘贴的图片";
      imp.hidden = false;
      show("import");
      convert();
      hint("转好啦 · 可以调一调，或者去画板接着改", true);
    }
    file.onchange = () => { load(file.files[0]); file.value = ""; };
    imp.onchange = convert;
    form.ondragover = (e) => { e.preventDefault(); form.classList.add("drop"); };
    form.ondragleave = (e) => { if (!form.contains(e.relatedTarget)) form.classList.remove("drop"); };
    form.ondrop = (e) => { e.preventDefault(); form.classList.remove("drop"); load(e.dataTransfer.files[0]); };
    onAvPaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); load(f); } };
    document.addEventListener("paste", onAvPaste);

    form.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b || b.type === "submit") return;
      if (b.dataset.t) show(b.dataset.t);
      else if (b.dataset.av) {
        sel = b.dataset.av;
        form.querySelectorAll("[data-av]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        const a = PX.AVATARS[sel];
        if (validRows(a.rows)) { a.rows.forEach((r, y) => { px[y] = [...r]; }); bg = PXIZE.closestHex(a.bg, AV_BGS); }
        form.querySelectorAll("[data-bg]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.bg === bg)));
        paint();
        preview();
      }
      else if (b.dataset.ink) { ink = b.dataset.ink; form.querySelectorAll("[data-ink]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }
      else if (b.dataset.bg) { bg = b.dataset.bg; form.querySelectorAll("[data-bg]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); toDraft(); paint(); }
      else if (b.dataset.d === "import") file.click();
      else if (b.dataset.d === "clear") { px.forEach((r) => r.fill(".")); toDraft(); paint(); }
      else if (b.dataset.d === "cancel") closeAvEditor();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (sel === "draft") {
        if (rowsOf().every((r) => /^\.+$/.test(r))) { hint("先画点什么吧"); return; }
        saveCustomAv(rowsOf(), bg);
        sel = "custom";
      }
      closeAvEditor();
      setMyAv(sel);
      toast("check", "头像换好啦");
    };
    avLayer.onclick = (e) => { if (e.target === avLayer) closeAvEditor(); };
    show(tab);
    paint();
    setTimeout(() => $(`[role=tab][aria-selected=true]`, form)?.focus(), 30);
  }

  // ---------- composer ----------
  let attach = null;
  function compose(flower) {
    attach = flower || null;
    layer.hidden = false;
    layer.classList.toggle("on-feed", st.open && innerWidth > 720);
    layer.innerHTML = `
      <form class="composer pw c-blue" role="dialog" aria-modal="true" aria-labelledby="cmp-t" novalidate>
        <div class="pw-title"><span class="pw-badge">${PX.icon("post", 18)}</span><span class="pw-name" id="cmp-t">${attach ? "分享这朵花" : "写一条动态"}</span><span class="pw-sub">NEW POST</span><span class="pw-seam"></span>
          <span class="pw-keys"><button type="button" class="pw-key" data-c="cancel" aria-label="取消">${PX.icon("close", 12)}</button></span></div>
        <div class="pw-body">
          <div class="who">${PX.avatar(st.myAv, 32)}
            <span>${esc(ME.name)} <span class="muted">${uid(ME)}</span><br /><span class="muted">用你的论坛头像发布 · 在「我的」里可以换</span></span>
          </div>
          <textarea class="pin" name="text" maxlength="600" placeholder="${attach ? "今天我的小花终于开啦！" : "今天花铺里发生了什么？"}" aria-describedby="cmp-hint"></textarea>
          ${attach ? `<div class="attach">${flowerCard(attach)}<button type="button" class="pb sm sq rm" data-c="detach" aria-label="不带这朵花">${PX.icon("close", 12)}</button></div>` : ""}
          <p class="hint" id="cmp-hint" aria-live="polite"></p>
          <div class="foot">
            <span class="count"><span class="meter">${"<i></i>".repeat(10)}</span><span class="num">0 / ${MAX}</span></span>
            <button type="button" class="pb" data-c="cancel">取消</button>
            <button type="submit" class="pb sage" data-c="send" disabled>${PX.icon("post", 12)}发布</button>
          </div>
        </div>
      </form>`;
    paintArt(layer);
    const form = $(".composer", layer);
    const ta = $("textarea", form);
    const send = $("[data-c=send]", form);
    const count = $(".count", form);
    const hint = $(".hint", form);
    const update = () => {
      const n = glen(ta.value.trim());
      $(".num", count).textContent = `${glen(ta.value)} / ${MAX}`;
      const lit = Math.min(10, Math.ceil((glen(ta.value) / MAX) * 10));
      const meter = $(".meter", count);
      meter.className = "meter " + (glen(ta.value) > MAX ? "bloom" : glen(ta.value) > MAX - 20 ? "sun" : "");
      meter.querySelectorAll("i").forEach((x, i) => x.classList.toggle("on", i < lit));
      count.classList.toggle("warn", glen(ta.value) > MAX - 20 && glen(ta.value) <= MAX);
      count.classList.toggle("over", glen(ta.value) > MAX);
      send.disabled = (n === 0 && !attach) || glen(ta.value) > MAX;
      hint.textContent = glen(ta.value) > MAX ? `多了 ${glen(ta.value) - MAX} 个字，删短一点吧` : "";
      ta.classList.toggle("is-error", glen(ta.value) > MAX);
    };
    ta.addEventListener("input", update);
    if (params.get("draft")) { ta.value = params.get("draft"); }
    update();
    setTimeout(() => ta.focus(), 30);
    form.onclick = (e) => {
      const b = e.target.closest("[data-c]");
      if (!b) return;
      const c = b.dataset.c;
      if (c === "cancel") closeComposer();
      else if (c === "detach") { attach = null; $(".attach", form).remove(); update(); }
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (send.disabled || send.classList.contains("is-loading")) return; // one post per press
      const text = ta.value.trim();
      send.classList.add("is-loading");
      send.setAttribute("aria-busy", "true");
      ta.readOnly = true;
      setTimeout(() => {
        const p = { id: seq++, kind: "user", author: { ...ME }, at: Date.now(), text: text || "", flower: attach, likes: 0, liked: false, replies: [] };
        const r = send.getBoundingClientRect();
        closeComposer();
        if (!st.open) open();
        st.posts.unshift(p);
        st.tab = "all";
        renderShell();
        feedEl.querySelector(`[data-id="${p.id}"]`)?.classList.add("flash");
        petals(r.left + r.width / 2, r.top);
        toast("check", "发好啦！");
      }, 650);
    };
    layer.onclick = (e) => { if (e.target === layer) closeComposer(); };
  }
  function closeComposer() { layer.hidden = true; layer.innerHTML = ""; }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!avLayer.hidden) { closeAvEditor(); e.stopImmediatePropagation(); }
    else if (!layer.hidden) { closeComposer(); e.stopImmediatePropagation(); }
    else if (document.querySelector(".pmenu")) document.querySelector(".pmenu").remove();
    else if (st.open) close();
  }, true);

  function petals(x, y) {
    if (reduced) return;
    const cols = ["#ff9fb6", "#ffcf4a", "#94c96f", "#ffffff"];
    for (let i = 0; i < 10; i++) {
      const s = document.createElement("i");
      s.className = "petal";
      s.style.left = x + "px";
      s.style.top = y + "px";
      s.style.background = cols[i % cols.length];
      s.style.boxShadow = "0 0 0 1px #26221e";
      s.style.setProperty("--dx", Math.round((Math.random() - 0.5) * 120) + "px");
      s.style.setProperty("--dy", Math.round(-30 - Math.random() * 60) + "px");
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 750);
    }
  }
  let toastT;
  function toast(ic, text) {
    document.querySelector(".ptoast")?.remove();
    const t = document.createElement("div");
    t.className = "ptoast pw in";
    t.setAttribute("role", "status");
    t.innerHTML = `${PX.icon(ic, 24)}<span>${esc(text)}</span>`;
    document.body.appendChild(t);
    clearTimeout(toastT);
    toastT = setTimeout(() => t.remove(), 2200);
  }

  syncDot();
  window.FeedProto = {
    open,
    close,
    compose,
    share(p, info) {
      open();
      compose({ id: p.id, name: info.name, rare: info.rare || 1, art: p.art, pot: p.pot, status: p.status, by: p.plantedBy, floor: info.floor });
    },
    profile,
    editAvatar: openAvEditor,
    _st: st,
  };

  // ?feed=open etc. — for screenshots of each state
  const wait = () => new Promise((r) => { const t = setInterval(() => { if (window.__shop.plants().length) { clearInterval(t); r(); } }, 50); });
  wait().then(() => {
    renderPeek();
    renderFloors();
    setTimeout(syncFloor, 300);
    if (params.get("feed")) { open(); }
    if (params.get("compose")) setTimeout(() => compose(params.get("compose") === "share" ? snap("sunflower") : null), 50);
    if (params.get("tab")) setTimeout(() => feedEl.querySelector(`[data-tab="${params.get("tab")}"]`)?.click(), 600);
    if (params.get("profile")) setTimeout(() => profile(params.get("profile")), 650);
  });
})();
