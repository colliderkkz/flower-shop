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
  const AV_KEYS = Object.keys(PX.AVATARS);

  const ME = { id: "me", name: "路人", tag: "", av: "leaf" };
  const min = 60000;
  const requests = new Map();
  let connected = false;
  let revision = 0;
  let cursor = 0;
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
      const data = await request("list", {before:append ? cursor : 0, mine:st.tab === "mine"});
      if (ticket !== revision) return;
      const expanded = new Set(st.posts.filter(p => p.open).map(p => p.id));
      const items = data.posts.map(p => ({...p, open:expanded.has(p.id)}));
      st.posts = append ? [...st.posts, ...items] : items;
      cursor = st.posts.at(-1)?.id || 0;
      st.done = !data.more;
      renderPeek();
      if (st.open) renderList();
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
    myAv: localStorage.getItem("fs_feed_av") || ME.av,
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
  const uid = (a) => a.handle ? "@" + esc(a.handle) : esc(a.id === "me" ? ME.tag : a.id);

  // ---------- rendering ----------
  function flowerCard(f) {
    f = {...f, gone: !window.__shop.plants().some(p => p.id === f.id && p.art === f.art)};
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
  function replyHtml(r) {
    const mine = r.author.id === ME.id;
    return `<div class="reply ${mine ? "mine" : ""}">${PX.avatar(mine ? st.myAv : r.author.av, 20)}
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
    return `<article class="post" data-id="${p.id}">
      ${PX.avatar(mine ? st.myAv : p.author.av, 32)}
      <div class="post-head"><span class="name">${esc(mine ? ME.name : p.author.name)}</span><span class="uid">${uid(p.author)}</span>${p.flags ? `<span class="chip">举报 ${p.flags}</span>` : ""}${mine ? `<span class="chip sage">我</span>` : ""}<time datetime="${new Date(p.at).toISOString()}">${ago(p.at)}</time></div>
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
        <form class="reply-form" data-reply="${p.id}"><input class="pin" maxlength="560" placeholder="回复 ${esc(mine ? "大家" : p.author.name)}…" aria-label="写回复" />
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
    const items = timeline().filter(p => st.tab === "all" || (st.tab === "sys" ? p.kind === "sys" : p.author?.id === ME.id));
    if (!items.length) return emptyHtml();
    return items.map(postHtml).join("") +
      (st.tab === "sys" ? `<div class="end">— 到底啦 —</div>`
        : st.done ? `<div class="end">— 花铺开张的第一天 —</div>`
        : `<div class="feed-loading" aria-live="polite"><span class="pspin"></span>正在翻找更早的动态…</div>`);
  }

  function renderShell() {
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
      <div class="feed-prompt">${PX.avatar(st.myAv, 24)}<button class="fake-input" data-act="compose"><span class="caret"></span>今天花铺里发生了什么？</button>
        <button class="pb sage sq" data-act="compose" aria-label="发布动态">${PX.icon("post", 12)}</button></div>
      <div class="feed-scroll" tabindex="-1">
        <div class="feed-new" hidden><button class="pb sun sm" data-act="show-new">${PX.icon("sprout", 12)}<span></span></button></div>
        <div class="feed-list" role="feed" aria-busy="false"></div>
      </div>
      <div class="pw-status" aria-hidden="true">
        <span>${PX.icon("face", 12)}在花铺 <b id="feed-online">${window.__shop.online()}</b></span><span class="grow">${PX.icon("feed", 12)}花铺动态</span><span id="feed-clock"></span>
      </div>`;
    const ck = $("#feed-clock", feedEl);
    if (ck) { const d = new Date(); ck.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
    renderList();
  }
  function renderList(keepScroll = true) {
    const sc = $(".feed-scroll", feedEl);
    const top = sc.scrollTop;
    const list = $(".feed-list", feedEl);
    const active = document.activeElement;
    const reply = active?.closest("[data-reply]");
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
        : `<button class="row" data-p="open">${PX.avatar(p.author.av, 20)}<span class="txt"><b>${esc(p.author.name)}</b><span>${esc(p.text)}</span></span><span class="meta">${PX.icon("heart" + (p.liked ? "" : "-off"), 12)}${p.likes || ""}</span></button>`).join("")}</div>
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
    floorsEl.innerHTML = `<div class="cap">楼层导览</div>` + fl.map((f) => `<button class="fl ${f.key === "green" ? "gh" : ""}" data-k="${f.k}" aria-current="${f.k === currentFloor}" aria-label="${f.k + 1} 楼 ${f.name}，${f.count} 盆花">
      <span class="n">${f.k + 1}F</span><span>${f.name}</span><span class="c">${f.count ? PX.icon("sprout", 12) + f.count : ""}</span></button>`).join("");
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
    const t = e.target.closest("[data-act], [data-tab], .fcard, [data-go]");
    if (!t) return;
    if (t.dataset.tab) {
      st.tab = t.dataset.tab;
      refresh();
      feedEl.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === st.tab)));
      $(".feed-scroll", feedEl).scrollTop = 0;
      renderList(false);
      return;
    }
    if (t.classList.contains("fcard")) {
      if (t.classList.contains("gone")) return;
      locate(Number(t.dataset.plant));
      return;
    }
    const act = t.dataset.act;
    const post = st.posts.find((p) => p.id === Number(t.closest("[data-id]")?.dataset.id));
    if (act === "fold") { const f = feedEl.classList.toggle("folded"); t.setAttribute("aria-expanded", String(!f)); }
    else if (act === "close") close();
    else if (act === "compose") compose();
    else if (act === "show-new") showNew();
    else if (act === "like" && post) like(post, t);
    else if (act === "reply" && post) { post.open = !post.open; renderList(); if (post.open) $(`[data-reply="${post.id}"] input`, feedEl)?.focus(); }
    else if (act === "more" && post) menu(post, t);
  });
  feedEl.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.dataset.go) { e.preventDefault(); e.target.click(); }
  });
  feedEl.addEventListener("submit", async (e) => {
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
    m.style.left = Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth) + "px";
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
    if (st.tab === "sys" || st.loading || st.done) return;
    if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 120) refresh(true);
  }, true);

  function showNew() { st.pending = []; refresh(); }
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
          <div class="who"><button type="button" class="avbtn" data-c="avatars" aria-label="换头像" style="border:0;background:none;padding:0;cursor:pointer">${PX.avatar(st.myAv, 32)}</button>
            <span>${esc(ME.name)} <span class="muted">${uid(ME)}</span><br /><span class="muted">${ME.handle ? "以 X 账号发布" : "以访客身份发布"} · 点头像可以换</span></span>
          </div>
          <div class="avs" hidden>${AV_KEYS.map((k) => `<button type="button" data-av="${k}" aria-pressed="${k === st.myAv}" title="${PX.AVATARS[k].name}">${PX.avatar(k, 24)}</button>`).join("")}</div>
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
      const b = e.target.closest("[data-c], [data-av]");
      if (!b) return;
      if (b.dataset.av) {
        st.myAv = b.dataset.av;
        localStorage.setItem("fs_feed_av", st.myAv);
        form.querySelectorAll("[data-av]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        $(".avbtn", form).innerHTML = PX.avatar(st.myAv, 32);
        return;
      }
      const c = b.dataset.c;
      if (c === "cancel") closeComposer();
      else if (c === "avatars") { const a = $(".avs", form); a.hidden = !a.hidden; }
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
    if (!layer.hidden) { closeComposer(); e.stopImmediatePropagation(); }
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
    share(p, info) {
      open();
      compose({ id: p.id, name: info.name, rare: info.rare || 1, art: p.art, pot: p.pot, status: p.status, by: p.plantedBy, floor: info.floor });
    },
    _st: st,
  };

  renderPeek();
})();
