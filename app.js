/* be-Production-studio — v0.6
   One page app. Reads and writes a production folder on the user's computer
   (File System Access API, Chrome/Edge). All project data lives in <folder>/project.json. */
'use strict';

const SECTIONS = [
  { id: 'overview',   label: 'סקירה' },
  { id: 'inbox',      label: 'נכנסים' },
  { id: 'requests',   label: 'בקשות לקלוד' },
  { id: 'script',     label: 'תסריט' },
  { id: 'shotlist',   label: 'שוטינג' },
  { id: 'locations',  label: 'לוקיישנים' },
  { id: 'characters', label: 'דמויות' },
  { id: 'references', label: 'רפרנסים' },
  { id: 'prompts',    label: 'ספריית פרומפטים' },
  { id: 'storyboard', label: 'סטוריבורד' },
  { id: 'stills',     label: 'יצור שוטים' },
  { id: 'video',      label: 'יצור וידאו' },
  { id: 'edit',       label: 'עריכה' },
];

const DIRS = ['00_inbox', '01_script', '02_budget', '03_shotlist', '04_locations', '05_characters',
  '06_references', '07_storyboard', '08_production', '09_edit', '10_final'];

const TOOLS = ['Higgsfield', 'ElevenLabs', 'Magnific', 'אחר'];
const SHOT_STATUS = ['לא התחיל', 'בעבודה', 'נבחר', 'מאושר'];

const S = { project: null, store: null, section: 'overview', showDrafts: {}, lb: null };

/* ---------------- helpers ---------------- */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n, w = 2) => String(n).padStart(w, '0');
const today = () => new Date().toISOString().slice(0, 10);
const extOf = (name) => (name.match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
const isVideo = (p) => /\.(mp4|mov|webm|m4v)$/i.test(p);
const safeName = (s) => String(s).trim().replace(/[\\/:*?"<>|.]+/g, ' ').replace(/\s+/g, '_');
const ils = (v) => '₪' + (Math.round(v * 100) / 100).toLocaleString('he-IL');

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

/* ---------------- stores ---------------- */
class FsStore {
  constructor(root) { this.root = root; this.urls = new Map(); this.demo = false; }
  async dir(path, create = true) {
    let d = this.root;
    for (const part of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create });
    return d;
  }
  split(path) { const i = path.lastIndexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; }
  async exists(path) { try { await this.fileHandle(path, false); return true; } catch { return false; } }
  async fileHandle(path, create) { const [d, f] = this.split('/' + path); return (await this.dir(d, create)).getFileHandle(f, { create }); }
  async readText(path) { return (await (await this.fileHandle(path, false)).getFile()).text(); }
  async file(path) { return (await this.fileHandle(path, false)).getFile(); }
  async write(path, data) {
    const w = await (await this.fileHandle(path, true)).createWritable();
    await w.write(data); await w.close(); this.urls.delete(path);
  }
  async copy(src, dst) { await this.write(dst, await (await this.fileHandle(src, false)).getFile()); }
  async remove(path) { const [d, f] = this.split('/' + path); try { await (await this.dir(d, false)).removeEntry(f); } catch {} this.urls.delete(path); }
  async list(path) { const out = []; try { for await (const [n, h] of (await this.dir(path, false)).entries()) if (h.kind === 'file') out.push(n); } catch {} return out; }
  async url(path) {
    if (!path) return '';
    if (this.urls.has(path)) return this.urls.get(path);
    try { const u = URL.createObjectURL(await (await this.fileHandle(path, false)).getFile()); this.urls.set(path, u); return u; }
    catch { return ''; }
  }
}

class MemStore {
  constructor() { this.files = new Map(); this.urls = new Map(); this.demo = true; }
  async dir() {}
  async exists(p) { return this.files.has(p); }
  async readText(p) { const b = this.files.get(p); if (!b) throw new Error('missing'); return b.text(); }
  async file(p) { const b = this.files.get(p); return new File([b], p.split('/').pop(), { type: b.type }); }
  async write(p, data) { this.files.set(p, data instanceof Blob ? data : new Blob([data])); this.urls.delete(p); }
  async copy(a, b) { this.files.set(b, this.files.get(a)); this.urls.delete(b); }
  async remove(p) { this.files.delete(p); this.urls.delete(p); }
  async list(path) { const pre = path.replace(/\/?$/, '/'); return [...this.files.keys()].filter((k) => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map((k) => k.slice(pre.length)); }
  async url(p) {
    if (!p || !this.files.has(p)) return '';
    if (!this.urls.has(p)) this.urls.set(p, URL.createObjectURL(this.files.get(p)));
    return this.urls.get(p);
  }
}

/* IndexedDB: remember the last opened folder */
const idb = {
  db() { return new Promise((res, rej) => { const r = indexedDB.open('be-studio', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async get(k) { const db = await this.db(); return new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }); },
  async set(k, v) { const db = await this.db(); return new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; }); },
};

/* ---------------- project model ---------------- */
function emptyProject(name) {
  return {
    app: 'be-Production-studio', version: 1, name, created: today(),
    currency: 'ILS', budget: 0, creditPrice: { Higgsfield: 0, ElevenLabs: 0, Magnific: 0, 'אחר': 0 },
    counter: 0,
    script: { file: '', text: '', scenes: [] },
    shots: [], locations: [], characters: [], references: [], takes: [], timeline: [],
    prompts: [], requests: [],
  };
}

async function save() {
  const p = S.project;
  if (!S.store.demo && S.lastMod) {
    // Never overwrite changes someone else (Claude) wrote to project.json since we loaded it.
    const m = await projectMtime();
    if (m > S.lastMod) { await reloadIfChanged(true); toast('ההפקה עודכנה מבחוץ בינתיים, לכן הפעולה האחרונה לא נשמרה. נסה שוב.'); throw new Error('stale'); }
  }
  p.updated = new Date().toISOString();
  const json = JSON.stringify(p, null, 2);
  if (!S.store.demo && await S.store.exists('project.json')) await S.store.copy('project.json', 'project.bak.json');
  await S.store.write('project.json', json);
  if (!S.store.demo) S.lastMod = await projectMtime();
}

function parseScript(text) {
  const re = /^\s*(?:\d+[.)]?\s*)?(פנים\/חוץ|חוץ\/פנים|פנים|חוץ|INT\.?\/EXT|EXT\.?\/INT|INT|EXT|I\/E)[.\s]+(.+)$/i;
  const scenes = []; let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(re);
    if (m) {
      const rest = m[2].trim();
      const parts = rest.split(/\s+[-–—]\s+/);
      cur = { id: 'S' + pad(scenes.length + 1), heading: line.trim(), intext: m[1], location: parts[0].trim(), time: parts.slice(1).join(' - '), text: '' };
      scenes.push(cur);
    } else if (cur) cur.text += line + '\n';
  }
  scenes.forEach((s) => (s.text = s.text.replace(/^\n+|\n+$/g, '')));
  return scenes;
}

function syncLocationsFromScenes() {
  const p = S.project;
  for (const sc of p.script.scenes) {
    if (!p.locations.find((l) => l.name === sc.location)) p.locations.push({ name: sc.location, refs: [], main: '' });
  }
}

const takeCost = (t) => (Number(t.credits) || 0) * (Number(S.project.creditPrice[t.tool]) || 0);
const takesOf = (shotId, kind) => S.project.takes.filter((t) => t.shot === shotId && t.kind === kind);
const sceneOf = (shotId) => S.project.script.scenes.find((s) => s.id === shotId.split('_')[0]);

function shotStatus(shot) {
  const sel = S.project.takes.filter((t) => t.shot === shot.id && t.selected);
  if (shot.status === 'מאושר') return 'מאושר';
  if (sel.some((t) => t.kind !== 'storyboard')) return 'נבחר';
  if (S.project.takes.some((t) => t.shot === shot.id)) return 'בעבודה';
  return shot.status || 'לא התחיל';
}

function takePaths(shotId, kind) {
  if (kind === 'storyboard') return { drafts: `07_storyboard/${shotId}/drafts`, selected: `07_storyboard/${shotId}/selected` };
  const k = kind === 'still' ? 'stills' : 'video';
  return { drafts: `08_production/${shotId}/${k}/drafts`, selected: `08_production/${shotId}/${k}/selected` };
}

async function addTake(file, { shot, kind, tool, model, credits, prompt, refs, source = 'ai' }) {
  const p = S.project;
  // AI generations (stills, video, storyboard) get the global counter. User uploads don't count
  // and get a temporary name (final naming rule for uploads not decided yet).
  const own = source === 'upload';
  const tk = takesOf(shot, kind).filter((t) => (t.source === 'upload') === own).length + 1;
  let id;
  if (own) id = `UP_${kind === 'storyboard' ? 'SB_' : ''}${shot}_${pad(tk)}`;
  else { p.counter += 1; id = `${pad(p.counter, 4)}_${shot}_TK${pad(tk)}`; }
  const name = id + (extOf(file.name) || (kind === 'video' ? '.mp4' : '.png'));
  const path = `${takePaths(shot, kind).drafts}/${name}`;
  await S.store.write(path, file);
  const take = { id, shot, kind, source: own ? 'upload' : 'ai', file: path, tool: own ? '' : tool, model: own ? '' : model, credits: own ? 0 : Number(credits) || 0, prompt: prompt || '', refs: refs || [], date: today(), selected: false, notes: '' };
  p.takes.push(take);
  return take;
}

async function selectTake(id) {
  const p = S.project; const t = p.takes.find((x) => x.id === id); if (!t) return;
  const siblings = takesOf(t.shot, t.kind);
  const { selected } = takePaths(t.shot, t.kind);
  for (const f of await S.store.list(selected)) await S.store.remove(`${selected}/${f}`);
  const wasSelected = t.selected;
  siblings.forEach((s) => (s.selected = false));
  if (!wasSelected) {
    t.selected = true;
    await S.store.copy(t.file, `${selected}/${t.file.split('/').pop()}`);
  }
  await save(); render();
  toast(wasSelected ? 'הבחירה בוטלה' : `${t.id} נבחר וממשיך הלאה`);
}

/* ---------------- opening projects ---------------- */
const APP_URL = 'https://uverez.github.io/be-production-studio/';
const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();

function frameNotice() {
  // Inside an embedded preview (e.g. the claude.ai artifact) the browser blocks folder access.
  const box = modal(`<h2>כאן אפשר רק לצפות בדמו</h2>
    <p class="muted">בתצוגה המקדימה הדפדפן חוסם גישה לתיקיות במחשב. כדי לעבוד על הפקות אמיתיות צריך לפתוח את האפליקציה עצמה (ב-Chrome) ולהתקין אותה.</p>
    <div class="actions"><a class="btn primary" href="${APP_URL}" target="_blank" rel="noopener">פתיחת האפליקציה</a><button class="btn" data-m="cancel">סגירה</button></div>`);
  box.onclick = (e) => { if (e.target.dataset.m) closeModal(); };
}

async function getRecent() { return (await idb.get('recent').catch(() => null)) || []; }
async function rememberRecent(handle, name) {
  const list = await getRecent(); const out = [{ name, folder: handle.name, handle }];
  for (const r of list) {
    let same = false; try { same = await r.handle.isSameEntry(handle); } catch { same = false; }
    if (!same) out.push(r);
  }
  await idb.set('recent', out.slice(0, 10));
}
async function forgetRecent(i) { const list = await getRecent(); list.splice(i, 1); await idb.set('recent', list); }

async function openFolder(handle) {
  if (inFrame) { frameNotice(); return; }
  if (!window.showDirectoryPicker && !handle) { toast('הדפדפן לא תומך בגישה לתיקיות. צריך Chrome או Edge.'); return; }
  try {
    handle = handle || await window.showDirectoryPicker({ mode: 'readwrite', id: 'be-studio' });
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') { toast('בלי הרשאה לתיקייה אי אפשר לפתוח את ההפקה'); return; }
    const store = new FsStore(handle);
    let project;
    if (await store.exists('project.json')) { project = JSON.parse(await store.readText('project.json')); await store.dir('00_inbox'); }
    else {
      const name = prompt(`בתיקייה "${handle.name}" אין עדיין הפקה.\nאם רצית לפתוח הפקה קיימת, לחץ ביטול ובחר את התיקייה של ההפקה עצמה.\nלפתוח כאן הפקה חדשה? שם להפקה:`, handle.name);
      if (!name) return;
      project = emptyProject(name);
      for (const d of DIRS) await store.dir(d);
    }
    edStop?.();
    project.timeline = project.timeline || []; ensureV5(project);
    S.store = store; S.project = project; S.lastMod = 0;
    S.inboxShot = null; S.lb = null;
    await refreshInbox();
    await save(); await idb.set('lastFolder', handle); await rememberRecent(handle, project.name);
    S.section = 'overview'; render();
    toast(`נפתחה ההפקה "${project.name}"`);
  } catch (e) {
    if (e.name === 'AbortError') return;
    console.error(e);
    if (e.name === 'SecurityError' || e.name === 'NotAllowedError') { frameNotice(); return; }
    toast('לא הצלחתי לפתוח את התיקייה: ' + (e.message || e.name));
  }
}

async function switchProject() {
  if (inFrame) { frameNotice(); return; }
  const list = await getRecent();
  const cur = S.store && !S.store.demo && S.store.root;
  const rows = await Promise.all(list.map(async (r, i) => {
    let isCur = false; try { isCur = !!cur && await r.handle.isSameEntry(cur); } catch { isCur = false; }
    return `<div class="recent-row${isCur ? ' cur' : ''}"><button class="btn${isCur ? '' : ' primary'}" data-m="open" data-i="${i}" ${isCur ? 'disabled' : ''}>${esc(r.name)}${isCur ? ' (פתוחה עכשיו)' : ''}</button>
      <span class="muted" dir="ltr">${esc(r.folder)}</span><button class="btn small ghost" data-m="forget" data-i="${i}" title="הסרה מהרשימה (לא מוחק כלום מהמחשב)">✕</button></div>`;
  }));
  const box = modal(`<h2>החלפת הפקה</h2>
    ${list.length ? `<div class="recent">${rows.join('')}</div>` : '<p class="muted">עוד לא נפתחו הפקות. בחר תיקיית הפקה.</p>'}
    <div class="actions"><button class="btn" data-m="other">פתיחת תיקייה אחרת…</button><button class="btn" data-m="new">הפקה חדשה</button><button class="btn" data-m="cancel">סגירה</button></div>`);
  box.onclick = async (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const m = b.dataset.m; const i = Number(b.dataset.i);
    if (m === 'forget') { await forgetRecent(i); closeModal(); switchProject(); return; }
    closeModal();
    if (m === 'open') await openFolder(list[i].handle);
    else if (m === 'other' || m === 'new') await openFolder();
  };
}

async function tryReopenLast() {
  const h = await idb.get('lastFolder').catch(() => null);
  if (!h) return false;
  const box = modal(`<h2>להמשיך מאיפה שעצרת?</h2><p class="muted">התיקייה האחרונה: <b>${esc(h.name)}</b></p>
    <div class="actions"><button class="btn primary" data-m="ok">פתיחה</button><button class="btn" data-m="switch">הפקה אחרת</button><button class="btn" data-m="cancel">לא עכשיו</button></div>`);
  return new Promise((res) => {
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      closeModal();
      if (m === 'ok') { await openFolder(h); res(true); } else if (m === 'switch') { await switchProject(); res(true); } else res(false);
    };
  });
}

