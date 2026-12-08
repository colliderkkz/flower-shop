(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const MAX = 280;
  const REPLY_PREVIEW = 2;
  const openThreads = new Set();
  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("zh", { granularity: "grapheme" }) : null;
  const glen = (s) => (seg ? [...seg.segment(s)].length : Array.from(s).length);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const params = new URLSearchParams(location.search);

  const feedEl = $("#feed");
  const layer = $("#composer-layer");
  const btn = $("#b-feed");
  const AV_KEYS = Object.keys(PX.AVATARS); // the presets

  // ---------- forum avatars: a preset key, or a 16 x 16 drawing "c:<bg>:<256 palette letters>" (src/avatars.ts) ----------
  // One avatar per player, kept on the server (feed op "avatar") and cached in fs_feed_av; the drawing I last made is
  // also kept in fs_custom_av so I can go back to it. The 13 x 20 walker in the shop (fs_sprite) is separate.
  const AV_N = 16;
  const AV_INKS = ["k", "w", "m", "s", "S", "g", "G", "l", "b", "B", "c", "r", "R", "p", "P", "y", "Y", "o", "O", "n", "N", "v", "V"];
  const AV_BGS = ["#ffe3ea", "#fff3c4", "#e3f4d6", "#dcefff", "#ece4ff", "#f4efe6"];
  const validRows = (rows) => Array.isArray(rows) && rows.length === AV_N && rows.every((r) => typeof r === "string" && r.length === AV_N && [...r].every((ch) => ch === "." || PX.PAL[ch]));
  const encodeAv = (rows, bg) => "c:" + bg.slice(1) + ":" + rows.join("");
  // the PX.AVATARS key that draws this avatar (drawings are registered on first sight)
  function avKey(av) {
    if (typeof av !== "string" || !av) return ME.av;
    if (AV_KEYS.includes(av)) return av;
    if (PX.AVATARS[av]) return av;
    const m = /^c:([0-9a-f]{6}):(.{256})$/.exec(av);
    if (!m || !AV_BGS.includes("#" + m[1])) return ME.av;
    const rows = Array.from({ length: AV_N }, (_, i) => m[2].slice(i * AV_N, (i + 1) * AV_N));
    if (!validRows(rows)) return ME.av;
    PX.AVATARS[av] = { name: "我画的", bg: "#" + m[1], rows };
    return av;
  }
  const avHtml = (av, size) => PX.avatar(avKey(av), size);
  function savedDrawing() {
    try {
      const v = JSON.parse(localStorage.getItem("fs_custom_av") || "null");
      if (v && validRows(v.rows)) return encodeAv(v.rows, AV_BGS.includes(v.bg) ? v.bg : AV_BGS[0]);
    } catch {}
    return "";
  }
  function loadMyAv() {
    let v = "";
    try { v = localStorage.getItem("fs_feed_av") || ""; } catch {}
    if (v === "custom") v = savedDrawing(); // the prototype's old marker for "my drawing"
    return avKey(v) === v ? v : ME.av;
  }

  const ME = { id: "me", name: "路人", tag: "", av: "leaf" };
  const min = 60000;
  const requests = new Map();
  let connected = false;
  let revision = 0;
  let cursor = 0;
  let paginated = false;
  function request(op, fields = {}) {
    const req = fields.req || crypto.randomUUID();
    return new Promise((resolve, reject) => {
      if (!connected || !window.__shop.send({type:"feed", op, ...fields, req})) {
        reject(Error("正在连接花铺，请稍后重试"));
        return;
      }
      const timer = setTimeout(() => { requests.delete(req); reject(Error("连接超时，请刷新动态")); }, 10000);
      requests.set(req, {resolve, reject, timer});
    });
  }
  function fail(error) { toast("warn", error.message); }
  async function refresh(append = false) {
    if (!connected) return;
    const ticket = ++revision;
    st.loading = true;
    try {
      const previousEnd = st.open && !append && paginated ? cursor : 0;
      let data = await request("list", {before:append ? cursor : 0});
      if (ticket !== revision) return;
      const items = append ? [...st.posts, ...data.posts] : [...data.posts];
      const firstPageSize = data.posts.length;
      // A live refresh must keep the older pages the reader has already reached.
      while (previousEnd && data.more && items.at(-1)?.id > previousEnd) {
        data = await request("list", {before:items.at(-1).id});
        if (ticket !== revision) return;
        items.push(...data.posts);
      }
      st.posts = items;
      paginated = items.length > firstPageSize;
      cursor = st.posts.at(-1)?.id || 0;
      st.done = !data.more;
      renderPeek();
      if (st.open && !append && st.view) loadView();
      else if (st.open && !append && st.tab === "mine") loadMine();
      else if (st.open) renderList();
    } catch (error) { fail(error); }
    finally { if (ticket === revision) st.loading = false; }
  }
  function timeline() {
    const logs = window.__shop.ledger().map((e,i) => ({id:-i-1, kind:"sys", at:e.at, icon:"log", html:window.__shop.ledgerLine(e)}));
    return [...st.posts, ...logs].sort((a,b) => b.at-a.at);
  }
  const st = {
    open: false,
    tab: "all",
    posts: [],
    pending: [],
    page: 0,
    loading: false,
    done: false,
    unread: 0,
    myAv: "",
    view: null, // someone's profile page: { of: a post or reply id (null = me), data }
    mineData: null, // my profile, shown in the 「我的」 tab
  };
  st.myAv = loadMyAv();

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
  const uid = (a) => a.handle ? "@" + esc(a.handle) : esc(a.id === "me" ? ME.tag : a.id);

  // ---------- rendering ----------
  function flowerCard(f) {
    f = {...f, gone: !window.__shop.plants().some(p => p.id === f.id && p.art === f.art)};
    const rare = f.rare || 1;
    const status = { seed: 1, sprout: 2, bloom: 3 }[f.status] || 3;
    return `<button class="fcard r${rare} ${f.gone ? "gone" : ""}" data-plant="${f.id}" ${f.gone ? 'aria-disabled="true"' : ""} aria-label="${esc(f.name)}${f.gone ? "（已不在花铺）" : "，在花铺中查看"}">
      <span class="well" data-art="${esc(f.art)}" data-pot="${f.pot}"></span>
      <span class="meta">
        <span class="t"><b>${esc(f.name)}</b><small>${f.floor === window.__shop.greenhouseFloor() ? "温室" : f.floor + "F"}</small><span class="pips">${"<i></i>".repeat(rare)}</span></span>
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
  // an avatar (or name) that opens its owner's profile; others are found through this post or reply
  const whoOf = (a, item) => (a.id === ME.id ? "me" : String(item));
  const whoAv = (a, size, item) => avHtml(a.id === ME.id ? st.myAv : a.av, size)
    .replace('class="avatar"', `class="avatar who" data-who="${whoOf(a, item)}" role="button" tabindex="0" aria-label="看看 ${esc(a.id === ME.id ? ME.name : a.name)} 的主页"`);
  function replyHtml(r) {
    const mine = r.author.id === ME.id;
    return `<div class="reply ${mine ? "mine" : ""}" data-reply-id="${r.id}">${whoAv(r.author, 20, r.id)}
      <div class="bub"><div class="post-head"><span class="name">${esc(mine ? ME.name : r.author.name)}</span><time>${ago(r.at)}</time></div>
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
    const expanded = openThreads.has(p.id);
    const replies = expanded ? p.replies : p.replies.slice(0, REPLY_PREVIEW);
    const replyLabel = expanded ? "收起" : p.replies.length > REPLY_PREVIEW ? `查看全部 ${p.replies.length} 条回复` : "回复";
    return `<article class="post" data-id="${p.id}">
      ${whoAv(p.author, 32, p.id)}
      <div class="post-head"><span class="name who" data-who="${whoOf(p.author, p.id)}">${esc(mine ? ME.name : p.author.name)}</span><span class="uid">${uid(p.author)}</span>${p.flags ? `<span class="chip">举报 ${p.flags}</span>` : ""}${mine ? `<span class="chip sage">我</span>` : ""}<time datetime="${new Date(p.at).toISOString()}">${ago(p.at)}</time></div>
      <div>
        <div class="post-body">${esc(p.text)}</div>
        ${p.flower ? flowerCard(p.flower) : ""}
        <div class="post-acts">
          <button class="pg like" data-act="like" aria-pressed="${p.liked}" aria-label="点赞，${p.likes} 个">${PX.icon(p.liked ? "heart" : "heart-off", 12)}<span class="n">${p.likes || ""}</span></button>
          <button class="pg" data-act="reply" aria-expanded="${expanded}">${PX.icon("reply", 12)}${replyLabel}</button>
          <span class="spacer"></span>
          <button class="pg" data-act="more" aria-label="更多">${PX.icon("more", 12)}</button>
        </div>
      </div>
      ${replies.length || expanded ? `<div class="replies">${replies.map(replyHtml).join("")}
        ${expanded ? `<form class="reply-form" data-reply="${p.id}"><input class="pin" maxlength="560" placeholder="回复 ${esc(mine ? "大家" : p.author.name)}…" aria-label="写回复" />
        <button class="pb sage" type="submit">${PX.icon("post", 12)}回复</button></form>` : ""}</div>` : ""}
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
    const d = profData();
    if (d) {
      if (!d.posts) return `<div class="prof-skel">正在打开…</div>`;
      const self = d.profile.author.id === ME.id;
      return d.posts.length ? d.posts.map(postHtml).join("") + `<div class="end">— ${d.more ? "只显示最近 20 条" : "到底啦"} —</div>`
        : `<div class="end">— ${self ? "你" : "TA"}还没有发过动态 —</div>`;
    }
    const items = timeline().filter(p => st.tab === "all" || (st.tab === "sys" ? p.kind === "sys" : p.author?.id === ME.id));
    if (!items.length) return emptyHtml();
    return items.map(postHtml).join("") +
      (st.tab === "sys" ? `<div class="end">— 到底啦 —</div>`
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
      <div class="feed-prompt">${whoAv(ME, 24, "me")}<button class="fake-input" data-act="compose" aria-label="写一条动态"><span class="caret"></span>今天花铺里发生了什么？</button></div>
      <div class="feed-scroll" tabindex="-1">${st.tab === "mine" ? (st.mineData ? profileBodyHtml(st.mineData, true) : `<div class="prof-skel">正在打开我的主页…</div>`) : `
        <div class="feed-new" hidden><button class="pb sun sm" data-act="show-new">${PX.icon("sprout", 12)}<span></span></button></div>
        <div class="feed-list" role="feed" aria-busy="false"></div>`}
      </div>
      <div class="pw-status" aria-hidden="true">
        <span>${PX.icon("face", 12)}在花铺 <b id="feed-online">${window.__shop.online()}</b></span><span class="grow">${PX.icon("feed", 12)}花铺动态</span><span id="feed-clock"></span>
      </div>`;
    const ck = $("#feed-clock", feedEl);
    if (ck) { const d = new Date(); ck.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
    renderList();
    if (st.tab === "mine") { paintCharms(); startCharms(); }
  }
  function renderList(keepScroll = true) {
    const sc = $(".feed-scroll", feedEl);
    const list = $(".feed-list", feedEl);
    if (!sc || !list) return;
    const top = sc.scrollTop;
    const active = document.activeElement;
    const reply = active?.matches(".reply-form input") && active.closest("[data-reply]");
    const draft = reply ? {id:reply.dataset.reply, text:active.value, caret:active.selectionStart} : null;
    if (st.loadingFirst) {
      list.innerHTML = '<div class="skel"><i class="a"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i></div>'.repeat(4);
      return;
    }
    list.innerHTML = listHtml();
    paintArt(list);
    if (draft) {
      const input = list.querySelector(`[data-reply="${draft.id}"] input`);
      if (input) { input.value = draft.text; input.focus({preventScroll:true}); input.setSelectionRange(draft.caret,draft.caret); }
    }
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

    const latest = timeline().slice(0, 3);
    const n = st.unread;
    peekEl.classList.toggle("folded", peekFolded);
    peekEl.innerHTML = `
      <div class="pw-title" data-p="open"><span class="pw-badge">${PX.icon("feed", 18)}</span><span class="pw-name">Flower Feed</span>
        ${n ? `<span class="chip sun">${n} 新</span>` : ""}<span class="pw-seam"></span>
        <span class="pw-keys"><button class="pw-key" data-p="fold" aria-label="${peekFolded ? "展开" : "收起"}最新动态" aria-expanded="${!peekFolded}">${PX.icon("fold", 12)}</button></span></div>
      <div class="rows">${latest.map((p) => p.kind === "sys"
        ? `<button class="row sys" data-p="open"><span class="sys-ico">${PX.icon(p.icon, 18)}</span><span class="txt"><b>花房日志</b><span>${p.html.replace(/<[^>]+>/g, "")}</span></span><span class="meta">${ago(p.at)}</span></button>`
        : `<button class="row" data-p="open">${avHtml(p.author.id === ME.id ? st.myAv : p.author.av, 20)}<span class="txt"><b>${esc(p.author.id === ME.id ? ME.name : p.author.name)}</b><span>${esc(p.text)}</span></span><span class="meta">${PX.icon("heart" + (p.liked ? "" : "-off"), 12)}${p.likes || ""}</span></button>`).join("")}</div>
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
  let currentFloor = null;
  function renderFloors() {
    const fl = window.__shop.floors().slice().reverse();
    // a greenhouse you cannot use yet carries a little key
    const ghLocked = !window.__shop.greenhouseOpen();
    floorsEl.innerHTML = `<div class="cap">楼层导览</div>` + fl.map((f) => { const lock = f.key === "green" && ghLocked; return `<button class="fl ${f.key === "green" ? "gh" : ""} ${lock ? "locked" : ""}" data-k="${f.k}" aria-current="${f.k === currentFloor}" aria-label="${f.key === "green" ? "顶楼" : f.k + 1 + " 楼"} ${f.name}${lock ? "（未开放）" : ""}，${f.count} 盆花" ${lock ? 'title="在一楼柜台任意消费一次就能解锁温室"' : ""}>
      <span class="n">${f.key === "green" ? "顶" : f.k + 1 + "F"}</span><span>${f.name}${lock ? PX.icon("key", 12) : ""}</span><span class="c">${f.count ? PX.icon("sprout", 12) + f.count : ""}</span></button>`; }).join("");
  }
  function setCurrentFloor(floor) {
    if (currentFloor === floor) return;
    currentFloor = floor;
    floorsEl.querySelectorAll(".fl").forEach((b) => b.setAttribute("aria-current", String(Number(b.dataset.k) === floor)));
  }
  floorsEl.addEventListener("click", (e) => {
    const b = e.target.closest(".fl");
    if (!b) return;
    const floor = Number(b.dataset.k);
    window.__shop.walkToFloor(floor);
    $(".wrap").scrollBy({ top: window.__shop.floorClientY(floor) - innerHeight / 2, behavior: reduced ? "auto" : "smooth" });
  });

  // ---------- open / close ----------
  function sideRoom() {
    const shell = $("#shell").getBoundingClientRect();
    return (innerWidth - shell.width) / 2;
  }
  function open() {
    if (st.open) return;
    st.open = true;
    refresh();
    feedEl.hidden = false;
    feedEl.classList.remove("out");
    if (!reduced) feedEl.classList.add("in");
    document.documentElement.classList.add("feed-open");
    // when the shop would end up under the feed, slide the shop over instead
    $(".wrap").classList.toggle("make-room", innerWidth > 720 && sideRoom() < 384 && innerWidth - 384 > $("#shell").offsetWidth);
    $("#floors").classList.toggle("compact", $(".wrap").classList.contains("make-room"));
    btn.setAttribute("aria-expanded", "true");
    renderShell();
    st.pending = [];
    st.unread = 0;
    syncDot();
    renderPeek();
    setTimeout(() => feedEl.classList.remove("in"), 200);
  }
  function close() {
    if (!st.open) return;
    st.open = false;
    btn.setAttribute("aria-expanded", "false");
    document.documentElement.classList.remove("feed-open");
    $("#floors").classList.remove("compact");
    $(".wrap").classList.remove("make-room");
    const done = () => { feedEl.hidden = true; feedEl.classList.remove("out"); renderPeek(); };
    if (reduced || innerWidth <= 720) done();
    else { feedEl.classList.add("out"); setTimeout(done, 110); }
    btn.focus({ preventScroll: true });
  }
  btn.onclick = () => (st.open ? close() : open());

  // ---------- feed interactions ----------
  feedEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act], [data-tab], .fcard, [data-go], [data-who]");
    if (!t) return;
    if (t.dataset.who) { profile(t.dataset.who === "me" ? null : Number(t.dataset.who), t); return; }
    if (t.dataset.tab) {
      st.tab = t.dataset.tab;
      renderShell(); // 「我的」 swaps the list for my profile
      $(".feed-scroll", feedEl).scrollTop = 0;
      if (st.tab === "mine") loadMine(); else refresh();
      return;
    }
    if (t.classList.contains("fcard")) {
      if (t.classList.contains("gone")) return;
      locate(Number(t.dataset.plant));
      return;
    }
    const act = t.dataset.act;
    const post = findPost(Number(t.closest("[data-id]")?.dataset.id));
    if (act === "fold") { const f = feedEl.classList.toggle("folded"); t.setAttribute("aria-expanded", String(!f)); }
    else if (act === "close") close();
    else if (act === "back") backFromProfile();
    else if (act === "edit-profile") openProfileEditor();
    else if (act === "cafe") { if (innerWidth <= 720) close(); window.__shop.openCafe(); }
    else if (act === "compose") compose();
    else if (act === "show-new") showNew();
    else if (act === "like" && post) like(post, t);
    else if (act === "reply" && post) {
      if (openThreads.has(post.id)) openThreads.delete(post.id); else openThreads.add(post.id);
      renderList();
      $(`[data-id="${post.id}"] [data-act="reply"]`, feedEl)?.focus({preventScroll:true});
    }
    else if (act === "more" && post) menu(post, t);
  });
  feedEl.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && (e.target.dataset.go || e.target.dataset.who)) { e.preventDefault(); e.target.click(); }
  });
  feedEl.addEventListener("submit", async (e) => {
    const f = e.target.closest(".reply-form");
    if (!f) return;
    e.preventDefault();
    const inp = $("input", f);
    const text = inp.value.trim();
    if (!text) { inp.classList.add("is-error"); inp.focus(); return; }
    const post = findPost(Number(f.dataset.reply));
    const b = $("button", f);
    b.classList.add("is-loading");
    inp.disabled = true;
    try {
      if (f.dataset.lastText !== text) f.dataset.nonce = crypto.randomUUID();
      f.dataset.lastText = text;
      await request("reply", {id:post.id, text, av:st.myAv, req:f.dataset.nonce});
      inp.value = "";
      await refresh();
    } catch (error) { fail(error); }
    finally { inp.disabled = false; b.classList.remove("is-loading"); }
  });

  async function like(post, b) {
    b.disabled = true;
    try { await request("like", {id:post.id, on:!post.liked}); }
    catch (error) { fail(error); return; }
    finally { b.disabled = false; }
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
    const mine = post.author.id === ME.id || window.__shop.me()?.isOwner;
    const m = document.createElement("div");
    m.className = "pmenu pw c-blue";
    m.setAttribute("role", "menu");
    m.innerHTML = mine
      ? `<button role="menuitem" data-m="copy">${PX.icon("share", 12)}复制链接</button><hr /><button role="menuitem" class="danger" data-m="delete">${PX.icon("trash", 12)}删除这条</button>`
      : `<button role="menuitem" data-m="copy">${PX.icon("share", 12)}复制链接</button><hr /><button role="menuitem" class="danger" data-m="report">${PX.icon("flag", 12)}举报</button>`;
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + "px";
    m.style.top = Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 6) + "px";
    m.querySelector("button").focus();
    m.onclick = async (e) => {
      const b = e.target.closest("[data-m]");
      if (!b) return;
      m.remove();
      try {
        if (b.dataset.m === "copy") {
          await navigator.clipboard.writeText(location.origin + "/?feed=" + post.id);
          toast("check", "链接已复制");
        } else {
          await request(b.dataset.m, {id:post.id});
          toast("check", b.dataset.m === "delete" ? "已删除" : "举报已记录");
          await refresh();
        }
      } catch (error) { fail(error); }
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
    if (st.tab !== "all" || st.view || st.loading || st.done) return;
    if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 120) refresh(true);
  }, true);

  function showNew() { st.pending = []; refresh(); }
  // ---------- profiles: avatar and name on top, then three parts — hung charms, friend links, posts ----------
  const findPost = (id) => [...st.posts, ...(st.view?.data?.posts || []), ...(st.mineData?.posts || [])].find((p) => p.id === id);
  // the profile whose posts the list is showing, if any
  const profData = () => (st.view ? st.view.data || { posts: null } : st.tab === "mine" ? st.mineData : null);
  function profile(of, trigger) {
    if (!st.open) open();
    const post = trigger?.closest("[data-id]");
    if (of == null && !post) {
      st.view = null;
      st.tab = "mine";
      renderShell();
      $(".feed-scroll", feedEl).scrollTop = 0;
      loadMine();
      return;
    }
    const sc = $(".feed-scroll", feedEl);
    const anchor = trigger?.closest("[data-reply-id], [data-id]");
    let selector = null;
    if (anchor) {
      selector = anchor.dataset.replyId ? `[data-reply-id="${anchor.dataset.replyId}"]` : `[data-id="${anchor.dataset.id}"]`;
    }
    st.view = {
      of, data: null, previous: st.view, top: sc.scrollTop, anchor: selector,
      offset: anchor ? anchor.getBoundingClientRect().top - sc.getBoundingClientRect().top : 0,
    };
    renderShell();
    loadView();
  }
  function backFromProfile() {
    const from = st.view;
    st.view = from.previous;
    renderShell();
    const sc = $(".feed-scroll", feedEl);
    const anchor = from.anchor && $(from.anchor, sc);
    sc.scrollTop = anchor ? sc.scrollTop + anchor.getBoundingClientRect().top - sc.getBoundingClientRect().top - from.offset : from.top;
    if (st.view) loadView();
    else if (st.tab === "mine") loadMine();
  }
  async function loadView() {
    const view = st.view;
    if (!view) return;
    try {
      const data = await request("profile", view.of ? { of: view.of } : {});
      if (st.view !== view) return;
      view.data = data;
      if (view.of === null) st.mineData = data;
      if (st.open) renderProfile(true);
    } catch (error) { fail(error); }
  }
  async function loadMine() {
    try {
      st.mineData = await request("profile");
      if (st.open && !st.view && st.tab === "mine") {
        const top = $(".feed-scroll", feedEl)?.scrollTop || 0;
        renderShell();
        const sc = $(".feed-scroll", feedEl);
        if (sc) sc.scrollTop = top;
      }
    } catch (error) { fail(error); }
  }
  function renderProfile(keepScroll = false) {
    const d = st.view.data;
    const a = d ? d.profile.author : { id: st.view.of === null ? ME.id : "", name: "", av: "" };
    const top = keepScroll ? $(".feed-scroll", feedEl)?.scrollTop || 0 : 0;
    const name = a.id === ME.id ? ME.name : a.name;
    feedEl.innerHTML = `
      <div class="pw-title"><span class="pw-badge">${PX.icon("face", 18)}</span><span class="pw-name">${esc(name || "个人主页")}</span><span class="pw-sub">PROFILE</span><span class="pw-seam"></span>
        <span class="pw-keys"><button class="pw-key" data-act="fold" aria-label="收起" aria-expanded="true">${PX.icon("fold", 12)}</button><button class="pw-key" data-act="close" aria-label="关闭 Flower Feed">${PX.icon("close", 12)}</button></span></div>
      <div class="prof-bar"><button class="pb sm" data-act="back">${PX.icon("back", 12)}${st.view.previous || st.tab === "mine" ? "返回主页" : "返回动态"}</button><span class="muted">个人主页</span></div>
      <div class="feed-scroll" tabindex="-1">${d ? profileBodyHtml(d, false) : `<div class="prof-skel">正在打开…</div>`}
      </div>`;
    if (!d) return;
    renderList(false);
    $(".feed-scroll", feedEl).scrollTop = top;
    paintCharms();
    startCharms();
  }
  function profileBodyHtml(d, inTab) {
    const a = d.profile.author;
    const mine = a.id === ME.id;
    const name = mine ? ME.name : a.name;
    return `
        <section class="prof-card">
          <div class="charm-stage" role="group" aria-label="${esc(name)} 的挂件">${stageHtml(mine ? myShown() : d.profile.charms, mine)}</div>
          <div class="prof-id">${avHtml(mine ? st.myAv : a.av, 48)}
            <div class="prof-name"><b>${esc(name)}</b><span class="uid">${uid(a)}</span>${mine ? `<span class="chip sage">我</span>` : ""}</div>
          </div>
          ${mine ? `<div class="prof-acts"><button class="pb sm" data-act="edit-profile">${PX.icon("face", 12)}编辑资料</button></div>` : ""}
        </section>
        <section class="prof-links" aria-label="${esc(name)} 的友链">
          <div class="prof-h">友链</div>
          ${linksHtml(d.profile.links || [], mine)}
        </section>
        <div class="prof-h">个人动态</div>
        <div class="feed-list" role="feed"></div>`;
  }
  // friend links, in the order their owner chose (edited in 编辑资料)
  function linksHtml(list, mine) {
    if (!list.length) return `<p class="links-empty">${mine ? "还没有友链 · 在「编辑资料」里添加" : "TA 还没有友链"}</p>`;
    return `<ul class="links">${list.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer nofollow">${PX.icon("share", 12)}${esc(l.name)}</a></li>`).join("")}</ul>`;
  }

  // ---- charms: the counter gives them; here they hang from a rail, and I choose which ----
  const charmInfo = () => window.__shop.charms();
  const myShown = () => charmInfo()?.shown || [];
  const charmName = (key) => charmInfo()?.drinks.find((d) => d.key === key)?.name || "";
  const STR = [22, 36, 28, 42, 30]; // string lengths, so the charms hang at different heights
  function stageHtml(keys, mine) {
    const list = keys.filter((k) => charmName(k));
    if (!list.length) {
      return `<div class="charm-rail" aria-hidden="true"><i></i><i></i></div>
        <p class="charm-empty">${mine ? `还没有挂件 · 在一楼柜台买杯喝的，就会送一个` : "TA 还没有挂上挂件"}</p>`;
    }
    return `<div class="charm-rail" aria-hidden="true"><i></i><i></i></div>` + list.map((k, i) => {
      const L = STR[i % STR.length];
      return `<div class="charm" data-k="${k}" data-len="${L}" style="left:${((i + 1) / (list.length + 1)) * 100}%;--d:${i * 70}ms">
        <div class="charm-swing" style="--len:${L - 2}px"><i class="charm-str" style="height:${L}px"></i>
          <button class="charm-body" type="button" data-ck="${k}" aria-label="${esc(charmName(k))} 挂件"></button></div>
        <span class="charm-tip">${esc(charmName(k))}</span></div>`;
    }).join("");
  }
  function paintCharms() {
    feedEl.querySelectorAll("[data-ck]").forEach((el) => {
      if (el.firstChild) return;
      const cv = window.__shop.charmCanvas(el.dataset.ck, el.classList.contains("cg-art") ? 2 : 3);
      if (cv) el.appendChild(cv);
    });
  }
  // the hanging motion: the string (a1) swings like a pendulum whose speed depends on its length,
  // and the charm (a2) lags behind the string's acceleration, which gives it its weight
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

  // ---------- my forum avatar ----------
  function redrawMe() {
    renderPeek();
    if (!st.open) return;
    const top = $(".feed-scroll", feedEl)?.scrollTop || 0;
    renderShell();
    const sc = $(".feed-scroll", feedEl);
    if (sc) sc.scrollTop = top;
  }

  // on connecting: the server's choice wins (it follows an X account across devices); a browser that chose
  // one before avatars were kept on the server hands its choice over once
  async function syncMyAv() {
    try {
      const d = await request("profile");
      st.mineData = d;
      const server = d.profile.author.av;
      if (server && server !== st.myAv && avKey(server) === server) {
        st.myAv = server;
        try { localStorage.setItem("fs_feed_av", server); } catch {}
        redrawMe();
      } else if (!server && st.myAv !== ME.av) {
        await request("avatar", { av: st.myAv });
      }
    } catch {}
  }

  // ---------- 编辑资料: one pixel window for everything on my profile ----------
  // Four sections side by side (头像 · 昵称 · 挂件 · 友链); nothing is sent until 保存, and 取消 drops it all.
  // The avatar section keeps its three ways in: a preset, the 16 x 16 board, or a picture through pixelize.js.
  const avLayer = document.createElement("div");
  avLayer.className = "composer-layer av-layer";
  avLayer.hidden = true;
  document.body.appendChild(avLayer);
  let onAvPaste = null;
  const LINKS_MAX = 8;
  function closeAvEditor() {
    avLayer.hidden = true;
    avLayer.innerHTML = "";
    if (onAvPaste) document.removeEventListener("paste", onAvPaste);
    onAvPaste = null;
  }
  function openProfileEditor(section = "avatar") {
    closeAvEditor();
    ME.name = window.__shop.name();
    const mine = st.mineData?.profile;
    // what is being edited; compared with these starting values on save
    const start = { av: st.myAv, name: ME.name, links: (mine?.links || []).map((l) => ({ ...l })), shown: [...myShown()] };
    let name = start.name;
    const links = start.links.map((l) => ({ ...l }));
    const shown = [...start.shown];
    // the avatar: a preset or my saved drawing, or "draft" once the board has been drawn on or a picture imported
    const drawn = savedDrawing();
    const choices = drawn ? [...AV_KEYS, drawn] : AV_KEYS;
    let sel = st.myAv;
    const first = PX.AVATARS[avKey(st.myAv)];
    const px = first && validRows(first.rows) ? first.rows.map((r) => [...r]) : Array.from({ length: AV_N }, () => Array(AV_N).fill("."));
    let bg = first ? PXIZE.closestHex(first.bg, AV_BGS) : AV_BGS[0];
    let ink = "k";
    let avMode = "preset";
    const SC = 12;
    const SECTIONS = [["avatar", "头像"], ["name", "昵称"], ["charms", "挂件"], ["links", "友链"]];
    const MODES = [["preset", "预设"], ["draw", "画板"], ["import", "导入图片"]];
    const c = charmInfo();
    const owned = c ? c.drinks.filter((d) => c.owned[d.key]) : [];
    avLayer.innerHTML = `
      <form class="composer avwin pw c-sun" role="dialog" aria-modal="true" aria-labelledby="avw-t" novalidate>
        <div class="pw-title"><span class="pw-badge">${PX.icon("face", 18)}</span><span class="pw-name" id="avw-t">编辑资料</span><span class="pw-sub">PROFILE</span><span class="pw-seam"></span>
          <span class="pw-keys"><button type="button" class="pw-key" data-d="cancel" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
        <div class="pw-body">
          <div class="who"><span class="avd-prev"></span><span><b class="pe-name"></b> <span class="muted">${uid(ME)}</span><br /><span class="muted">${ME.handle ? "X 账号 @" + esc(ME.handle) + " 不会因此改变" : "动态、评论和主页都用这份资料"}</span></span></div>
          <div class="ptabs" role="tablist">${SECTIONS.map(([k, n]) => `<button type="button" class="ptab" role="tab" data-s="${k}" aria-selected="${k === section}">${n}</button>`).join("")}</div>

          <div class="pe-pane" data-pane="avatar">
            <div class="pe-modes" role="group" aria-label="头像来源">${MODES.map(([k, n]) => `<button type="button" class="tog" data-m="${k}" aria-pressed="${k === avMode}">${n}</button>`).join("")}</div>
            <div class="avw-pane" data-mode="preset"><div class="avs">${choices.map((k) => `<button type="button" data-av="${esc(k)}" aria-pressed="${k === sel}" title="${esc(PX.AVATARS[avKey(k)].name)}">${avHtml(k, 32)}</button>`).join("")}</div></div>
            <div class="avw-pane av-draw" data-mode="draw">
              <div class="avd-main">
                <canvas width="${AV_N * SC}" height="${AV_N * SC}" aria-label="头像画板，16 × 16 格"></canvas>
                <div class="avd-side">
                  <span class="avd-cap">底色</span>
                  <div class="avd-bgs">${AV_BGS.map((x) => `<button type="button" data-bg="${x}" style="background:${x}" aria-label="底色 ${x}" aria-pressed="${x === bg}"></button>`).join("")}</div>
                  <button type="button" class="pb sm" data-d="clear">清空</button>
                </div>
              </div>
              <div class="avd-inks">${AV_INKS.map((ch) => `<button type="button" data-ink="${ch}" style="background:${PX.PAL[ch]}" aria-label="颜色 ${PX.PAL[ch]}" aria-pressed="${ch === ink}"></button>`).join("")}<button type="button" data-ink="." class="erase" aria-label="橡皮" aria-pressed="false">✕</button></div>
            </div>
            <div class="avw-pane" data-mode="import">
              <button type="button" class="avw-drop" data-d="import">${PX.icon("post", 24)}<span>选择图片 · 拖到这里 · 或直接粘贴</span><small>自动变成 16 × 16 像素头像</small></button>
              <input type="file" accept="image/*" hidden />
              <div class="avd-imp" hidden>
                <span class="avw-src"></span>
                <label><input type="checkbox" data-o="removeBg" checked />去背景</label>
                <label><input type="checkbox" data-o="outline" checked />描边</label>
                <label>颜色 <select data-o="colors"><option value="4">4</option><option value="6">6</option><option value="8" selected>8</option><option value="12">12</option><option value="0">全部</option></select></label>
                <button type="button" class="pb sm" data-m="draw">${PX.icon("post", 12)}去画板接着改</button>
              </div>
            </div>
          </div>

          <div class="pe-pane" data-pane="name">
            <label class="pe-field">昵称<input class="pin" id="pe-name" maxlength="12" autocomplete="off" /></label>
            <p class="muted pe-note">最多 12 个字 · 会显示在动态、评论、主页和你的名牌上</p>
          </div>

          <div class="pe-pane" data-pane="charms">
            ${!c ? `<p class="muted">柜台还在准备，请稍等</p>`
              : !owned.length ? `<p class="muted pe-note">还没有挂件 · 在一楼柜台买杯喝的，就会送一个</p>`
              : `<p class="muted pe-note pe-count"></p>
                <div class="charm-grid">${owned.map((d) => `<button type="button" class="cg" data-charm="${d.key}" aria-pressed="false" title="${esc(d.name)}">
                  <span class="cg-art" data-ck="${d.key}"></span><span>${esc(d.name)}</span><small>×${c.owned[d.key]}</small></button>`).join("")}</div>`}
          </div>

          <div class="pe-pane" data-pane="links">
            <ol class="pe-links"></ol>
            <button type="button" class="pb sm" data-d="add-link">${PX.icon("share", 12)}添加友链</button>
            <p class="muted pe-note">最多 ${LINKS_MAX} 条 · 地址以 http:// 或 https:// 开头 · 用 ↑ ↓ 调整顺序</p>
          </div>

          <p class="hint" aria-live="polite"></p>
          <div class="foot"><span class="sp"></span>
            <button type="button" class="pb" data-d="cancel">取消</button>
            <button type="submit" class="pb sage">${PX.icon("check", 12)}保存</button></div>
        </div>
      </form>`;
    avLayer.hidden = false;
    const form = $(".avwin", avLayer);
    const cv = $("canvas", form);
    const g = cv.getContext("2d");
    const hint = (t, ok) => { const h = $(".hint", form); h.textContent = t; h.classList.toggle("ok", !!ok); };
    const rowsOf = () => px.map((r) => r.join(""));
    const showSection = (s) => {
      form.querySelectorAll("[data-s]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.s === s)));
      form.querySelectorAll(".pe-pane").forEach((p) => { p.hidden = p.dataset.pane !== s; });
    };
    const showMode = (m) => {
      avMode = m;
      form.querySelectorAll("[data-m]").forEach((b) => { if (b.closest(".pe-modes")) b.setAttribute("aria-pressed", String(b.dataset.m === m)); });
      form.querySelectorAll(".avw-pane").forEach((p) => { p.hidden = p.dataset.mode !== m; });
    };
    const preview = () => {
      $(".pe-name", form).textContent = name || "（未填写）";
      if (sel !== "draft") { $(".avd-prev", form).innerHTML = avHtml(sel, 48); return; }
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

    // a picture becomes a 16 x 16 drawing through the shared pixelize engine (pixelize.js), then stays editable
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
      showSection("avatar");
      showMode("import");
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

    // nickname
    const nameInput = $("#pe-name", form);
    nameInput.value = name;
    nameInput.oninput = () => { name = nameInput.value; preview(); };

    // charms: which ones hang (the counter gives them)
    const syncCharms = () => {
      form.querySelectorAll("[data-charm]").forEach((b) => b.setAttribute("aria-pressed", String(shown.includes(b.dataset.charm))));
      const n = $(".pe-count", form);
      if (n && c) n.textContent = `点一下挂上或取下 · 最多挂 ${c.showMax} 个（${shown.length}/${c.showMax}）· 挂件会挂在主页和名牌下面`;
    };
    form.querySelectorAll("[data-ck]").forEach((el) => { const x = window.__shop.charmCanvas(el.dataset.ck, 2); if (x) el.appendChild(x); });

    // friend links, in the order they show
    const linkList = $(".pe-links", form);
    const renderLinks = () => {
      linkList.innerHTML = links.map((l, i) => `<li data-i="${i}">
        <input class="pin" data-f="name" maxlength="16" placeholder="名称" value="${esc(l.name)}" aria-label="第 ${i + 1} 条友链的名称" />
        <input class="pin" data-f="url" maxlength="200" placeholder="https://" value="${esc(l.url)}" aria-label="第 ${i + 1} 条友链的地址" inputmode="url" />
        <span class="pe-link-keys"><button type="button" class="pb sm sq" data-l="up" aria-label="上移" ${i ? "" : "disabled"}>↑</button><button type="button" class="pb sm sq" data-l="down" aria-label="下移" ${i < links.length - 1 ? "" : "disabled"}>↓</button><button type="button" class="pb sm sq" data-l="del" aria-label="删除这条">${PX.icon("trash", 12)}</button></span>
      </li>`).join("") || `<li class="muted pe-empty">还没有友链</li>`;
      $("[data-d=add-link]", form).disabled = links.length >= LINKS_MAX;
    };
    linkList.oninput = (e) => {
      const li = e.target.closest("[data-i]");
      if (li && e.target.dataset.f) links[Number(li.dataset.i)][e.target.dataset.f] = e.target.value;
    };

    form.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b || b.type === "submit") return;
      if (b.dataset.s) showSection(b.dataset.s);
      else if (b.dataset.m) showMode(b.dataset.m);
      else if (b.dataset.av) {
        sel = b.dataset.av;
        form.querySelectorAll("[data-av]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        const a = PX.AVATARS[avKey(sel)];
        if (validRows(a.rows)) { a.rows.forEach((r, y) => { px[y] = [...r]; }); bg = PXIZE.closestHex(a.bg, AV_BGS); }
        form.querySelectorAll("[data-bg]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.bg === bg)));
        paint();
      }
      else if (b.dataset.ink) { ink = b.dataset.ink; form.querySelectorAll("[data-ink]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }
      else if (b.dataset.bg) { bg = b.dataset.bg; form.querySelectorAll("[data-bg]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); toDraft(); paint(); }
      else if (b.dataset.charm) {
        const k = b.dataset.charm;
        const i = shown.indexOf(k);
        if (i >= 0) shown.splice(i, 1);
        else if (shown.length < c.showMax) shown.push(k);
        else { hint(`最多挂 ${c.showMax} 个，先取下一个吧`); return; }
        hint("");
        syncCharms();
      }
      else if (b.dataset.l) {
        const i = Number(b.closest("[data-i]").dataset.i);
        if (b.dataset.l === "del") links.splice(i, 1);
        else {
          const j = b.dataset.l === "up" ? i - 1 : i + 1;
          [links[i], links[j]] = [links[j], links[i]];
        }
        renderLinks();
      }
      else if (b.dataset.d === "add-link") {
        if (links.length >= LINKS_MAX) return;
        links.push({ name: "", url: "" });
        renderLinks();
        linkList.querySelector("li:last-child [data-f=name]")?.focus();
      }
      else if (b.dataset.d === "import") file.click();
      else if (b.dataset.d === "clear") { px.forEach((r) => r.fill(".")); toDraft(); paint(); }
      else if (b.dataset.d === "cancel") closeAvEditor();
    };
    const save = $("[type=submit]", form);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (save.classList.contains("is-loading")) return;
      // check everything first, and show the section that needs fixing
      const nm = name.trim();
      if (!nm) { showSection("name"); hint("昵称不能为空"); nameInput.focus(); return; }
      const cleanLinks = links.map((l) => ({ name: l.name.trim(), url: l.url.trim() })).filter((l) => l.name || l.url);
      const bad = cleanLinks.findIndex((l) => !l.name || !/^https?:\/\/[^\s]+\.[^\s]+/i.test(l.url));
      if (bad >= 0) { showSection("links"); hint(`第 ${bad + 1} 条友链需要名称和 http(s) 开头的地址`); return; }
      let av = sel;
      if (sel === "draft") {
        if (rowsOf().every((r) => /^\.+$/.test(r))) { showSection("avatar"); hint("头像先画点什么吧"); return; }
        av = encodeAv(rowsOf(), bg);
      }
      if (avKey(av) !== av) av = ME.av;
      const changes = {};
      if (av !== start.av) changes.av = av;
      if (nm !== start.name) changes.name = nm;
      if (JSON.stringify(cleanLinks) !== JSON.stringify(start.links)) changes.links = cleanLinks;
      const charmsChanged = shown.join() !== start.shown.join();
      if (!Object.keys(changes).length && !charmsChanged) { closeAvEditor(); return; }
      save.classList.add("is-loading");
      try {
        if (Object.keys(changes).length) await request("save", changes);
      } catch (error) {
        hint(error.message);
        save.classList.remove("is-loading");
        return;
      }
      if (sel === "draft") { try { localStorage.setItem("fs_custom_av", JSON.stringify({ rows: rowsOf(), bg })); } catch {} }
      if (changes.av) { st.myAv = av; try { localStorage.setItem("fs_feed_av", av); } catch {} }
      if (changes.name) { window.__shop.setName(nm); ME.name = nm; }
      if (charmsChanged) window.__shop.setCharms(shown);
      closeAvEditor();
      toast("check", "资料已保存");
      redrawMe();
      loadMine();
    };
    avLayer.onclick = (e) => { if (e.target === avLayer) closeAvEditor(); };
    renderLinks();
    syncCharms();
    showSection(section);
    showMode(avMode);
    paint();
    setTimeout(() => $(`[data-s][aria-selected=true]`, form)?.focus(), 30);
  }

  // ---------- composer ----------
  let attach = null;
  function compose(flower) {
    ME.name = window.__shop.name();
    attach = flower || null;
    layer.hidden = false;
    layer.classList.toggle("on-feed", st.open && innerWidth > 720);
    layer.innerHTML = `
      <form class="composer pw c-blue" role="dialog" aria-modal="true" aria-labelledby="cmp-t" novalidate>
        <div class="pw-title"><span class="pw-badge">${PX.icon("post", 18)}</span><span class="pw-name" id="cmp-t">${attach ? "分享这朵花" : "写一条动态"}</span><span class="pw-sub">NEW POST</span><span class="pw-seam"></span>
          <span class="pw-keys"><button type="button" class="pw-key" data-c="cancel" aria-label="取消">${PX.icon("close", 12)}</button></span></div>
        <div class="pw-body">
          <div class="who">${avHtml(st.myAv, 32)}
            <span>${esc(ME.name)} <span class="muted">${uid(ME)}</span><br /><span class="muted">${ME.handle ? "以 X 账号发布" : "以访客身份发布"} · 头像在「我的」里可以换</span></span>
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
    form.onclick = async (e) => {
      const b = e.target.closest("[data-c]");
      if (!b) return;
      const c = b.dataset.c;
      if (c === "cancel") closeComposer();
      else if (c === "detach") { attach = null; $(".attach", form).remove(); update(); }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (send.disabled || send.classList.contains("is-loading")) return; // one post per press
      const text = ta.value.trim();
      send.classList.add("is-loading");
      send.setAttribute("aria-busy", "true");
      ta.readOnly = true;
      try {
        const signature = JSON.stringify([text, attach?.id]);
        if (form.dataset.submission !== signature) form.dataset.nonce = crypto.randomUUID();
        form.dataset.submission = signature;
        await request("post", {text, plant:attach?.id, av:st.myAv, req:form.dataset.nonce});
        const r = send.getBoundingClientRect();
        closeComposer();
        st.tab = "all";
        if (!st.open) open();
        renderShell();
        await refresh();
        petals(r.left + r.width / 2, r.top);
        toast("check", "发好啦！");
      } catch (error) {
        hint.textContent = error.message;
        ta.readOnly = false;
        send.classList.remove("is-loading");
        send.removeAttribute("aria-busy");
      }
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
  window.FlowerFeed = {
    renderFloors,
    setCurrentFloor,
    connected(you) {
      connected = true;
      ME.name = you.name;
      ME.tag = "#" + you.owner.slice(-6);
      ME.handle = you.handle;
      syncMyAv();
      if (params.has("feed")) open();
      refresh().then(async () => {
        const id = Number(params.get("feed"));
        if (!id || !st.open) return;
        if (!st.posts.some(p => p.id === id)) {
          const data = await request("list", {before:id+1});
          const target = data.posts.find(p => p.id === id);
          if (target) { st.posts.push(target); renderList(); }
        }
        feedEl.querySelector(`[data-id="${id}"]`)?.scrollIntoView({block:"center"});
      }).catch(fail);
    },
    // the bag's 编辑资料 button: the same editor as on my profile, at a section
    editProfile(section) { openProfileEditor(section); },
    // my perks changed (bought a drink, hung or took down a charm): redraw my charms where they show
    perks() {
      renderFloors(); // the greenhouse key goes once it opens for me
      const mineShown = st.open && (st.view ? st.view.of === null : st.tab === "mine");
      if (!mineShown) return;
      const stage = $(".charm-stage", feedEl);
      if (stage) stage.innerHTML = stageHtml(myShown(), true);
      paintCharms();
      startCharms();
    },
    disconnected() {
      connected = false;
      for (const r of requests.values()) { clearTimeout(r.timer); r.reject(Error("连接已断开")); }
      requests.clear();
    },
    message(m) {
      if (m.type === "feed-update") {
        if (m.op === "post" && st.open) { st.pending.push(1); syncPill(); }
        else { if (m.op === "post") { st.unread++; syncDot(); } refresh(); }
        return;
      }
      const r = requests.get(m.req);
      if (!r) return;
      requests.delete(m.req);
      clearTimeout(r.timer);
      if (m.error) r.reject(Error(m.error)); else r.resolve(m);
    },
    state() {
      $("#hud-count").textContent = window.__shop.online();
      const n = $("#feed-online");
      if (n) n.textContent = window.__shop.online();
      renderFloors();
      renderPeek();
      if (st.open && st.tab === "sys") renderList();
    },
    open,
    close,
    compose,
    profile,
    editProfile: openProfileEditor,
    share(p, info) {
      open();
      compose({ id: p.id, name: info.name, rare: info.rare || 1, art: p.art, pot: p.pot, status: p.status, by: p.plantedBy, floor: info.floor });
    },
    _st: st,
  };

  renderPeek();
})();
