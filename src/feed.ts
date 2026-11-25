import { TEMPLATES } from "./templates";
import { cleanAv } from "./avatars";

type Identity = {owner: string; name: string; handle?: string; isOwner?: boolean};
type Flower = {id: number; art: string; kind: string; status: string; pot: number; plantedBy: string; y: number};
type Row = {id: number; author: string; name: string; handle: string; av: string; at: number; body: string; flower: string; parent: number};


export function initFeed(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS feed_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, parent INTEGER NOT NULL DEFAULT 0,
    author TEXT NOT NULL, name TEXT NOT NULL, handle TEXT NOT NULL, av TEXT NOT NULL,
    at INTEGER NOT NULL, body TEXT NOT NULL, flower TEXT NOT NULL, nonce TEXT NOT NULL,
    UNIQUE(author, nonce));
    CREATE INDEX IF NOT EXISTS feed_parent ON feed_items(parent,id);
    CREATE INDEX IF NOT EXISTS feed_author ON feed_items(author,at);
    CREATE TABLE IF NOT EXISTS feed_votes (post INTEGER, actor TEXT, PRIMARY KEY(post,actor));
    CREATE TABLE IF NOT EXISTS feed_flags (post INTEGER, actor TEXT, PRIMARY KEY(post,actor));
    CREATE TABLE IF NOT EXISTS feed_avatars (owner TEXT PRIMARY KEY, av TEXT NOT NULL, at INTEGER NOT NULL);`);
}

// shownOf(owner): the drink charms that player hangs on their profile (perks.shown)
export function handleFeed(sql: SqlStorage, who: Identity, data: Record<string, unknown>, plants: () => Flower[],
  shownOf: (owner: string) => string[] = () => []) {
  const owner = who.owner;
  const op = data.op;
  const id = Number(data.id) || 0;
  if (!owner) throw Error("请重新连接花铺");
  // the avatar someone chose most recently wins over the one saved with an older post
  const avatars = new Map<string, string>();
  const avatarOf = (author: string, fallback: string) => {
    if (!avatars.has(author)) avatars.set(author, sql.exec<{av: string}>("SELECT av FROM feed_avatars WHERE owner=?", author).toArray()[0]?.av ?? "");
    return avatars.get(author) || fallback;
  };
  function item(row: Row) {
    return {id: row.id, at: row.at, text: row.body, author: {id: row.author === owner ? "me" : "#" + row.author.slice(-6),
      name: row.name, handle: row.handle, av: avatarOf(row.author, row.av)}};
  }
  function postsBy(author: string, before: number) {
    const selected = sql.exec<Row>("SELECT * FROM feed_items WHERE parent=0 AND id<? AND (?='' OR author=?) ORDER BY id DESC LIMIT 21", before, author, author).toArray();
    const posts = selected.slice(0,20).map(row => {
      const votes = sql.exec("SELECT COUNT(*) AS n, COUNT(CASE WHEN actor=? THEN 1 END) AS mine FROM feed_votes WHERE post=?",owner,row.id).one();
      const replies = sql.exec<Row>("SELECT * FROM feed_items WHERE parent=? ORDER BY id",row.id).toArray().map(item);
      return {...item(row), kind:"user", flower:row.flower ? JSON.parse(row.flower) : null,
        flags:who.isOwner ? sql.exec("SELECT COUNT(*) AS n FROM feed_flags WHERE post=?",row.id).one().n : 0,
        liked:!!votes.mine, likes:votes.n, replies};
    });
    return {posts, more:selected.length > 20};
  }
  if (op === "list") {
    const before = Number(data.before) || Number.MAX_SAFE_INTEGER;
    return postsBy(data.mine === true ? owner : "", before);
  }
  if (op === "profile") {
    // whose: the author of a post or reply (data.of), or me. Authors are never exposed beyond their short tag.
    const of = Number(data.of) || 0;
    const row = of ? sql.exec<Row>("SELECT * FROM feed_items WHERE id=?", of).toArray()[0] : null;
    if (of && !row) throw Error("这位玩家的动态已不存在");
    const author = row ? row.author : owner;
    const latest = sql.exec<Row>("SELECT * FROM feed_items WHERE author=? ORDER BY id DESC LIMIT 1", author).toArray()[0];
    const before = Number(data.before) || Number.MAX_SAFE_INTEGER;
    const self = author === owner;
    return {profile: {
      author: {id: self ? "me" : "#" + author.slice(-6), name: self ? who.name : latest?.name ?? "路人",
        handle: self ? who.handle || "" : latest?.handle ?? "", av: avatarOf(author, latest?.av ?? "")},
      charms: shownOf(author),
      links: [], // friend links: shown as an empty section until players can add them
    }, ...postsBy(author, before)};
  }
  if (op === "avatar") {
    const av = cleanAv(data.av);
    if (!av) throw Error("这个头像用不了，换一个试试");
    sql.exec("INSERT INTO feed_avatars(owner,av,at) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET av=excluded.av, at=excluded.at", owner, av, Date.now());
    return {av};
  }
  const target = id ? sql.exec<Row>("SELECT * FROM feed_items WHERE id=? AND parent=0",id).toArray()[0] : null;
  if (op !== "post" && !target) throw Error("这条动态已不存在");
  if (op === "post" || op === "reply") {
    if (typeof data.req !== "string" || !/^[a-zA-Z0-9-]{8,64}$/.test(data.req)) throw Error("请求无效");
    if (sql.exec("SELECT id FROM feed_items WHERE author=? AND nonce=?",owner,data.req).toArray().length) return {};
    const text = typeof data.text === "string" ? data.text.normalize("NFC").replace(/[\u0000-\u0009\u000b-\u001f]/g,"").trim() : "";
    const limit = op === "post" ? 280 : 140;
    if ([...new Intl.Segmenter().segment(text)].length > limit) throw Error("文字太长了");
    const now = Date.now();
    const parent = op === "reply" ? id : 0;
    const recent = sql.exec("SELECT at FROM feed_items WHERE author=? AND at>? ORDER BY at DESC LIMIT 1",owner, now-(parent ? 5000 : 30000)).toArray();
    if (recent.length) throw Error("刚刚发过，请稍后再试");
    if (parent && Number(sql.exec("SELECT count(*) AS n FROM feed_items WHERE parent=?",id).one().n) >= 100) throw Error("这条动态的回复已满");
    let flower = null;
    if (op === "post" && data.plant) {
      const p = plants().find(p => p.id === data.plant && p.kind === "flower" && p.status === "bloom");
      if (!p) throw Error("请选择花铺中已经开放的花");
      const t = TEMPLATES.find(t => t.art === p.art);
      flower = {id:p.id, name:t?.name || "手绘花", rare:t?.rare || 1, art:p.art, pot:p.pot, status:p.status, by:p.plantedBy, floor:Math.floor((172-p.y)/70)+1};
    }
    if (!text && !flower) throw Error("请写点内容");
    const av = cleanAv(data.av) || avatarOf(owner, "") || "leaf";
    sql.exec("INSERT INTO feed_items(parent,author,name,handle,av,at,body,flower,nonce) VALUES(?,?,?,?,?,?,?,?,?)",
      parent,owner,who.name,who.handle || "",av,now,text,flower ? JSON.stringify(flower) : "",data.req);
  } else if (op === "like") {
    if (data.on === true) sql.exec("INSERT OR IGNORE INTO feed_votes VALUES(?,?)",id,owner);
    else sql.exec("DELETE FROM feed_votes WHERE post=? AND actor=?",id,owner);
  } else if (op === "report") {
    sql.exec("INSERT OR IGNORE INTO feed_flags VALUES(?,?)",id,owner);
  } else if (op === "delete") {
    if (target?.author !== owner && !who.isOwner) throw Error("只能删除自己的动态");
    sql.exec("DELETE FROM feed_items WHERE id=? OR parent=?",id,id);
    sql.exec("DELETE FROM feed_votes WHERE post=?",id);
    sql.exec("DELETE FROM feed_flags WHERE post=?",id);
  } else throw Error("未知操作");
  return {};
}