/* ---------------- demo project ---------------- */
function demoImage(label, hue, portrait) {
  const w = portrait ? 600 : 960, h = portrait ? 800 : 540;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,28%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},55%,12%)"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <circle cx="${w * 0.7}" cy="${h * 0.35}" r="${h * 0.18}" fill="hsla(${hue},70%,70%,.25)"/>
  <rect x="0" y="${h * 0.72}" width="100%" height="${h * 0.28}" fill="rgba(0,0,0,.35)"/>
  <text x="50%" y="${h * 0.88}" fill="#fff" font-family="monospace" font-size="${portrait ? 34 : 38}" text-anchor="middle">${esc(label)}</text></svg>`;
  return new File([svg], label + '.svg', { type: 'image/svg+xml' });
}

const DEMO_SCRIPT = `פנים. דירה - לילה
נועה (30) יושבת מול מסך מחשב בחדר חשוך. אור כחול מהמסך על פניה.
נועה
עוד ניסיון אחד.

חוץ. גג בניין - שחר
נועה עומדת על קצה הגג ומסתכלת על העיר המתעוררת. רוח חזקה.

פנים. אולפן - יום
אולפן ענק וריק. במרכזו מצלמה ישנה על חצובה. נועה נכנסת לאט.`;

async function loadDemo() {
  const store = new MemStore(); S.store = store; S.lastMod = 0;
  const p = emptyProject('הפקת דמו: אור ראשון');
  p.budget = 5000; p.creditPrice = { Higgsfield: 0.35, ElevenLabs: 0.1, Magnific: 0.2, 'אחר': 0 };
  p.script.text = DEMO_SCRIPT; p.script.scenes = parseScript(DEMO_SCRIPT);
  S.project = p; syncLocationsFromScenes();
  p.characters.push({ name: 'נועה', desc: 'בת 30, יוצרת, עייפה אבל עקשנית', refs: [], main: '' });
  p.shots = [
    { id: 'S01_SH01', scene: 'S01', desc: 'נועה מול המסך, אור כחול על הפנים', size: 'CU', move: 'סטטי', characters: ['נועה'], status: '' },
    { id: 'S01_SH02', scene: 'S01', desc: 'הידיים על המקלדת', size: 'ECU', move: 'דולי איטי', characters: ['נועה'], status: '' },
    { id: 'S02_SH01', scene: 'S02', desc: 'נועה על קצה הגג, העיר מאחור', size: 'WS', move: 'רחפן מתרחק', characters: ['נועה'], status: '' },
    { id: 'S03_SH01', scene: 'S03', desc: 'האולפן הריק, המצלמה במרכז', size: 'EWS', move: 'סטטי', characters: [], status: '' },
  ];
  for (const [i, l] of p.locations.entries()) {
    const f = demoImage(l.name, 200 + i * 50, true); const path = `04_locations/${safeName(l.name)}/${f.name}`;
    await store.write(path, f); l.refs.push(path); l.main = path;
  }
  { const f = demoImage('נועה', 20, true); const path = `05_characters/נועה/${f.name}`; await store.write(path, f); p.characters[0].refs.push(path); p.characters[0].main = path; }
  for (const [i, n] of ['מודבורד 1', 'פלטת צבע', 'תאורה'].entries()) {
    const f = demoImage(n, 280 + i * 30); const path = `06_references/${f.name}`; await store.write(path, f);
    p.references.push({ file: path, title: n, tags: ['סגנון'], links: [] });
  }
  const hues = { S01: 220, S02: 30, S03: 140 };
  for (const sh of p.shots) {
    const hue = hues[sh.scene];
    const sb = await addTake(demoImage('SB ' + sh.id, hue), { shot: sh.id, kind: 'storyboard', tool: 'Higgsfield', model: 'Soul', credits: 1, prompt: 'storyboard sketch, ' + sh.desc });
    for (let k = 0; k < (sh.id === 'S01_SH01' ? 6 : 4); k++) {
      await addTake(demoImage(`${sh.id} still ${k + 1}`, hue + k * 12), { shot: sh.id, kind: 'still', tool: 'Higgsfield', model: 'Soul', credits: 2, prompt: `${sh.desc}, cinematic, 35mm, moody light` });
    }
    if (sh.scene !== 'S03') for (let k = 0; k < 2; k++) {
      let vf;
      try { const r = await fetch(`demo/${sh.id}_v${k + 1}.mp4`); if (!r.ok) throw 0; vf = new File([await r.blob()], `${sh.id}_v${k + 1}.mp4`, { type: 'video/mp4' }); }
      catch { vf = demoImage(`${sh.id} video ${k + 1}`, hue + 60 + k * 15); }
      await addTake(vf, { shot: sh.id, kind: 'video', tool: 'Higgsfield', model: 'Kling', credits: 12, prompt: `${sh.desc}, slow camera move` });
    }
    sb.selected = true;
  }
  p.takes.find((t) => t.id === '0003_S01_SH01_TK02').selected = true;
  for (const sh of ['S01_SH01', 'S01_SH02', 'S02_SH01']) takesOf(sh, 'video')[0].selected = true;
  takesOf('S03_SH01', 'still')[1].selected = true;
  p.timeline = p.shots.map((sh) => takesOf(sh.id, 'video').find((t) => t.selected) || takesOf(sh.id, 'still').find((t) => t.selected))
    .filter(Boolean).map((t) => ({ take: t.id, in: 0, out: null, full: STILL_DUR }));
  for (const c of p.timeline) c.full = await probeDuration(clipTake(c).file);
  for (const [i, sh] of ['S01_SH02', 'S03_SH01'].entries()) {
    const f = demoImage(`higgsfield_download_${i + 1}`, 300 + i * 40); await store.write(`00_inbox/hf_${sh}_${i + 1}.svg`, f);
  }
  p.shots[1].lastPrompt = { still: 'hands on a keyboard, extreme close-up, blue screen light, cinematic, 35mm' };
  p.prompts = [
    { id: 'P01', title: 'סגנון כללי', cat: 'סגנון', text: 'Photorealistic live-action cinema, ARRI Alexa, anamorphic lens, natural cinematic grade, subtle film grain, no CGI look.', created: today() },
    { id: 'P02', title: 'אור כחול של מסך', cat: 'תאורה', text: 'Cold blue monitor light on the face, dark room, soft falloff, practical light only.', created: today() },
    { id: 'P03', title: 'נועה', cat: 'דמויות', text: 'Noa, a 30-year-old woman, tired but stubborn eyes, messy dark hair, oversized grey sweater.', created: today() },
  ];
  p.requests = [
    { id: 'R001', shot: 'S01_SH01', kind: 'still', count: 4, text: 'אותו פריים, יותר קרוב לפנים, המסך משתקף בעיניים', base: '0003_S01_SH01_TK02', libs: ['P01', 'P02', 'P03'], status: 'pending', created: new Date().toISOString(), takes: [], note: '' },
    { id: 'R002', shot: 'S02_SH01', kind: 'video', count: 2, text: 'רחפן מתרחק לאט, הרוח מזיזה את השיער', base: null, libs: ['P01'], status: 'pending', created: new Date().toISOString(), takes: [], note: '' },
  ];
  await refreshInbox();
  S.section = new URLSearchParams(location.search).get('section') || 'overview'; render();
  toast('נטען פרויקט דמו. שינויים לא נשמרים לדיסק.');
}

/* ---------------- modal ---------------- */
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="box">${html}</div>`; m.classList.remove('hidden'); return $('.box', m); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });

function formValues(box) { const o = {}; box.querySelectorAll('[name]').forEach((el) => (o[el.name] = el.type === 'file' ? el.files : el.value)); return o; }

/* ---------------- render ---------------- */
function render() {
  const p = S.project;
  $('#project-name').textContent = p ? p.name + (S.store?.demo ? ' (דמו)' : '') : '';
  const counts = p ? {
    script: p.script.scenes.length, shotlist: p.shots.length, locations: p.locations.length, characters: p.characters.length,
    references: p.references.length, storyboard: p.takes.filter((t) => t.kind === 'storyboard').length,
    stills: p.takes.filter((t) => t.kind === 'still').length, video: p.takes.filter((t) => t.kind === 'video').length, edit: (p.timeline || []).length, requests: (p.requests || []).filter((r) => r.status === 'pending').length || '', prompts: (p.prompts || []).length || '', inbox: (S.inboxFiles || []).length || '',
  } : {};
  $('#nav').innerHTML = SECTIONS.map((s) => `<button class="${S.section === s.id ? 'active' : ''}" data-action="nav" data-id="${s.id}" ${p ? '' : 'disabled'}>
    <span>${s.label}</span><span class="count">${counts[s.id] ?? ''}</span></button>`).join('');
  $('#section-title').textContent = p ? SECTIONS.find((s) => s.id === S.section).label : 'ברוך הבא';
  renderCost();
  const v = $('#view');
  if (!p) { v.innerHTML = welcome(); return; }
  v.innerHTML = VIEWS[S.section]();
  hydrateMedia(v);
  if (S.section === 'edit' && (p.timeline || []).length && !S.ed.playing) edShow(S.ed.sel >= 0 ? S.ed.sel : 0, false);
}

function renderCost() {
  const p = S.project; const el = $('#cost');
  if (!p) { el.innerHTML = ''; return; }
  const total = p.takes.reduce((a, t) => a + takeCost(t), 0);
  const pct = p.budget ? Math.min(100, (total / p.budget) * 100) : 0;
  el.innerHTML = `<span>עלות AI עד כה: <b>${ils(total)}</b></span>
    ${p.budget ? `<span class="bar" title="${pct.toFixed(0)}% מהתקציב"><i style="width:${pct}%"></i></span><span>מתוך ${ils(p.budget)}</span>` : ''}
    <button class="btn small" data-action="settings">הגדרות</button>`;
}

async function hydrateMedia(root) {
  for (const el of root.querySelectorAll('[data-src]')) {
    const u = await S.store.url(el.dataset.src);
    if (u) el.src = el.tagName === 'VIDEO' ? u + '#t=0.3' : u;
  }
}

function welcome() {
  return `<div class="empty" style="max-width:640px;margin:40px auto">
    <h2 style="color:var(--text)">be-Production-studio</h2>
    <p>ניהול הפקה מתסריט ועד מוצר סופי. כל החומרים נשמרים בתיקיית ההפקה במחשב שלך, והאפליקציה מציגה ומסדרת אותם.</p>
    <div class="toolbar" style="justify-content:center">
      <button class="btn primary" data-action="new-project">הפקה חדשה</button>
      <button class="btn" data-action="switch-project">פתיחת הפקה קיימת</button>
      <button class="btn" data-action="demo">לנסות על פרויקט דמו</button>
    </div>
    ${window.showDirectoryPicker ? '' : '<p style="color:var(--red)">הדפדפן הזה לא תומך בגישה לתיקיות. אפשר לנסות את הדמו, אבל לעבודה אמיתית צריך Chrome או Edge.</p>'}
  </div>`;
}

function thumb(t, opts = {}) {
  const vid = isVideo(t.file);
  const media = vid ? `<video data-src="${esc(t.file)}" muted loop preload="metadata"></video><span class="play">▶</span>` : `<img data-src="${esc(t.file)}" alt="">`;
  const c = takeCost(t);
  return `<div class="thumb ${t.selected ? 'selected' : ''} ${opts.portrait ? 'portrait' : ''}" data-action="lightbox" data-take="${esc(t.id)}">
    ${media}<span class="tag">${esc(t.id)}</span>
    ${c ? `<span class="cost-tag">${ils(c)}</span>` : ''}
    ${t.prompt ? `<span class="copy-tag" data-action="copy-prompt" data-take="${esc(t.id)}" title="${esc(t.prompt.slice(0, 300))}">העתקת פרומפט</span>` : ''}
    <span class="pick" data-action="select" data-take="${esc(t.id)}" title="בחירה">${t.selected ? '✓' : ''}</span></div>`;
}

const VIEWS = {
  overview() {
    const p = S.project;
    const total = p.takes.reduce((a, t) => a + takeCost(t), 0);
    const drafts = p.takes.filter((t) => !t.selected).reduce((a, t) => a + takeCost(t), 0);
    const byStatus = SHOT_STATUS.map((st) => [st, p.shots.filter((s) => shotStatus(s) === st).length]);
    const byScene = p.script.scenes.map((sc) => [sc, p.takes.filter((t) => t.shot.startsWith(sc.id + '_')).reduce((a, t) => a + takeCost(t), 0)]);
    const byTool = TOOLS.map((tl) => [tl, p.takes.filter((t) => t.tool === tl).reduce((a, t) => a + takeCost(t), 0)]).filter(([, v]) => v);
    return `<div class="stats">
      <div class="stat"><div class="v">${p.script.scenes.length}</div><div class="l">סצנות</div></div>
      <div class="stat"><div class="v">${p.shots.length}</div><div class="l">שוטים</div></div>
      <div class="stat"><div class="v">${p.takes.filter((t) => t.kind !== 'storyboard').length}</div><div class="l">טייקים שנוצרו</div></div>
      <div class="stat"><div class="v">${ils(total)}</div><div class="l">עלות AI כוללת</div></div>
      <div class="stat"><div class="v">${ils(drafts)}</div><div class="l">מתוכה על דרפטים</div></div>
    </div>
    <div class="card"><h3>סטטוס שוטים</h3><div class="chips">${byStatus.map(([s, n]) => `<span class="pill">${s}: ${n}</span>`).join('')}</div></div>
    <div class="card"><h3>עלות לפי סצנה</h3><table>${byScene.map(([sc, v]) => `<tr><td style="width:70px;direction:ltr">${sc.id}</td><td>${esc(sc.heading)}</td><td>${ils(v)}</td></tr>`).join('') || '<tr><td class="muted">אין עדיין סצנות</td></tr>'}</table></div>
    <div class="card"><h3>עלות לפי כלי</h3><table>${byTool.map(([tl, v]) => `<tr><td>${tl}</td><td>${ils(v)}</td></tr>`).join('') || '<tr><td class="muted">אין עדיין עלויות. מחיר קרדיט לכל כלי נקבע בהגדרות.</td></tr>'}</table></div>`;
  },

  script() {
    const sc = S.project.script;
    if (!sc.text) return `<div class="empty">עוד אין תסריט בהפקה.<br>
      <button class="btn primary" data-action="script-edit">הדבקת טקסט התסריט</button>
      <button class="btn" data-action="script-file">טעינת קובץ (txt / fountain)</button></div>`;
    return `<div class="toolbar"><button class="btn" data-action="script-edit">עריכת התסריט</button>
      <button class="btn" data-action="script-file">טעינת קובץ</button><span class="spacer"></span>
      <span class="muted">${sc.scenes.length} סצנות זוהו${sc.file ? ' · ' + esc(sc.file) : ''}</span></div>
      <div class="script-wrap"><div class="scene-list card">${sc.scenes.map((s) => `<a href="#${s.id}">${s.id} · ${esc(s.location)}</a>`).join('')}</div>
      <div>${sc.scenes.map((s) => `<div class="scene-block" id="${s.id}"><div class="scene-head">${s.id} · ${esc(s.heading)}</div><div class="scene-text">${esc(s.text)}</div></div>`).join('')
        || `<div class="scene-text">${esc(sc.text)}</div><p class="muted">לא זוהו כותרות סצנה. כותרת סצנה מתחילה ב"פנים." או "חוץ." (או INT. / EXT.).</p>`}</div></div>`;
  },

  shotlist() {
    const p = S.project;
    if (!p.script.scenes.length) return `<div class="empty">כדי לבנות שוטינג צריך קודם תסריט עם סצנות.<br><button class="btn primary" data-action="nav" data-id="script">לתסריט</button></div>`;
    const rows = p.script.scenes.map((sc) => {
      const shots = p.shots.filter((s) => s.scene === sc.id);
      return `<tr class="scene-row"><td colspan="7">${sc.id} · ${esc(sc.heading)}</td><td><button class="btn small" data-action="add-shot" data-scene="${sc.id}">+ שוט</button></td></tr>` +
        shots.map((s) => `<tr data-shot="${s.id}">
          <td style="direction:ltr;font-family:monospace;color:var(--accent)">${s.id}</td>
          <td><input data-field="desc" value="${esc(s.desc)}" placeholder="תיאור השוט"></td>
          <td style="width:90px"><input data-field="size" value="${esc(s.size)}" placeholder="WS / CU"></td>
          <td style="width:120px"><input data-field="move" value="${esc(s.move)}" placeholder="תנועה"></td>
          <td style="width:140px"><input data-field="characters" value="${esc((s.characters || []).join(', '))}" placeholder="דמויות"></td>
          <td>${esc(sc.location)}</td>
          <td><span class="pill">${shotStatus(s)}</span></td>
          <td><button class="btn small ghost" data-action="del-shot" data-shot="${s.id}" title="מחיקת שוט">✕</button></td></tr>`).join('');
    }).join('');
    return `<table><thead><tr><th>מספר</th><th>תיאור</th><th>גודל</th><th>תנועה</th><th>דמויות</th><th>לוקיישן</th><th>סטטוס</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  },

  locations() { return entityView('locations', 'לוקיישן', '04_locations'); },
  characters() { return entityView('characters', 'דמות', '05_characters'); },

  references() {
    const p = S.project;
    const list = visibleItems('references');
    return `<div class="toolbar"><button class="btn primary" data-action="add-refs">+ הוספת רפרנסים${curFolder('references') ? ' לתיקייה' : ''}</button></div>
      ${folderBar('references')}
      ${list.length ? `<div class="grid big">${list.map(([r, i]) => `<div><div class="thumb" data-action="lightbox-file" data-file="${esc(r.file)}">
        ${isVideo(r.file) ? `<video data-src="${esc(r.file)}" muted preload="metadata"></video>` : `<img data-src="${esc(r.file)}" alt="">`}</div>
        <div style="font-size:13px;padding:6px 2px">${esc(r.title)} <span class="muted">${(r.tags || []).map(esc).join(' · ')}</span>
        ${moveBtn('references', i)}<button class="btn small ghost" data-action="del-ref" data-i="${i}">✕</button></div></div>`).join('')}</div>`
        : `<div class="empty">${curFolder('references') ? 'התיקייה ריקה. אפשר להוסיף אליה רפרנסים.' : 'אין עדיין רפרנסים' + (foldersOf('references').length ? ' בראשי' : '') + '. מודבורד, סגנון, צבע, תאורה ופריימים מסרטים.'}</div>`}`;
  },

  storyboard() {
    const p = S.project;
    if (!p.shots.length) return `<div class="empty">הסטוריבורד נבנה לפי השוטינג. אין עדיין שוטים.<br><button class="btn primary" data-action="nav" data-id="shotlist">לשוטינג</button></div>`;
    return `<div class="board">${p.shots.map((s) => {
      const sel = takesOf(s.id, 'storyboard').find((t) => t.selected) || takesOf(s.id, 'storyboard').slice(-1)[0];
      return `<div class="frame" data-drop-shot="${s.id}" data-drop-kind="storyboard">${sel ? thumb(sel) : `<div class="thumb" style="display:flex;align-items:center;justify-content:center;cursor:default"><span class="muted">אין פריים</span></div>`}
        <div class="meta"><span class="id">${s.id}</span> ${esc(s.desc)} <span class="muted">${esc(s.size)}</span><br>
        <button class="btn small" data-action="add-takes" data-kind="storyboard" data-shot="${s.id}">+ פריים</button>
        <button class="btn small accent" data-action="request" data-kind="storyboard" data-shot="${s.id}">בקשה לקלוד</button>
        ${takesOf(s.id, 'storyboard').length > 1 ? `<button class="btn small ghost" data-action="nav-shot" data-kind="storyboard" data-shot="${s.id}">כל האופציות (${takesOf(s.id, 'storyboard').length})</button>` : ''}</div></div>`;
    }).join('')}</div>${S.focusShot?.kind === 'storyboard' ? takesBlock(p.shots.find((x) => x.id === S.focusShot.shot), 'storyboard') : ''}`;
  },

  edit() { return editView(); },
  inbox() { return inboxView(); },
  requests() { return requestsView(); },
  prompts() { return promptsView(); },
  stills() { return productionView('still'); },
  video() { return productionView('video'); },
};

function entityView(key, noun, dir) {
  const list = visibleItems(key);
  return `<div class="toolbar"><button class="btn primary" data-action="add-entity" data-key="${key}">+ ${noun} חדש${key === 'characters' ? 'ה' : ''}</button>
    ${key === 'locations' ? '<span class="muted">לוקיישנים נוצרים אוטומטית מכותרות הסצנות בתסריט</span>' : ''}</div>
    ${folderBar(key)}
    ${list.length ? list.map(([e, i]) => {
      const scenes = key === 'locations' ? S.project.script.scenes.filter((s) => s.location === e.name) : S.project.shots.filter((s) => (s.characters || []).includes(e.name));
      return `<div class="card entity"><div class="main-img">${e.main ? `<img data-src="${esc(e.main)}" alt="">` : 'אין תמונה נבחרת'}</div>
      <div><h3>${esc(e.name)}</h3><div class="sub">${esc(e.desc || '')}</div>
        <div class="chips">${scenes.map((s) => `<span class="pill">${s.id}</span>`).join('') || '<span class="muted" style="font-size:13px">לא משויך עדיין לסצנות</span>'}</div>
        <div class="grid">${(e.refs || []).map((r) => `<div class="thumb portrait ${r === e.main ? 'selected' : ''}" data-action="lightbox-file" data-file="${esc(r)}">
          <img data-src="${esc(r)}" alt=""><span class="pick" data-action="entity-main" data-key="${key}" data-i="${i}" data-file="${esc(r)}" title="תמונה ראשית">${r === e.main ? '✓' : ''}</span></div>`).join('')}</div>
        <div class="toolbar" style="margin-top:10px"><button class="btn small" data-action="entity-refs" data-key="${key}" data-i="${i}" data-dir="${dir}">+ תמונות</button>${moveBtn(key, i)}</div>
      </div></div>`;
    }).join('') : `<div class="empty">${curFolder(key) ? 'התיקייה ריקה.' : `אין עדיין ${key === 'locations' ? 'לוקיישנים' : 'דמויות'}${foldersOf(key).length ? ' בראשי' : ''}.`}</div>`}`;
}

function productionView(kind) {
  const p = S.project;
  if (!p.shots.length) return `<div class="empty">היצור נבנה לפי השוטינג. אין עדיין שוטים.<br><button class="btn primary" data-action="nav" data-id="shotlist">לשוטינג</button></div>`;
  return p.script.scenes.map((sc) => {
    const shots = p.shots.filter((s) => s.scene === sc.id); if (!shots.length) return '';
    return `<h3 style="margin:18px 0 8px;color:var(--accent)">${sc.id} · ${esc(sc.heading)}</h3>` + shots.map((s) => takesBlock(s, kind)).join('');
  }).join('');
}

function takesBlock(s, kind) {
  if (!s) return '';
  const takes = takesOf(s.id, kind).slice().reverse();
  const sel = takes.find((t) => t.selected);
  const drafts = takes.filter((t) => !t.selected);
  const key = s.id + kind;
  const open = S.showDrafts[key] ?? !sel;
  const cost = takes.reduce((a, t) => a + takeCost(t), 0);
  const hint = kind === 'video' ? takesOf(s.id, 'still').find((t) => t.selected) : null;
  return `<div class="shot-block" data-drop-shot="${s.id}" data-drop-kind="${kind}"><div class="shot-head"><span class="id">${s.id}</span><span class="desc">${esc(s.desc)} ${s.size ? '· ' + esc(s.size) : ''} ${s.move ? '· ' + esc(s.move) : ''}</span>
    <span class="pill ${sel ? 'selected' : takes.length ? 'wip' : ''}">${sel ? 'נבחר <span dir="ltr">' + esc(sel.id) + '</span>' : takes.length ? takes.length + ' טייקים' : 'אין טייקים'}</span>
    ${cost ? `<span class="muted">${ils(cost)}</span>` : ''}
    ${pendingReqs(s.id, kind).length ? `<span class="pill req-pill" data-action="nav" data-id="requests" title="בקשות שמחכות לביצוע">${pendingReqs(s.id, kind).length} בקשות פתוחות</span>` : ''}
    <button class="btn small accent" data-action="request" data-kind="${kind}" data-shot="${s.id}">בקשה לקלוד</button>
    <button class="btn small" data-action="hf-prompt" data-kind="${kind}" data-shot="${s.id}">פרומפט ל-Higgsfield</button>
    <button class="btn small primary" data-action="add-takes" data-kind="${kind}" data-shot="${s.id}">+ טייקים</button><span class="muted" style="font-size:12px">או לגרור קבצים לכאן</span></div>
    ${hint ? `<div class="muted" style="font-size:13px;margin-bottom:8px">Still נבחר שישמש כ-reference: ${esc(hint.id)}</div>` : ''}
    ${sel ? `<div class="grid big">${thumb(sel)}</div>` : ''}
    ${drafts.length ? `<div class="drafts-toggle" data-action="toggle-drafts" data-key="${key}">${open ? '▾' : '▸'} דרפטים (${drafts.length})</div>
      ${open ? `<div class="grid">${drafts.map((t) => thumb(t)).join('')}</div>` : ''}` : ''}
  </div>`;
}

const ACTIONS_EXTRA = {};
/* ---------------- Higgsfield flow (step 3): prompt builder + inbox ---------------- */
const HF_URL = 'https://higgsfield.ai';
S.inboxFiles = []; S.inboxSel = new Set();

async function refreshInbox() {
  if (!S.store) return;
  const names = (await S.store.list('00_inbox')).filter((n) => /\.(png|jpe?g|webp|gif|svg|mp4|mov|webm|m4v)$/i.test(n)).sort();
  S.inboxFiles = names.map((n) => `00_inbox/${n}`);
  for (const p of [...S.inboxSel]) if (!S.inboxFiles.includes(p)) S.inboxSel.delete(p);
}

function buildPrompt(shot, kind) {
  const p = S.project; const sc = sceneOf(shot.id) || {};
  const chars = (shot.characters || []).map((n) => p.characters.find((c) => c.name === n)).filter(Boolean);
  const loc = p.locations.find((l) => l.name === sc.location);
  const parts = [
    shot.desc,
    [shot.size && `${shot.size} shot`, shot.move && shot.move].filter(Boolean).join(', '),
    sc.heading && `Location: ${sc.heading}${loc?.desc ? ' (' + loc.desc + ')' : ''}`,
    chars.length && `Characters: ${chars.map((c) => c.name + (c.desc ? ' (' + c.desc + ')' : '')).join('; ')}`,
    kind === 'storyboard' ? 'Storyboard sketch, rough pencil, black and white' : kind === 'video' ? 'Cinematic camera movement, natural motion' : 'Cinematic still, film look',
  ].filter(Boolean);
  return parts.join('. ');
}

function inboxView() {
  const p = S.project; const files = S.inboxFiles;
  const opts = p.shots.map((s) => `<option value="${s.id}" ${S.inboxShot === s.id ? 'selected' : ''}>${s.id} · ${esc(s.desc).slice(0, 40)}</option>`).join('');
  return `<div class="card" style="font-size:14px">מורידים מ-Higgsfield לתיקייה <b dir="ltr">00_inbox</b> שבתוך תיקיית ההפקה. הקבצים מופיעים כאן, ומשם משייכים אותם לשוט. הרשימה מתרעננת כשחוזרים לחלון.</div>
    <div class="toolbar"><button class="btn" data-action="inbox-refresh">רענון</button>
      ${files.length ? `<button class="btn small ghost" data-action="inbox-all">${S.inboxSel.size === files.length ? 'ניקוי בחירה' : 'בחירת הכול'}</button>
      <span class="spacer"></span><span class="muted">${S.inboxSel.size} נבחרו</span>
      <select id="inbox-shot" class="btn">${opts}</select>
      <select id="inbox-kind" class="btn"><option value="auto">תמונה ל-stills / וידאו ל-video</option><option value="storyboard" ${S.inboxKind === 'storyboard' ? 'selected' : ''}>לסטוריבורד</option></select>
      <button class="btn primary" data-action="inbox-assign" ${S.inboxSel.size ? '' : 'disabled'}>שיוך לשוט</button>` : ''}</div>
    ${files.length ? `<div class="grid">${files.map((f) => `<div class="thumb ${S.inboxSel.has(f) ? 'selected' : ''}" data-action="inbox-toggle" data-file="${esc(f)}" style="cursor:pointer">
        ${isVideo(f) ? `<video data-src="${esc(f)}" muted preload="metadata"></video><span class="play">▶</span>` : `<img data-src="${esc(f)}" alt="">`}
        <span class="tag">${esc(f.split('/').pop())}</span><span class="pick">${S.inboxSel.has(f) ? '✓' : ''}</span></div>`).join('')}</div>`
      : `<div class="empty">תיבת הנכנסים ריקה.<br><span style="font-size:13px">ב-Higgsfield, הורד את התוצאות לתיקייה 00_inbox של ההפקה.</span></div>`}`;
}

Object.assign(ACTIONS_EXTRA, {
  'hf-prompt'(d) {
    const shot = S.project.shots.find((x) => x.id === d.shot);
    const prev = (shot.lastPrompt || {})[d.kind];
    const box = modal(`<h2>פרומפט ל-Higgsfield · <span dir="ltr">${d.shot}</span></h2>
      <p class="muted" style="font-size:13px">נבנה מתיאור השוט, הלוקיישן והדמויות. אפשר לערוך. הפרומפט יישמר ויופיע אוטומטית כשתשייך את התוצאות לשוט.</p>
      <div class="field"><textarea name="prompt" dir="auto" style="min-height:140px">${esc(prev || buildPrompt(shot, d.kind))}</textarea></div>
      ${prev ? '<button class="btn small ghost" data-m="rebuild">בנייה מחדש מהשוט</button>' : ''}
      <p class="muted" style="font-size:13px">אחרי הג'ינרוט, להוריד את הקבצים לתיקייה <span dir="ltr">00_inbox</span> של ההפקה.</p>
      <div class="actions"><a class="btn primary" data-m="go" href="${HF_URL}" target="_blank" rel="noopener">העתקה ופתיחת Higgsfield</a><button class="btn" data-m="copy">העתקה בלבד</button><button class="btn" data-m="cancel">סגירה</button></div>`);
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      const ta = $('textarea', box);
      if (m === 'rebuild') { ta.value = buildPrompt(shot, d.kind); return; }
      if (m === 'go' || m === 'copy') {
        shot.lastPrompt = { ...(shot.lastPrompt || {}), [d.kind]: ta.value };
        try { await navigator.clipboard.writeText(ta.value); toast('הפרומפט הועתק'); } catch { toast('ההעתקה נחסמה. אפשר לסמן ולהעתיק ידנית'); }
        await save();
        if (m === 'copy') return;
      }
      closeModal();
    };
  },
  async 'inbox-refresh'() { await refreshInbox(); render(); },
  'inbox-toggle'(d) { S.inboxSel.has(d.file) ? S.inboxSel.delete(d.file) : S.inboxSel.add(d.file); render(); },
  'inbox-all'() { if (S.inboxSel.size === S.inboxFiles.length) S.inboxSel.clear(); else S.inboxFiles.forEach((f) => S.inboxSel.add(f)); render(); },
  async 'inbox-assign'() {
    const shot = $('#inbox-shot').value; const mode = $('#inbox-kind').value;
    const paths = [...S.inboxSel];
    const groups = {};
    for (const p of paths) { const k = mode === 'storyboard' ? 'storyboard' : isVideo(p) ? 'video' : 'still'; (groups[k] = groups[k] || []).push(p); }
    const kinds = Object.keys(groups);
    const next = async (i) => {
      if (i >= kinds.length) return;
      const k = kinds[i]; const files = [];
      for (const p of groups[k]) files.push(await S.store.file(p));
      ACTIONS['add-takes']({ shot, kind: k }, null, files, {
        onDone: async () => {
          for (const p of groups[k]) { await S.store.remove(p); S.inboxSel.delete(p); }
          await refreshInbox(); setTimeout(() => next(i + 1), 50);
        },
      });
    };
    next(0);
  },
});

document.addEventListener('change', (e) => { if (e.target.id === 'inbox-shot') S.inboxShot = e.target.value; if (e.target.id === 'inbox-kind') S.inboxKind = e.target.value; });
window.addEventListener('focus', async () => { if (S.project && S.store) { const before = S.inboxFiles.length; await refreshInbox(); if (S.inboxFiles.length !== before) { render(); if (S.inboxFiles.length > before) toast(`${S.inboxFiles.length - before} קבצים חדשים בתיבת הנכנסים`); } } });

/* ---------------- edit timeline (step 4) ---------------- */
const STILL_DUR = 3;
const PX_PER_SEC = 36;
S.ed = { sel: -1, playing: false, timer: null, cur: -1 };
const clipTake = (c) => S.project.takes.find((t) => t.id === c.take);
const clipIn = (c) => Number(c.in) || 0;
const clipOut = (c) => (c.out != null && c.out !== '' ? Number(c.out) : (c.full ?? STILL_DUR));
const clipDur = (c) => Math.max(0.1, clipOut(c) - clipIn(c));
const fmtT = (sec) => { const m = Math.floor(sec / 60); const s2 = sec - m * 60; return `${m}:${s2.toFixed(1).padStart(4, '0')}`; };

async function probeDuration(path) {
  if (!isVideo(path)) return STILL_DUR;
  const u = await S.store.url(path);
  return new Promise((res) => {
    const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => res(isFinite(v.duration) && v.duration > 0 ? v.duration : STILL_DUR);
    v.onerror = () => res(STILL_DUR); setTimeout(() => res(STILL_DUR), 4000); v.src = u;
  });
}

async function buildTimeline() {
  const p = S.project; const clips = [];
  for (const sh of p.shots) {
    const pick = takesOf(sh.id, 'video').find((t) => t.selected) || takesOf(sh.id, 'still').find((t) => t.selected);
    if (pick) clips.push({ take: pick.id, in: 0, out: null, full: await probeDuration(pick.file) });
  }
  p.timeline = clips; S.ed.sel = -1; await save(); render();
  const missing = p.shots.length - clips.length;
  toast(`נבנה רצף של ${clips.length} שוטים${missing ? `. ל-${missing} שוטים אין עדיין טייק נבחר` : ''}`);
}

function editView() {
  const p = S.project; const tl = p.timeline || [];
  const total = tl.reduce((a, c) => a + clipDur(c), 0);
  const sel = tl[S.ed.sel];
  const selT = sel && clipTake(sel);
  return `<div class="toolbar">
      <button class="btn ${tl.length ? '' : 'primary'}" data-action="ed-build">${tl.length ? 'בנייה מחדש מהשוטים הנבחרים' : 'בניית רצף מהשוטים הנבחרים'}</button>
      ${tl.length ? `<button class="btn primary" data-action="ed-play">${S.ed.playing ? '■ עצירה' : '▶ ניגון הרצף'}</button>
      <button class="btn" data-action="ed-export">ייצוא לתיקיית העריכה</button>` : ''}
      <span class="spacer"></span>${tl.length ? `<span class="muted">${tl.length} קליפים · אורך כולל <b style="color:var(--text)">${fmtT(total)}</b></span>` : ''}</div>
    ${tl.length ? `<div class="ed-preview"><video id="ed-video" playsinline></video><img id="ed-img" alt="" class="hidden"><div id="ed-label" class="ed-label"></div></div>
      <div class="ed-strip" id="ed-strip">${tl.map((c, i) => {
        const t = clipTake(c); if (!t) return '';
        const w = Math.max(90, clipDur(c) * PX_PER_SEC);
        return `<div class="ed-clip ${i === S.ed.sel ? 'sel' : ''} ${i === S.ed.cur ? 'cur' : ''}" draggable="true" data-ed="${i}" style="width:${w}px">
          ${isVideo(t.file) ? `<video data-src="${esc(t.file)}" muted preload="metadata"></video>` : `<img data-src="${esc(t.file)}" alt="">`}
          <span class="ed-id">${esc(t.shot)}</span><span class="ed-dur">${clipDur(c).toFixed(1)} ש׳${isVideo(t.file) ? '' : ' · still'}</span></div>`;
      }).join('')}</div>
      <p class="muted" style="font-size:13px">גוררים קליפ כדי לשנות סדר. לחיצה על קליפ פותחת חיתוך.</p>
      ${sel && selT ? `<div class="card ed-panel"><h3><span dir="ltr">${esc(selT.id)}</span></h3>
        <div class="sub">${esc((p.shots.find((x) => x.id === selT.shot) || {}).desc || '')}</div>
        <div class="row2" style="max-width:420px">
          <div class="field"><label>נקודת כניסה (שניות)</label><input type="number" step="0.1" min="0" data-ed-field="in" value="${clipIn(sel)}"></div>
          <div class="field"><label>נקודת יציאה (שניות)${isVideo(selT.file) ? ` · מתוך ${(sel.full ?? 0).toFixed(1)}` : ''}</label><input type="number" step="0.1" min="0.1" data-ed-field="out" value="${clipOut(sel)}"></div>
        </div>
        <div class="toolbar"><button class="btn small" data-action="ed-move" data-dir="-1">→ מוקדם יותר</button><button class="btn small" data-action="ed-move" data-dir="1">מאוחר יותר ←</button>
          <button class="btn small" data-action="ed-play-one">▶ ניגון הקליפ</button><button class="btn small ghost" data-action="ed-remove">הסרה מהרצף</button></div></div>` : ''}`
    : `<div class="empty">הטיימליין נבנה מהטייקים שנבחרו: וידאו נבחר לכל שוט, ואם אין, ה-still הנבחר (${STILL_DUR} שניות).<br>
        <button class="btn primary" data-action="ed-build">בניית רצף מהשוטים הנבחרים</button></div>`}`;
}

function edStop() {
  S.ed.playing = false; S.ed.cur = -1; clearTimeout(S.ed.timer);
  const v = $('#ed-video'); if (v) { v.pause(); v.ontimeupdate = null; v.onended = null; }
  document.querySelectorAll('.ed-clip.cur').forEach((el) => el.classList.remove('cur'));
  const b = document.querySelector('[data-action="ed-play"]'); if (b) b.textContent = '▶ ניגון הרצף';
}

async function edShow(i, play, onlyOne) {
  const tl = S.project.timeline; const c = tl[i];
  if (!c) { edStop(); return; }
  S.ed.cur = play ? i : -1;
  document.querySelectorAll('.ed-clip').forEach((el) => el.classList.toggle('cur', play && Number(el.dataset.ed) === i));
  const t = clipTake(c); const u = await S.store.url(t.file);
  const v = $('#ed-video'); const img = $('#ed-img'); if (!v) return;
  $('#ed-label').textContent = `${i + 1}/${tl.length} · ${t.id}`;
  const next = () => { if (!S.ed.playing) return; if (onlyOne) edStop(); else edShow(i + 1, true); };
  if (isVideo(t.file)) {
    img.classList.add('hidden'); v.classList.remove('hidden');
    if (v.src !== u) v.src = u;
    const start = () => { v.currentTime = clipIn(c); if (play) v.play().catch(() => {}); };
    if (v.readyState >= 1) start(); else v.onloadedmetadata = start;
    v.ontimeupdate = () => { if (S.ed.playing && v.currentTime >= clipOut(c) - 0.05) { v.pause(); v.ontimeupdate = null; next(); } };
    v.onended = () => next();
  } else {
    v.pause(); v.classList.add('hidden'); img.classList.remove('hidden'); img.src = u;
    if (play) S.ed.timer = setTimeout(next, clipDur(c) * 1000);
  }
}

async function edExport() {
  const p = S.project; const st = S.store;
  for (const f of await st.list('09_edit/sequence')) await st.remove(`09_edit/sequence/${f}`);
  const rows = [['order', 'take', 'shot', 'file', 'in_sec', 'out_sec', 'duration_sec']];
  for (const [i, c] of p.timeline.entries()) {
    const t = clipTake(c); if (!t) continue;
    const name = `${pad((i + 1) * 10, 3)}_${t.file.split('/').pop()}`;
    await st.copy(t.file, `09_edit/sequence/${name}`);
    rows.push([i + 1, t.id, t.shot, name, clipIn(c).toFixed(2), clipOut(c).toFixed(2), clipDur(c).toFixed(2)]);
  }
  await st.write('09_edit/timeline.csv', '﻿' + rows.map((r) => r.join(',')).join('\n'));
  await save();
  toast(`יוצאו ${rows.length - 1} קליפים לתיקייה 09_edit/sequence, לפי הסדר, עם timeline.csv`);
}

Object.assign(ACTIONS_EXTRA, {
  'ed-build'() {
    if (!(S.project.timeline || []).length) { buildTimeline(); return; }
    const box = modal(`<h2>לבנות את הרצף מחדש?</h2><p class="muted">הסדר והחיתוכים הנוכחיים יוחלפו ברצף חדש מהטייקים הנבחרים.</p>
      <div class="actions"><button class="btn primary" data-m="ok">בנייה מחדש</button><button class="btn" data-m="cancel">ביטול</button></div>`);
    box.onclick = (e) => { const m = e.target.dataset.m; if (!m) return; closeModal(); if (m === 'ok') buildTimeline(); };
  },
  'ed-play'() { if (S.ed.playing) { edStop(); return; } S.ed.playing = true; const b = document.querySelector('[data-action="ed-play"]'); if (b) b.textContent = '■ עצירה'; edShow(S.ed.sel >= 0 ? S.ed.sel : 0, true); },
  'ed-play-one'() { edStop(); S.ed.playing = true; edShow(S.ed.sel, true, true); },
  'ed-select'(d) { edStop(); S.ed.sel = Number(d.ed); render(); edShow(S.ed.sel, false); },
  async 'ed-move'(d) {
    const tl = S.project.timeline; const i = S.ed.sel; const j = i + Number(d.dir);
    if (j < 0 || j >= tl.length) return; [tl[i], tl[j]] = [tl[j], tl[i]]; S.ed.sel = j; await save(); render();
  },
  async 'ed-remove'() { S.project.timeline.splice(S.ed.sel, 1); S.ed.sel = -1; edStop(); await save(); render(); },
  'ed-export'() { edExport(); },
});

document.addEventListener('click', (e) => {
  const clip = e.target.closest('.ed-clip'); if (clip) ACTIONS['ed-select']({ ed: clip.dataset.ed });
});
document.addEventListener('dragstart', (e) => { const c = e.target.closest('.ed-clip'); if (c) { S.ed.drag = Number(c.dataset.ed); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.dataset.ed); } });
document.addEventListener('dragover', (e) => { const c = e.target.closest('.ed-clip'); if (c && S.ed.drag != null) { e.preventDefault(); c.classList.add('drop-hover'); } });
document.addEventListener('dragleave', (e) => { const c = e.target.closest('.ed-clip'); if (c && !c.contains(e.relatedTarget)) c.classList.remove('drop-hover'); });
document.addEventListener('drop', async (e) => {
  const c = e.target.closest('.ed-clip'); if (!c || S.ed.drag == null) return;
  e.preventDefault(); const tl = S.project.timeline; const from = S.ed.drag; const to = Number(c.dataset.ed); S.ed.drag = null;
  if (from === to) return; const [m] = tl.splice(from, 1); tl.splice(to, 0, m); S.ed.sel = to; await save(); render();
});
document.addEventListener('dragend', () => (S.ed.drag = null));
document.addEventListener('change', async (e) => {
  const f = e.target.dataset?.edField; if (!f) return;
  const c = S.project.timeline[S.ed.sel]; if (!c) return;
  let val = Math.max(0, Number(e.target.value) || 0);
  if (c.full != null && isVideo(clipTake(c).file)) val = Math.min(val, c.full);
  if (f === 'in' && val >= clipOut(c)) val = Math.max(0, clipOut(c) - 0.1);
  if (f === 'out' && val <= clipIn(c)) val = clipIn(c) + 0.1;
  c[f] = val; await save(); render(); edShow(S.ed.sel, false);
});

/* ---------------- actions ---------------- */
async function pickFiles(accept, multiple = true) {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = () => res([...i.files]); i.click();
  });
}

const ACTIONS = {
  nav(d) { edStop(); S.section = d.id; S.focusShot = null; render(); $('#view').scrollTop = 0; },
  'nav-shot'(d) { S.focusShot = { shot: d.shot, kind: d.kind }; render(); setTimeout(() => $('#view').scrollTo({ top: $('#view').scrollHeight, behavior: 'smooth' }), 50); },
  'open-folder'() { openFolder(); },
  'switch-project'() { switchProject(); },
  'new-project'() { openFolder(); },
  demo() { loadDemo(); },
  'toggle-drafts'(d) { const sel = S.showDrafts[d.key]; S.showDrafts[d.key] = !(sel ?? true); render(); },
  select(d, e) { e.stopPropagation(); selectTake(d.take); },
  lightbox(d) { openLightbox(d.take); },
  'lightbox-file'(d) { openLightbox(null, d.file); },

  settings() {
    const p = S.project;
    const box = modal(`<h2>הגדרות הפקה</h2>
      <div class="field"><label>שם ההפקה</label><input name="name" value="${esc(p.name)}"></div>
      <div class="field"><label>תקציב AI כולל (₪)</label><input name="budget" type="number" value="${p.budget}"></div>
      <h3 style="font-size:14px">מחיר קרדיט אחד בשקלים, לכל כלי</h3>
      <div class="row2">${TOOLS.map((t) => `<div class="field"><label>${t}</label><input name="cp_${t}" type="number" step="0.01" value="${p.creditPrice[t] ?? 0}"></div>`).join('')}</div>
      <div class="actions"><button class="btn primary" data-m="save">שמירה</button><button class="btn" data-m="cancel">ביטול</button></div>`);
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      if (m === 'save') {
        const v = formValues(box); p.name = v.name; p.budget = Number(v.budget) || 0;
        TOOLS.forEach((t) => (p.creditPrice[t] = Number(v['cp_' + t]) || 0));
        await save();
      }
      closeModal(); render();
    };
  },

  'script-edit'() {
    const box = modal(`<h2>טקסט התסריט</h2><p class="muted" style="font-size:13px">כל סצנה מתחילה בשורת כותרת כמו "פנים. דירה - לילה". שם הלוקיישן נלקח מהכותרת.</p>
      <textarea name="text">${esc(S.project.script.text)}</textarea>
      <div class="actions"><button class="btn primary" data-m="save">שמירה וזיהוי סצנות</button><button class="btn" data-m="cancel">ביטול</button></div>`);
    box.parentElement.querySelector('.box').style.width = 'min(900px,94vw)';
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      if (m === 'save') await setScript(formValues(box).text);
      closeModal(); render();
    };
  },

  async 'script-file'() {
    const [f] = await pickFiles('.txt,.fountain,.pdf,.docx,.fdx', false); if (!f) return;
    await S.store.write(`01_script/${f.name}`, f); S.project.script.file = f.name;
    if (/\.(txt|fountain)$/i.test(f.name)) await setScript(await f.text());
    else { await save(); toast('הקובץ נשמר בתיקיית התסריט. כדי לזהות סצנות, הדבק את הטקסט שלו בעריכה.'); ACTIONS['script-edit'](); }
    render();
  },

  async 'add-shot'(d) {
    const p = S.project; const n = p.shots.filter((s) => s.scene === d.scene).length + 1;
    let id = `${d.scene}_SH${pad(n)}`; let k = n; while (p.shots.find((s) => s.id === id)) id = `${d.scene}_SH${pad(++k)}`;
    const idx = p.shots.map((s) => s.scene <= d.scene).lastIndexOf(true);
    p.shots.splice(idx + 1, 0, { id, scene: d.scene, desc: '', size: '', move: '', characters: [], status: '' });
    await save(); render();
  },

  async 'del-shot'(d) {
    if (S.project.takes.some((t) => t.shot === d.shot)) { toast('לשוט הזה יש כבר טייקים, לכן הוא לא נמחק'); return; }
    S.project.shots = S.project.shots.filter((s) => s.id !== d.shot); await save(); render();
  },

  'add-entity'(d) {
    const noun = d.key === 'locations' ? 'לוקיישן' : 'דמות';
    const box = modal(`<h2>${noun} חדש${d.key === 'characters' ? 'ה' : ''}</h2>
      <div class="field"><label>שם${d.key === 'locations' ? ' (כמו בכותרת הסצנה)' : ''}</label><input name="name"></div>
      <div class="field"><label>תיאור</label><textarea name="desc"></textarea></div>
      <div class="actions"><button class="btn primary" data-m="save">הוספה</button><button class="btn" data-m="cancel">ביטול</button></div>`);
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      const v = formValues(box);
      if (m === 'save' && v.name.trim()) { S.project[d.key].push({ name: v.name.trim(), desc: v.desc, refs: [], main: '', folder: curFolder(d.key) }); await save(); }
      closeModal(); render();
    };
  },

  async 'entity-refs'(d) {
    const files = await pickFiles('image/*'); if (!files.length) return;
    const e = S.project[d.key][d.i];
    for (const f of files) { const path = `${d.dir}/${safeName(e.name)}/${f.name}`; await S.store.write(path, f); e.refs.push(path); if (!e.main) e.main = path; }
    await save(); render();
  },

  async 'entity-main'(d, ev) { ev.stopPropagation(); S.project[d.key][d.i].main = d.file; await save(); render(); },

  async 'add-refs'() {
    const files = await pickFiles('image/*,video/*'); if (!files.length) return;
    const tags = prompt('תגיות לרפרנסים האלה (מופרדות בפסיק), לא חובה:', '') || '';
    for (const f of files) {
      const fold = curFolder('references');
      const path = `06_references/${fold ? fold + '/' : ''}${f.name}`; await S.store.write(path, f);
      S.project.references.push({ file: path, title: f.name.replace(/\.[^.]+$/, ''), tags: tags.split(',').map((t) => t.trim()).filter(Boolean), links: [], folder: fold });
    }
    await save(); render();
  },

  async 'del-ref'(d) { S.project.references.splice(Number(d.i), 1); await save(); render(); },

  'add-takes'(d, e, dropped, opts = {}) {
    const p = S.project; const isVid = d.kind === 'video';
    const last = (() => { try { return JSON.parse(localStorage.getItem('be-last-take') || '{}'); } catch { return {}; } })();
    const models = [...new Set(p.takes.map((t) => t.model).filter(Boolean))];
    const label = { storyboard: 'פריימים לסטוריבורד', still: 'טייקים של תמונה', video: 'טייקים של וידאו' }[d.kind];
    const box = modal(`<h2>${label} · <span style="direction:ltr;display:inline-block">${d.shot}</span></h2>
      ${dropped ? `<p>${dropped.length} קבצים נגררו: <span class="muted" style="direction:ltr;display:inline-block">${dropped.slice(0, 3).map((f) => esc(f.name)).join(', ')}${dropped.length > 3 ? '…' : ''}</span></p>`
        : `<div class="field"><label>קבצים (אפשר כמה בבת אחת)</label><input name="files" type="file" multiple accept="${isVid ? 'video/*' : 'image/*'}"></div>`}
      <div class="field"><label>מקור</label><select name="source"><option value="ai">ג'ינרוט AI (נספר במונה ובעלות)</option><option value="upload" ${last.source === 'upload' ? 'selected' : ''}>חומר שלי (לא נספר)</option></select></div>
      <div class="row2"><div class="field"><label>כלי</label><select name="tool">${TOOLS.map((t) => `<option ${t === (last.tool || 'Higgsfield') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>מודל</label><input name="model" list="model-list" value="${esc(last.model || '')}" placeholder="שם המודל"><datalist id="model-list">${models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div></div>
      <div class="field"><label>קרדיטים לכל טייק</label><input name="credits" type="number" step="0.1" value="${esc(last.credits ?? 0)}"></div>
      <div class="field"><label>פרומפט</label><textarea name="prompt" dir="auto">${esc(opts.prompt ?? ((p.shots.find((x) => x.id === d.shot) || {}).lastPrompt || {})[d.kind] ?? '')}</textarea></div>
      <p class="muted" style="font-size:13px">הקבצים יועתקו לתיקיית הדרפטים של השוט. ג'ינרוט AI יקבל שם קבוע עם המונה, למשל ${pad(p.counter + 1, 4)}_${d.shot}_TK${pad(takesOf(d.shot, d.kind).filter((t) => t.source !== 'upload').length + 1)}. חומר שלך לא נספר ומקבל שם זמני UP_.</p>
      <div class="actions"><button class="btn primary" data-m="save">הוספה</button><button class="btn" data-m="cancel">ביטול</button></div>`);
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      if (m === 'save') {
        const v = formValues(box); const files = dropped || [...(v.files || [])];
        try { localStorage.setItem('be-last-take', JSON.stringify({ tool: v.tool, model: v.model, credits: v.credits, source: v.source })); } catch {}
        if (!files.length) { toast('לא נבחרו קבצים'); return; }
        e.target.disabled = true; e.target.textContent = 'מעתיק...';
        for (const f of files) await addTake(f, { shot: d.shot, kind: d.kind, source: v.source, tool: v.tool, model: v.model, credits: v.credits, prompt: v.prompt });
        await save(); if (opts.onDone) await opts.onDone(); toast(`נוספו ${files.length} טייקים ל-${d.shot}`);
      }
      closeModal(); render();
    };
  },
};

/* ---------------- prompt library + requests to Claude (v0.5) ---------------- */
const PROMPT_CATS = ['סגנון', 'תאורה', 'מצלמה', 'תנועה', 'דמויות', 'לוקיישן', 'אחר'];
const KIND_LABEL = { still: 'סטילס', video: 'וידאו', storyboard: 'סטוריבורד' };
const ensureV5 = (p) => { p.prompts = p.prompts || []; p.requests = p.requests || []; return p; };
const pendingReqs = (shot, kind) => (S.project.requests || []).filter((r) => r.status === 'pending' && (!shot || r.shot === shot) && (!kind || r.kind === kind));
const nextId = (list, pre, w) => { let n = list.length + 1; let id; do { id = pre + pad(n++, w); } while (list.some((x) => x.id === id)); return id; };
const execPhrase = () => `בצע את הבקשות הפתוחות בהפקה "${S.project.name}"`;

function promptsView() {
  const p = ensureV5(S.project);
  const vis = visibleItems('prompts').map(([x]) => x);
  const byCat = PROMPT_CATS.map((c) => [c, vis.filter((x) => (x.cat || 'אחר') === c)]).filter(([, l]) => l.length);
  return `<div class="card" style="font-size:14px">פרומפטים קבועים של ההפקה: סגנון, תאורה, מצלמה, תיאורי דמויות ועוד. אפשר להעתיק אותם, ולצרף אותם לבקשות לקלוד בלחיצה. גם פרומפט של טייק שאהבת אפשר לשמור לכאן (בתצוגה המוגדלת של הטייק).</div>
    <div class="toolbar"><button class="btn primary" data-action="prompt-edit">+ פרומפט חדש</button></div>
    ${folderBar('prompts')}
    ${byCat.length ? byCat.map(([c, list]) => `<h3 class="sec-h">${esc(c)}</h3>${list.map((x) => `<div class="card prompt-card">
      <div class="prompt-head"><b>${esc(x.title)}</b><span class="spacer"></span>
        <button class="btn small" data-action="prompt-copy" data-id="${x.id}">העתקה</button>
        <button class="btn small ghost" data-action="prompt-edit" data-id="${x.id}">עריכה</button>${moveBtn('prompts', p.prompts.indexOf(x))}
        <button class="btn small ghost" data-action="prompt-del" data-id="${x.id}" title="מחיקה">✕</button></div>
      <div class="prompt-text" dir="auto">${esc(x.text)}</div></div>`).join('')}`).join('')
    : `<div class="empty">${curFolder('prompts') ? 'התיקייה ריקה.' : p.prompts.length ? 'אין פרומפטים בראשי. הם בתוך התיקיות.' : 'הספרייה ריקה. הוסף פרומפט ראשון, למשל את הסגנון הוויזואלי של ההפקה.'}</div>`}`;
}

function requestsView() {
  const p = ensureV5(S.project);
  const pend = p.requests.filter((r) => r.status === 'pending');
  const done = p.requests.filter((r) => r.status !== 'pending').slice().reverse();
  const libT = (ids) => (ids || []).map((id) => p.prompts.find((x) => x.id === id)).filter(Boolean).map((x) => `<span class="pill">${esc(x.title)}</span>`).join('');
  const card = (r, i) => `<div class="card req ${r.status}">
    <div class="prompt-head"><span class="id" dir="ltr">${esc(r.shot)}</span><span class="pill">${KIND_LABEL[r.kind]} × ${r.count}</span>
      ${r.base ? `<span class="muted" style="font-size:12px">מתוך <span dir="ltr">${esc(r.base)}</span></span>` : ''}
      <span class="spacer"></span>
      ${r.status === 'pending' ? `<button class="btn small ghost" data-action="request" data-req="${r.id}">עריכה</button><button class="btn small ghost" data-action="request-cancel" data-req="${r.id}">ביטול</button>`
        : `<span class="pill ${r.status === 'done' ? 'selected' : ''}">${r.status === 'done' ? 'בוצע' : 'בוטל'}${r.doneDate ? ' · ' + r.doneDate : ''}</span>`}</div>
    <div class="prompt-text" dir="auto">${esc(r.text) || '<span class="muted">בלי טקסט</span>'}</div>
    ${libT(r.libs) ? `<div class="chips">${libT(r.libs)}</div>` : ''}
    ${(r.takes || []).length ? `<div class="muted" style="font-size:12px">טייקים: <span dir="ltr">${r.takes.map(esc).join(', ')}</span></div>` : ''}
    ${r.note ? `<div class="muted" style="font-size:12px">${esc(r.note)}</div>` : ''}</div>`;
  return `<div class="card" style="font-size:14px">כאן מתרכזות הבקשות שכתבת לקלוד מתוך השוטים. כדי לבצע, כתוב בצ'אט של ההפקה <b>"בצע"</b>. קלוד יציג את העלות, ואחרי אישור ייצר, יוריד ויתייק. האפליקציה תתעדכן לבד.</div>
    <div class="toolbar">${pend.length ? `<button class="btn primary" data-action="copy-exec">העתקת הודעת "בצע" לצ'אט</button>` : ''}<span class="muted">${pend.length} בקשות פתוחות</span></div>
    ${pend.length ? pend.map(card).join('') : '<div class="empty">אין בקשות פתוחות. בכל שוט, בסקשנים של יצור שוטים, יצור וידאו וסטוריבורד, יש כפתור "בקשה לקלוד".</div>'}
    ${done.length ? `<div class="drafts-toggle" data-action="toggle-drafts" data-key="__reqdone">${S.showDrafts.__reqdone ? '▾' : '▸'} בקשות שבוצעו (${done.length})</div>${S.showDrafts.__reqdone ? done.map(card).join('') : ''}` : ''}`;
}

function promptEditModal(init, onSaved) {
  const p = ensureV5(S.project); const x = init.id ? p.prompts.find((q) => q.id === init.id) : null;
  const v = x || init;
  const box = modal(`<h2>${x ? 'עריכת פרומפט' : 'פרומפט חדש לספרייה'}</h2>
    <div class="row2"><div class="field"><label>שם</label><input name="title" value="${esc(v.title || '')}" placeholder="למשל: סגנון כללי"></div>
    <div class="field"><label>קטגוריה</label><select name="cat">${PROMPT_CATS.map((c) => `<option ${c === (v.cat || 'סגנון') ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
    <div class="field"><label>טקסט</label><textarea name="text" dir="auto" style="min-height:160px">${esc(v.text || '')}</textarea></div>
    <div class="actions"><button class="btn primary" data-m="save">שמירה</button><button class="btn" data-m="cancel">ביטול</button></div>`);
  box.onclick = async (e) => {
    const m = e.target.dataset.m; if (!m) return;
    if (m === 'save') {
      const f = formValues(box); if (!f.text.trim()) { toast('צריך טקסט'); return; }
      const title = f.title.trim() || f.text.trim().slice(0, 40);
      if (x) Object.assign(x, { title, cat: f.cat, text: f.text });
      else p.prompts.push({ id: nextId(p.prompts, 'P', 2), title, cat: f.cat, text: f.text, created: today(), from: init.from || '', folder: curFolder('prompts') });
      await save(); toast('נשמר בספרייה'); onSaved?.();
    }
    closeModal(); render();
  };
}

function requestModal(d) {
  const p = ensureV5(S.project);
  const r = d.req ? p.requests.find((x) => x.id === d.req) : null;
  const shotId = r ? r.shot : d.shot; const kind0 = r ? r.kind : (d.kind || 'still');
  const shot = p.shots.find((s) => s.id === shotId);
  const stills = takesOf(shotId, 'still').slice().reverse();
  const selStill = stills.find((t) => t.selected);
  const base0 = r ? (r.base || '') : (kind0 === 'video' && selStill ? selStill.id : '');
  const libs0 = new Set(r ? r.libs || [] : []);
  const box = modal(`<h2>בקשה לקלוד · <span dir="ltr">${esc(shotId)}</span></h2>
    <p class="muted" style="font-size:13px">${esc(shot?.desc || '')}</p>
    <div class="row2"><div class="field"><label>מה לייצר</label><select name="kind">${['still', 'video', 'storyboard'].map((k) => `<option value="${k}" ${k === kind0 ? 'selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}</select></div>
      <div class="field"><label>כמה אופציות</label><input name="count" type="number" min="1" max="12" value="${r ? r.count : (kind0 === 'video' ? 2 : 4)}"></div></div>
    <div class="field"><label>מה אתה רוצה (במילים שלך, עברית או אנגלית)</label><textarea name="text" dir="auto" style="min-height:110px" placeholder="למשל: אותו פריים, יותר ערפל, השמש נמוכה יותר">${esc(r ? r.text : '')}</textarea></div>
    <div class="field"><label>לבסס על טייק (פריים פתיחה / רפרנס)</label><select name="base"><option value="">בלי, קלוד יבנה מהשוט</option>
      ${stills.map((t) => `<option value="${esc(t.id)}" ${t.id === base0 ? 'selected' : ''}>${esc(t.id)}${t.selected ? ' (נבחר)' : ''}</option>`).join('')}</select></div>
    ${p.prompts.length ? `<div class="field"><label>לצרף מהספרייה</label><div class="chips">${p.prompts.map((x) => `<span class="pill lib-chip ${libs0.has(x.id) ? 'on' : ''}" data-lib="${x.id}" title="${esc(x.text)}">${x.folder ? `<span class="muted">${esc(x.folder.split('/').pop())} ‹ </span>` : ''}${esc(x.title)}</span>`).join('')}</div></div>`
      : '<p class="muted" style="font-size:12px">אפשר להוסיף פרומפטים קבועים בסקשן "ספריית פרומפטים" ולצרף אותם כאן.</p>'}
    <p class="muted" style="font-size:12px">הבקשה נשמרת בהפקה. כדי לבצע, כותבים בצ'אט של ההפקה "בצע". קלוד מציג עלות לפני שהוא מייצר.</p>
    <div class="actions"><button class="btn primary" data-m="save">${r ? 'שמירה' : 'הוספת בקשה'}</button><button class="btn" data-m="cancel">ביטול</button></div>`);
  box.onclick = async (e) => {
    const chip = e.target.closest('.lib-chip');
    if (chip) { chip.classList.toggle('on'); return; }
    const m = e.target.dataset.m; if (!m) return;
    if (m === 'save') {
      const f = formValues(box);
      const libs = [...box.querySelectorAll('.lib-chip.on')].map((c) => c.dataset.lib);
      if (!f.text.trim() && !libs.length) { toast('כתוב מה לייצר, או צרף פרומפט מהספרייה'); return; }
      const data = { kind: f.kind, count: Math.max(1, Math.min(12, Number(f.count) || 1)), text: f.text.trim(), base: f.base || null, libs };
      if (r) Object.assign(r, data);
      else p.requests.push({ id: nextId(p.requests, 'R', 3), shot: shotId, ...data, status: 'pending', created: new Date().toISOString(), takes: [], note: '' });
      await save();
      toast(r ? 'הבקשה עודכנה' : `הבקשה נשמרה. ${pendingReqs().length} בקשות פתוחות`);
    }
    closeModal(); render();
  };
}

async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg || 'הועתק'); } catch { toast('ההעתקה נחסמה. אפשר לסמן ולהעתיק ידנית'); }
}

Object.assign(ACTIONS_EXTRA, {
  request(d) { requestModal(d); },
  async 'request-cancel'(d) { const r = S.project.requests.find((x) => x.id === d.req); if (!r) return; r.status = 'cancelled'; r.doneDate = today(); await save(); render(); toast('הבקשה בוטלה'); },
  'copy-exec'() { copyText(execPhrase(), 'הועתק. הדבק בצ\'אט של ההפקה'); },
  'prompt-edit'(d) { promptEditModal({ id: d.id }); },
  'prompt-copy'(d) { const x = S.project.prompts.find((q) => q.id === d.id); if (x) copyText(x.text, 'הפרומפט הועתק'); },
  async 'prompt-del'(d) {
    const p = S.project; const used = p.requests.some((r) => r.status === 'pending' && (r.libs || []).includes(d.id));
    if (used) { toast('הפרומפט מצורף לבקשה פתוחה, לכן הוא לא נמחק'); return; }
    p.prompts = p.prompts.filter((x) => x.id !== d.id); await save(); render();
  },
  'copy-prompt'(d, e) { e.stopPropagation(); const t = S.project.takes.find((x) => x.id === d.take); if (t?.prompt) copyText(t.prompt, 'הפרומפט הועתק'); },
});

/* ---------------- live sync: pick up changes Claude writes to project.json ---------------- */
async function projectMtime() { try { return (await S.store.file('project.json')).lastModified; } catch { return 0; } }
async function reloadIfChanged(force) {
  if (!S.project || !S.store || S.store.demo || reloadIfChanged.busy) return false;
  reloadIfChanged.busy = true;
  try {
    const m = await projectMtime();
    if (!m || !S.lastMod || m <= S.lastMod) return false;
    const busyUi = !$('#modal').classList.contains('hidden') || S.lb || S.ed?.playing;
    if (busyUi && !force) return false;
    const fresh = JSON.parse(await S.store.readText('project.json'));
    fresh.timeline = fresh.timeline || []; ensureV5(fresh);
    const added = fresh.takes.length - S.project.takes.length;
    S.project = fresh; S.lastMod = m; S.store.urls.clear?.();
    await refreshInbox(); render();
    toast(added > 0 ? `ההפקה עודכנה: ${added} טייקים חדשים` : 'ההפקה עודכנה');
    return true;
  } catch (e) { console.error(e); return false; } finally { reloadIfChanged.busy = false; }
}
window.addEventListener('focus', () => reloadIfChanged());
setInterval(() => { if (document.visibilityState === 'visible') reloadIfChanged(); }, 5000);

/* ---------------- folders inside sections (v0.6) ---------------- */
S.folderAt = {};
const foldersOf = (key) => { const p = S.project; p.folders = p.folders || {}; return (p.folders[key] = p.folders[key] || []); };
const curFolder = (key) => (foldersOf(key).includes(S.folderAt[key]) ? S.folderAt[key] : '');
const parentOf = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '');
const inFolder = (item, path) => (item.folder || '') === path;
const underFolder = (item, path) => { const f = item.folder || ''; return f === path || f.startsWith(path + '/'); };
const folderItems = (key) => (key === 'prompts' ? ensureV5(S.project).prompts : S.project[key]);
const visibleItems = (key) => folderItems(key).map((x, i) => [x, i]).filter(([x]) => inFolder(x, curFolder(key)));

function folderBar(key) {
  const path = curFolder(key); const parts = path ? path.split('/') : [];
  const kids = foldersOf(key).filter((f) => parentOf(f) === path).sort((a, b) => a.localeCompare(b, 'he'));
  const crumbs = [`<button class="crumb ${path ? '' : 'cur'}" data-action="folder-go" data-key="${key}" data-path="">ראשי</button>`]
    .concat(parts.map((n, i) => { const pth = parts.slice(0, i + 1).join('/'); return `<span class="muted">‹</span><button class="crumb ${pth === path ? 'cur' : ''}" data-action="folder-go" data-key="${key}" data-path="${esc(pth)}">${esc(n)}</button>`; }));
  return `<div class="folder-bar"><div class="crumbs">${crumbs.join('')}</div><span class="spacer"></span>
      <button class="btn small" data-action="folder-new" data-key="${key}">+ תיקייה${path ? ' פנימית' : ''}</button>
      ${path ? `<button class="btn small ghost" data-action="folder-rename" data-key="${key}">שינוי שם</button><button class="btn small ghost" data-action="folder-del" data-key="${key}">מחיקת תיקייה</button>` : ''}</div>
    ${kids.length ? `<div class="folder-grid">${kids.map((f) => `<div class="folder-tile" data-action="folder-go" data-key="${key}" data-path="${esc(f)}">
      <span class="ficon">📁</span><span class="fname">${esc(f.split('/').pop())}</span><span class="muted fcount">${folderItems(key).filter((x) => underFolder(x, f)).length}</span></div>`).join('')}</div>` : ''}`;
}
const moveBtn = (key, i) => (foldersOf(key).length ? `<button class="btn small ghost" data-action="folder-move" data-key="${key}" data-i="${i}" title="העברה לתיקייה">📁 העברה</button>` : '');

function folderNameModal(title, value, onOk) {
  const box = modal(`<h2>${title}</h2><div class="field"><label>שם התיקייה</label><input name="name" value="${esc(value || '')}"></div>
    <div class="actions"><button class="btn primary" data-m="ok">שמירה</button><button class="btn" data-m="cancel">ביטול</button></div>`);
  const inp = $('input', box); inp.focus(); inp.select();
  const go = async () => {
    const n = inp.value.trim().replace(/\s+/g, ' ');
    if (!n) { toast('צריך שם'); return; } if (/[\/\\:*?"<>|]/.test(n)) { toast('בלי התווים / \\ : * ? " < > |'); return; }
    if (await onOk(n) !== false) { closeModal(); render(); }
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  box.onclick = (e) => { const m = e.target.dataset.m; if (m === 'ok') go(); else if (m === 'cancel') closeModal(); };
}

Object.assign(ACTIONS_EXTRA, {
  'folder-go'(d) { S.folderAt[d.key] = d.path; render(); },
  'folder-new'(d) {
    const cur = curFolder(d.key);
    folderNameModal(cur ? `תיקייה פנימית בתוך "${esc(cur.split('/').pop())}"` : 'תיקייה חדשה', '', async (n) => {
      const path = cur ? `${cur}/${n}` : n; const list = foldersOf(d.key);
      if (list.includes(path)) { toast('כבר יש תיקייה בשם הזה'); return false; }
      list.push(path);
      if (d.key === 'references') await S.store.dir(`06_references/${path}`);
      await save(); toast(`נוצרה התיקייה "${n}"`);
    });
  },
  'folder-rename'(d) {
    const cur = curFolder(d.key); if (!cur) return;
    folderNameModal('שינוי שם תיקייה', cur.split('/').pop(), async (n) => {
      const to = parentOf(cur) ? `${parentOf(cur)}/${n}` : n; if (to === cur) return;
      const list = foldersOf(d.key); if (list.includes(to)) { toast('כבר יש תיקייה בשם הזה'); return false; }
      const swap = (f) => (f === cur ? to : f.startsWith(cur + '/') ? to + f.slice(cur.length) : f);
      S.project.folders[d.key] = list.map(swap);
      folderItems(d.key).forEach((x) => { if (x.folder) x.folder = swap(x.folder); });
      S.folderAt[d.key] = to; await save();
    });
  },
  async 'folder-del'(d) {
    const cur = curFolder(d.key); if (!cur) return;
    if (folderItems(d.key).some((x) => underFolder(x, cur))) { toast('התיקייה לא ריקה. קודם להעביר ממנה את הפריטים'); return; }
    S.project.folders[d.key] = foldersOf(d.key).filter((f) => f !== cur && !f.startsWith(cur + '/'));
    S.folderAt[d.key] = parentOf(cur); await save(); render(); toast('התיקייה נמחקה (שום קובץ לא נמחק)');
  },
  'folder-move'(d, ev) {
    ev?.stopPropagation();
    const item = folderItems(d.key)[Number(d.i)]; if (!item) return;
    const opts = [''].concat(foldersOf(d.key).slice().sort((a, b) => a.localeCompare(b, 'he')));
    const box = modal(`<h2>העברה לתיקייה</h2><p class="muted">${esc(item.name || item.title || '')}</p>
      <div class="field"><select name="to">${opts.map((f) => `<option value="${esc(f)}" ${f === (item.folder || '') ? 'selected' : ''}>${f ? esc(f.split('/').join(' ‹ ')) : 'ראשי (בלי תיקייה)'}</option>`).join('')}</select></div>
      <div class="actions"><button class="btn primary" data-m="ok">העברה</button><button class="btn" data-m="cancel">ביטול</button></div>`);
    box.onclick = async (e) => {
      const m = e.target.dataset.m; if (!m) return;
      if (m === 'ok') { item.folder = $('select', box).value; await save(); toast('הועבר'); }
      closeModal(); render();
    };
  },
});

Object.assign(ACTIONS, ACTIONS_EXTRA);

async function setScript(text) {
  const p = S.project; p.script.text = text; p.script.scenes = parseScript(text);
  syncLocationsFromScenes(); await save();
  toast(`זוהו ${p.script.scenes.length} סצנות`);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]'); if (!el) return;
  const fn = ACTIONS[el.dataset.action]; if (fn) fn(el.dataset, e);
});

document.addEventListener('change', async (e) => {
  const inp = e.target.closest('[data-field]'); if (!inp) return;
  const tr = inp.closest('[data-shot]'); const shot = S.project.shots.find((s) => s.id === tr.dataset.shot); if (!shot) return;
  const f = inp.dataset.field;
  shot[f] = f === 'characters' ? inp.value.split(',').map((x) => x.trim()).filter(Boolean) : inp.value;
  if (f === 'characters') for (const name of shot.characters) if (!S.project.characters.find((c) => c.name === name)) S.project.characters.push({ name, desc: '', refs: [], main: '' });
  await save(); renderCost();
});

document.addEventListener('dragover', (e) => {
  const t = e.target.closest('[data-drop-shot]'); if (!t || !e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault(); t.classList.add('drop-hover');
});
document.addEventListener('dragleave', (e) => { const t = e.target.closest('[data-drop-shot]'); if (t && !t.contains(e.relatedTarget)) t.classList.remove('drop-hover'); });
document.addEventListener('drop', (e) => {
  const t = e.target.closest('[data-drop-shot]'); if (!t) return;
  e.preventDefault(); t.classList.remove('drop-hover');
  const kind = t.dataset.dropKind;
  const files = [...e.dataTransfer.files].filter((f) => (kind === 'video' ? /^video\//.test(f.type) || isVideo(f.name) : /^image\//.test(f.type)));
  if (!files.length) { toast(kind === 'video' ? 'אפשר לגרור לכאן רק קבצי וידאו' : 'אפשר לגרור לכאן רק תמונות'); return; }
  ACTIONS['add-takes']({ shot: t.dataset.dropShot, kind }, e, files);
});

document.addEventListener('mouseover', (e) => { const v = e.target.closest('.thumb video'); if (v) v.play().catch(() => {}); });
document.addEventListener('mouseout', (e) => { const v = e.target.closest('.thumb video'); if (v) v.pause(); });

/* ---------------- lightbox ---------------- */
function lbList() {
  if (!S.lb.take) return [S.lb.file];
  const t = S.project.takes.find((x) => x.id === S.lb.take);
  return takesOf(t.shot, t.kind).map((x) => x.id);
}

async function openLightbox(takeId, file) {
  S.lb = { take: takeId, file, zoom: 1, x: 0, y: 0 };
  $('#lightbox').classList.remove('hidden');
  await drawLightbox();
}

async function drawLightbox() {
  const lb = $('#lightbox'); const t = S.lb.take ? S.project.takes.find((x) => x.id === S.lb.take) : null;
  const path = t ? t.file : S.lb.file; const url = await S.store.url(path);
  const media = isVideo(path) ? `<video src="${url}" controls autoplay loop></video>` : `<img src="${url}" alt="" draggable="false">`;
  lb.innerHTML = `<button class="lb-close" data-lb="close">✕</button><div class="lb-stage">${media}</div>
    <div class="lb-bar">${t ? `<span class="id">${esc(t.id)}</span><span class="muted">${esc(t.tool)} ${esc(t.model)} · ${t.date} · ${ils(takeCost(t))}</span>
      <span class="prompt">${esc(t.prompt)}</span>
      <button class="btn small" data-lb="copy">העתקת פרומפט</button>
      ${t.prompt ? '<button class="btn small" data-lb="tolib">שמירה לספרייה</button>' : ''}
      <button class="btn small" data-lb="request">בקשה לקלוד</button>
      <button class="btn small ${t.selected ? '' : 'primary'}" data-lb="select">${t.selected ? 'ביטול בחירה' : 'בחירה'}</button>` : `<span class="muted">${esc(path)}</span>`}
      <span class="muted" style="font-size:12px">חיצים: מעבר · גלגלת: זום · Esc: סגירה</span></div>`;
  applyZoom();
}

function applyZoom() { const m = $('#lightbox .lb-stage > *'); if (m) m.style.transform = `translate(${S.lb.x}px,${S.lb.y}px) scale(${S.lb.zoom})`; }
function closeLightbox() { $('#lightbox').classList.add('hidden'); $('#lightbox').innerHTML = ''; S.lb = null; }
function stepLightbox(dir) {
  if (!S.lb?.take) return; const list = lbList(); const i = list.indexOf(S.lb.take);
  S.lb.take = list[(i + dir + list.length) % list.length]; S.lb.zoom = 1; S.lb.x = S.lb.y = 0; drawLightbox();
}

$('#lightbox').addEventListener('click', async (e) => {
  const a = e.target.dataset.lb;
  if (a === 'close' || e.target.classList.contains('lb-stage')) closeLightbox();
  else if (a === 'copy') { const t = S.project.takes.find((x) => x.id === S.lb.take); await navigator.clipboard.writeText(t.prompt); toast('הפרומפט הועתק'); }
  else if (a === 'select') { await selectTake(S.lb.take); drawLightbox(); }
  else if (a === 'tolib') { const t = S.project.takes.find((x) => x.id === S.lb.take); closeLightbox(); promptEditModal({ title: t.id, cat: 'סגנון', text: t.prompt, from: t.id }); }
  else if (a === 'request') { const t = S.project.takes.find((x) => x.id === S.lb.take); closeLightbox(); S.project.requests = S.project.requests || []; requestModal({ shot: t.shot, kind: t.kind === 'still' ? 'video' : t.kind }); const sel = $('#modal select[name=base]'); if (sel && t.kind === 'still') sel.value = t.id; }
});
$('#lightbox').addEventListener('wheel', (e) => { if (!S.lb) return; e.preventDefault(); S.lb.zoom = Math.min(8, Math.max(1, S.lb.zoom * (e.deltaY < 0 ? 1.15 : 0.87))); if (S.lb.zoom === 1) S.lb.x = S.lb.y = 0; applyZoom(); }, { passive: false });
let drag = null;
$('#lightbox').addEventListener('mousedown', (e) => { if (S.lb?.zoom > 1 && e.target.tagName === 'IMG') drag = { x: e.clientX - S.lb.x, y: e.clientY - S.lb.y }; });
window.addEventListener('mousemove', (e) => { if (drag) { S.lb.x = e.clientX - drag.x; S.lb.y = e.clientY - drag.y; applyZoom(); } });
window.addEventListener('mouseup', () => (drag = null));
document.addEventListener('keydown', (e) => {
  if (!S.lb) { if (e.key === 'Escape') closeModal(); return; }
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') stepLightbox(1);
  if (e.key === 'ArrowRight') stepLightbox(-1);
});

/* ---------------- boot ---------------- */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
if (new URLSearchParams(location.search).has('demo') || location.hash === '#demo' || inFrame) loadDemo();
else tryReopenLast();
