/* BooxDrop dashboard — talks to the device's own REST API.
   Verified against EasyTransfer v1.33 on TabX (Android 11).
   Listing:  GET /api/storage?args={"dir":"<path>","refresh":true}
   Download: GET /api/storage/file?args=<path>
   Upload:   POST /api/storage/upload?args={"dir":"<path>"} (multipart "file")
   Delete:   DELETE /api/storage/delete?args={"path":"<path>"}  (server-cached; WS is what the app uses)
*/
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const state = {
  base: localStorage.getItem('boox.base') || 'http://192.0.2.10:8085',
  view: 'overview',
  path: '/storage/emulated/0/Books',   // uploads default where the library index looks
  entries: [],
  mediaType: 'Recent',
  online: false,
};

/* Formats the in-app reader can open */
const READABLE = /\.(pdf|epub)$/i;

/* Short uppercase extension for the thumbnail badge ("pdf", "EPUB", ...). */
const fileExt = (name) => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name || '');
  return m ? m[1].toUpperCase() : 'FILE';
};

const ICON = {  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h7A1.5 1.5 0 0 1 19 10v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 17z"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5z"/><path d="M14 3v4.5h4.5"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M4 19h16"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/></svg>',
  img: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-4.5 4.5L9 13l-6 6"/></svg>',
};

const fmtSize = (b) => {
  if (!b) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, n = b;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
};
const fmtDate = (ms) => {
  if (!ms) return '—';
  const d = new Date(ms), diff = (Date.now() - ms) / 86400000;
  if (diff < 1) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diff < 365) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return d.toLocaleDateString([], { year: 'numeric', month: 'short' });
};

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="d"></span><span></span>`;
  el.lastChild.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 220); }, 3200);
}

function setConn(up, label) {
  const dot = $('#dot'), txt = $('#connTxt');
  dot.className = 'dot ' + (up ? 'up' : 'down');
  txt.textContent = label ?? (up ? t('conn.connected') : t('conn.offline'));
  state.online = up;
}

/* ---------------- API ---------------- */
const enc = (o) => encodeURIComponent(typeof o === 'string' ? o : JSON.stringify(o));

/* ---------------- cache ----------------
   The device is slow: /api/library/tree alone takes ~1.6 s, and the library
   view needs 36 per-shelf calls on top of it. Responses are mirrored into
   localStorage so the UI paints instantly from the last known state, then
   revalidated in the background ("stale-while-revalidate").
   Cached JSON is keyed by full URL, so a change of device invalidates it. */
const CACHE_PREFIX = 'boox.cache.v1:';
const CACHE_TTL = 5 * 60 * 1000;      // serve from cache without revalidating
const mem = new Map();

function cacheGet(key) {
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    mem.set(key, rec);
    return rec;
  } catch { return null; }
}

function cacheSet(key, data) {
  const rec = { t: Date.now(), data };
  mem.set(key, rec);
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(rec));
  } catch {
    // Quota exceeded — drop the oldest half and retry once.
    try {
      pruneCache(0.5);
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(rec));
    } catch { /* give up silently; cache is an optimisation */ }
  }
}

function pruneCache(keepFraction = 0.6) {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) {
      let t = 0;
      try { t = JSON.parse(localStorage.getItem(k)).t || 0; } catch {}
      keys.push([k, t]);
    }
  }
  keys.sort((a, b) => a[1] - b[1]);           // oldest first
  const drop = Math.floor(keys.length * (1 - keepFraction));
  for (let i = 0; i < drop; i++) {
    localStorage.removeItem(keys[i][0]);
    mem.delete(keys[i][0].slice(CACHE_PREFIX.length));
  }
  return drop;
}

function clearCache() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
  mem.clear();
  return keys.length;
}

/* Version the key when the device URL changes so stale hosts never mix. */
const cacheKey = (url) => `${state.base}|${url}`;

async function api(path, { args, raw, cache = false, ttl = CACHE_TTL } = {}) {
  const url = state.base.replace(/\/$/, '') + path + (args !== undefined ? `?args=${enc(args)}` : '');
  if (raw) {
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return r;
  }
  if (!cache) {
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return r.json();
  }
  const key = cacheKey(url);
  const hit = cacheGet(key);
  const fresh = hit && Date.now() - hit.t < ttl;

  if (fresh) return hit.data;

  if (hit) {
    // Return stale data now, refresh in the background.
    revalidate(url, key).catch(() => {});
    return hit.data;
  }

  return revalidate(url, key);
}

const inflight = new Map();
function revalidate(url, key) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fetch(url, { mode: 'cors' })
    .then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return r.json();
    })
    .then((data) => {
      cacheSet(key, data);
      return data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}


/* Mutations (upload/delete/folder) make the cached library + media stale, so
   drop them and let the next load refetch. Cheap: only matching keys go. */
function invalidateLibrary() {
  const killed = [];
  for (let i = localStorage.length; i--;) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(CACHE_PREFIX)) continue;
    const body = k.slice(CACHE_PREFIX.length);
    if (body.includes('/api/library') || body.includes('/api/media') || body.includes('/api/device')) {
      killed.push(k);
    }
  }
  killed.forEach((k) => {
    localStorage.removeItem(k);
    mem.delete(k.slice(CACHE_PREFIX.length));
  });
  aggCache = null;
  return killed.length;
}

async function ping() {
  try {
    const r = await fetch(state.base + '/api/ping', { mode: 'cors' });
    const t = await r.text();
    if (t.trim() === 'ok') { setConn(true); return true; }
    setConn(false); return false;
  } catch { setConn(false); return false; }
}

const listDir = (dir) => api('/api/storage', { args: { dir, refresh: true } });
const getDevice = () => api('/api/device', { cache: true });
const getMedia = () => api('/api/media', { cache: true });
const getMediaList = (mediaType, size = 500) =>
  api('/api/media/list', { args: { mediaType, sortBy: 'CreationTime', page: 0, size }, cache: true });
/* Library metadata is slow on the device (~1.6 s for the tree alone), so these
   are cached and served stale-while-revalidate. */
/* The device caches the tree server-side, so a freshly created shelf is missing
   until a refresh is requested. `force` bypasses both the device cache and ours. */
const getLibraryTree = (force = false) =>
  api('/api/library/tree', force ? { args: { refresh: true } } : { cache: true });
/* Books are paged with limit/offset (NOT page/size), and a shelf is selected
   with libraryUniqueId = the shelf's library.idString. Passing page/size works
   but silently ignores shelf filtering and always returns the same 19 books. */
const getLibrary = (libraryUniqueId = null, offset = 0, limit = 60) =>
  api('/api/library', {
    args: { limit, offset, sortBy: 'CreationTime', order: 'Desc', libraryUniqueId },
    cache: true,
  });
const thumbURL = (p) => `${state.base}/api/storage/thumbnail?args=${enc(p)}`;
const fileURL = (p) => `${state.base}/api/storage/file?args=${enc(p)}`;
/* Delete/Rename take `args` as a PLAIN PATH STRING, not a JSON object.
   Sending {"path":...} returns successful:true but does nothing. */
async function deletePath(p) {
  const r = await fetch(`${state.base}/api/storage/delete?args=${enc(p)}`, { method: 'DELETE' });
  return r.json();
}
async function makeFolder(dir, name) {
  const r = await fetch(`${state.base}/api/storage/directory`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ parent: dir, name }),
  });
  return r.json();
}

/* POST a JSON body. Used by the library endpoints, which all take JSON. */
async function postJSON(path, body) {
  const r = await fetch(state.base.replace(/\/$/, '') + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  // Some failures carry a useful message in the body (a duplicate shelf name
  // arrives as 417 with "exist same name bookshelf"), so read it before
  // falling back to the bare status.
  let j = null;
  try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) {
    const msg = (j && (j.message || j.error)) || `${r.status} ${r.statusText}`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  if (j && j.successful === false) throw new Error(j.message || 'request failed');
  return j;
}

/* Upload (multipart). The destination MUST be a form field named "dir" —
   a query param is silently ignored and the file lands in Books/.
   Passing a shelf idString as `shelf` routes to /api/library/upload and adds
   the "parent" field, which files the book INTO that shelf in the same request
   (the device's own dashboard does exactly this). */
function uploadFile(file, dir, onProgress, shelf) {
  return new Promise((resolve, reject) => {
    const url = shelf
      ? `${state.base}/api/library/upload`
      : `${state.base}/api/storage/upload`;
    const fd = new FormData();
    if (dir) fd.append('dir', dir);
    if (shelf) fd.append('parent', shelf);
    fd.append('file', file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round(e.loaded / e.total * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300)
      ? resolve(safeJSON(xhr.responseText)) : reject(new Error(`HTTP ${xhr.status}`));
    xhr.onerror = () => reject(new Error('network error'));
    xhr.send(fd);
  });
}

/* Add already-on-disk files to a shelf, without moving or copying them.
   Body shape mirrors the device UI: selectedMap keyed by the shelf a batch is
   leaving (null = "no shelf"). Idempotent, so it is safe to call after an
   upload that already carried `parent`. */
async function addToShelf(paths, shelfUid) {
  if (!paths || !paths.length || !shelfUid) return null;
  return postJSON('/api/library/move', {
    library: shelfUid === 'noshelf' ? null : { idString: shelfUid },
    force: true,
    map: {
      selectedMap: {
        null: { count: 0, selectedAllMode: false, selectedList: paths },
      },
    },
  });
}

/* Take books OUT of one shelf and into another.

   The endpoint keys `selectedMap` by the shelf the books are leaving: a `null`
   key means "not on any shelf, just associate" (which is what addToShelf does,
   and why it duplicates rather than moves), while a real shelf id removes them
   from that shelf before filing the rest. Verified against the device: with the
   null key the book ended up on both shelves; with the source key it left the
   source. Without a known source, `overwrite` is the safe answer. */
async function moveBetweenShelves(paths, toUid, fromUid) {
  if (!paths || !paths.length) return null;
  if (!fromUid || fromUid === 'all' || fromUid === 'noshelf' || fromUid === 'folder') {
    return { overwrite: true };
  }
  return postJSON('/api/library/move', {
    library: toUid === 'noshelf' ? null : { idString: toUid },
    force: true,
    map: {
      selectedMap: {
        [fromUid]: { count: 0, selectedAllMode: false, selectedList: paths },
      },
    },
  });
}
const safeJSON = (t) => { try { return JSON.parse(t); } catch { return t; } };

/* ---------------- views ---------------- */
/* Library is the everyday view; Overview, Files, Media and Transfer expose raw
   device operations, so they stay behind the Advanced toggle to avoid a stray
   click moving or deleting something on the tablet. */
const BASIC_VIEWS = ['library'];

function isAdvanced() {
  return localStorage.getItem('boox.advanced') === '1';
}

function applyAdvanced() {
  const adv = isAdvanced();
  document.body.classList.toggle('basic', !adv);
  $$('.nav button').forEach((b) => {
    if (BASIC_VIEWS.includes(b.dataset.view)) return;
    b.hidden = !adv;
  });
  const btn = $('#btnAdvanced');
  if (btn) {
    btn.classList.toggle('on', adv);
    btn.setAttribute('aria-pressed', adv ? 'true' : 'false');
    // The label names where the click takes you, not where you are now.
    const label = btn.querySelector('span');
    if (label) label.textContent = adv ? t('btn.simple') : t('btn.advanced');
    btn.title = adv ? t('btn.advancedOn') : t('btn.advancedOff');
  }
  // Leaving advanced mode while on a hidden view falls back to the library.
  if (!adv && !BASIC_VIEWS.includes(state.view)) showView('library');
}

function setAdvanced(adv) {
  localStorage.setItem('boox.advanced', adv ? '1' : '0');
  applyAdvanced();
}

function showView(v) {
  if (!isAdvanced() && !BASIC_VIEWS.includes(v)) v = 'library';
  state.view = v;
  $$('.view').forEach((e) => e.classList.toggle('on', e.id === 'v-' + v));
  $$('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('#pageTitle').textContent = t('nav.' + v);
  if (v === 'overview') loadOverview();
  if (v === 'files') loadFiles();
  if (v === 'library') loadLibrary();
  if (v === 'media') loadMedia();
  renderSideShelf();
  renderDest();
}

async function loadOverview() {
  const recent = $('#ovRecent');
  recent.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  try {
    const [dev, root, media, tree] = await Promise.all([
      getDevice().catch(() => null),
      listDir('/storage/emulated/0').catch(() => null),
      getMedia().catch(() => []),
      getLibraryTree().catch(() => null),
    ]);
    if (dev) {
      $('#brandModel').textContent = dev.model || 'TabX';
      const total = parseSize(dev.storageTotal), used = parseSize(dev.storageUsed);
      const pct = total ? Math.round(used / total * 100) : 0;
      // One LTR isolate around the whole pair, otherwise RTL flow puts the
      // "<small>/ 128GB</small>" segment *before* the used value.
      $('#ovUsed').innerHTML =
        `<span class="figure" dir="ltr">${dev.storageUsed || '—'}<small>/ ${dev.storageTotal || '—'}</small></span>`;
      $('#ovBar').style.width = pct + '%';
      $('#ovFree').textContent = total ? t('ov.usedFree', { pct, free: fmtSize(total - used) }) : '—';
      setConn(true, dev.nickname || t('conn.connected'));
    }
    if (media?.length) {
      const totalMedia = media.reduce((a, m) => a + (m.count || 0), 0);
      $('#ovMedia').textContent = totalMedia.toLocaleString();
      $('#ovMediaMeta').textContent = media.filter(m => m.count).map(m => `${mediaLabel(m.name)} ${m.count}`).join(' · ');
    }
    if (tree) {
      // Count the whole tree: a parent shelf does not include its children's
      // books, and the bulk of a large library usually lives in nested shelves.
      const flat = flattenShelves(tree);
      const books = flat.reduce((a, c) => a + (c.bookCount || 0), 0);
      $('#ovBooks').textContent = books.toLocaleString();
      $('#ovShelves').textContent = t('ov.shelves', { n: flat.length });
      $('#libBadge').textContent = books;
    }
    if (root) {
      const d = root.data || root;
      $('#ovFiles').textContent = (d.count ?? d.list?.length ?? 0).toLocaleString();
      $('#ovFilesMeta').textContent = t('ov.foldersFiles', { folders: d.folderCount ?? 0, files: d.fileCount ?? 0 });
      recent.innerHTML = '';
      (d.list || []).slice(0, 8).forEach((e) => recent.appendChild(fileRow(e, false)));
      if (!d.list?.length) recent.innerHTML = emptyBox(t('ov.noFiles'));
    }
  } catch (e) {
    // One slow/failed data call does not mean the device is unreachable — the
    // health check owns connection state, so don't flip the dot here.
    recent.innerHTML = emptyBox(t('ov.loadFail'));
  }
}

const parseSize = (s) => {
  if (!s) return 0;
  const m = String(s).match(/([\d.]+)\s*(TB|GB|MB|KB|B)/i);
  if (!m) return 0;
  const mult = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
  return parseFloat(m[1]) * mult[m[2].toUpperCase()];
};

function emptyBox(msg, icon = ICON.img) {
  return `<div class="empty">${icon}<div>${msg}</div></div>`;
}

function fileRow(e, withActions = true) {
  const row = document.createElement('div');
  row.className = 'row' + (e.dir ? ' dir' : '');
  row.innerHTML = `
    <span class="ico">${e.dir ? ICON.folder : ICON.file}</span>
    <span class="nm"></span>
    <span class="sz" dir="ltr">${e.dir ? '—' : fmtSize(e.size)}</span>
    <span class="dt" dir="ltr">${fmtDate(e.updatedAt)}</span>
    <span class="act"></span>`;
  row.querySelector('.nm').textContent = e.name;
  row.querySelector('.nm').onclick = () => {
    if (e.dir) { state.path = e.path; showView('files'); }
    else if (READABLE.test(e.name)) window.BooxReader.open(e.path, e.name);
    else window.open(fileURL(e.path), '_blank');
  };
  const act = row.querySelector('.act');
  if (withActions) {
    if (!e.dir) {
      const dl = document.createElement('button');
      dl.innerHTML = ICON.download; dl.title = t('files.download');
      dl.onclick = (ev) => {
        ev.stopPropagation();
        const a = document.createElement('a');
        a.href = fileURL(e.path); a.download = e.name; a.click();
        toast(t('toast.downloading', { name: e.name }), 'info');
      };
      act.appendChild(dl);
    }
    const del = document.createElement('button');
    del.innerHTML = ICON.trash; del.title = t('files.delete');
    del.onclick = async (ev) => {
      ev.stopPropagation();
      if (!confirm(t('files.confirmDelete', { name: e.name }))) return;
      try {
        const r = await deletePath(e.path);
        if (r.successful === false) throw new Error(r.message || 'failed');
        invalidateLibrary();
        toast(t('toast.deleted', { name: e.name }), 'ok');
        loadFiles();
      } catch { toast(t('toast.deleteFail', { name: e.name }), 'err'); }
    };
    act.appendChild(del);
  }
  return row;
}

async function loadFiles() {
  const box = $('#filesBox');
  box.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  renderCrumbs();
  try {
    const r = await listDir(state.path);
    const d = r.data || r;
    state.entries = d.list || [];
    box.innerHTML = '';
    const q = $('#fileSearch').value.toLowerCase().trim();
    const items = state.entries
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
    items.forEach((e) => box.appendChild(fileRow(e)));
    if (!items.length) box.innerHTML = emptyBox(q ? t('files.noMatches') : t('files.empty'));
  } catch (e) {
    box.innerHTML = emptyBox(t('files.readFail'));
    toast(t('files.listFail'), 'err');
  }
}

function renderCrumbs() {
  const box = $('#crumbs');
  box.innerHTML = '';
  const parts = state.path.split('/').filter(Boolean);
  let acc = '';
  const rootBtn = document.createElement('button');
  rootBtn.textContent = t('files.internal');
  rootBtn.onclick = () => { state.path = '/storage/emulated/0'; showView('files'); };
  box.appendChild(rootBtn);
  parts.slice(3).forEach((p, i, arr) => {
    acc += '/' + p;
    const sep = document.createElement('span');
    sep.className = 'sep'; sep.textContent = '/';
    box.appendChild(sep);
    if (i === arr.length - 1) {
      const cur = document.createElement('span');
      cur.className = 'cur'; cur.textContent = p;
      box.appendChild(cur);
    } else {
      const b = document.createElement('button');
      b.textContent = p;
      const target = '/storage/emulated/0' + acc;
      b.onclick = () => { state.path = target; showView('files'); };
      box.appendChild(b);
    }
  });
}


state.shelf = 'all';
state.books = [];
state.search = '';
state.favOnly = false;
state.viewMode = localStorage.getItem('boox.viewMode') === 'list' ? 'list' : 'gallery';
state.libOffset = 0;
state.libTotal = 0;


/* ---------------- folder scan ----------------
   The device's library index only covers Books/ and Push/. Files saved anywhere
   else (most often the root, where Transfer defaults to) are invisible to the
   Library view. This walks a folder and turns book files into library-shaped
   entries so the same grid and reader can show them. */
const BOOK_EXT = /\.(pdf|epub|mobi|azw3?|fb2|djvu|cbz|cbr)$/i;

async function scanFolder(dir, depth = 0, out = [], seen = new Set()) {
  if (depth > 3 || out.length > 900) return out;
  let r;
  try {
    r = await api('/api/storage', { args: { dir, refresh: false } });
  } catch { return out; }
  const d = r.data || r;
  const entries = d.list || [];
  for (const e of entries) {
    if (e.dir) {
      if (!seen.has(e.path)) { seen.add(e.path); await scanFolder(e.path, depth + 1, out, seen); }
    } else if (BOOK_EXT.test(e.name)) {
      out.push(e);
    }
  }
  return out;
}


/* Render page 1 of a PDF to a small data-URL cover. Cached in localStorage so a
   folder revisit doesn't re-download the whole file. */
const PDF_COVER_KEY = (path) => 'boox.pdfcover.v1:' + path;

async function pdfCover(entry) {
  const key = PDF_COVER_KEY(entry.path);
  try {
    const hit = localStorage.getItem(key);
    if (hit) return hit;
  } catch { /* ignore */ }

  try {
    const pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
    const resp = await fetch(`${state.base}/api/storage/file?args=${enc(entry.path)}`);
    if (!resp.ok) return null;
    const data = new Uint8Array(await resp.arrayBuffer());
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(300 / base.width, 400 / base.height, 1);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const url = canvas.toDataURL('image/jpeg', 0.72);
    try { localStorage.setItem(key, url); } catch { /* quota */ }
    return url;
  } catch { return null; }
}

/* Build a real cover for an EPUB by parsing its package metadata. */
async function epubCover(entry) {
  try {
    if (!window.JSZip) {
      await new Promise((res, rej) => {
        const sc = document.createElement('script');
        sc.src = './vendor/jszip.min.js';
        sc.onload = res; sc.onerror = rej;
        document.head.appendChild(sc);
      });
    }
    const resp = await fetch(`${state.base}/api/storage/file?args=${enc(entry.path)}`);
    if (!resp.ok) return null;
    const zip = await window.JSZip.loadAsync(await resp.arrayBuffer());

    // find OPF
    let opfPath = null;
    const cont = zip.file('META-INF/container.xml');
    if (cont) {
      const ct = await cont.async('string');
      opfPath = (ct.match(/full-path="([^"]+)"/) || [])[1] || null;
    }
    if (!opfPath) {
      opfPath = Object.keys(zip.files).find((n) => /\.opf$/i.test(n) && !zip.files[n].dir) || null;
    }
    if (!opfPath) return null;
    const opfDir = opfPath.slice(0, opfPath.lastIndexOf('/') + 1);
    const opf = await zip.file(opfPath).async('string');
    const dom = new DOMParser().parseFromString(opf, 'application/xml');

    // EPUB3: manifest item with properties="cover-image"
    let href = null;
    for (const it of dom.getElementsByTagName('*')) {
      const tag = (it.localName || '').toLowerCase();
      if (tag !== 'item') continue;
      if ((it.getAttribute('properties') || '').includes('cover-image')) {
        href = it.getAttribute('href');
        break;
      }
    }
    // EPUB2: <meta name="cover" content="id">
    if (!href) {
      let coverId = null;
      for (const m of dom.getElementsByTagName('*')) {
        if ((m.localName || '').toLowerCase() === 'meta' &&
            (m.getAttribute('name') || '').toLowerCase() === 'cover') {
          coverId = m.getAttribute('content');
          break;
        }
      }
      if (coverId) {
        for (const it of dom.getElementsByTagName('*')) {
          if ((it.localName || '').toLowerCase() === 'item' && it.getAttribute('id') === coverId) {
            href = it.getAttribute('href');
            break;
          }
        }
      }
    }
    // fall back to any image whose name looks like a cover
    if (!href) {
      const cand = Object.keys(zip.files).find((n) => /cover/i.test(n) && /\.(jpe?g|png|gif|webp)$/i.test(n));
      if (cand) href = cand.slice(opfDir.length);
    }
    if (!href) return null;

    const rel = href.startsWith('/') ? href.slice(1) : href;
    const full = (opfDir + rel).split('/').reduce((acc, seg) => {
      if (seg === '..') acc.pop();
      else if (seg !== '.' && seg !== '') acc.push(seg);
      return acc;
    }, []).join('/');

    const f = zip.file(full);
    if (!f) return null;
    const blob = await f.async('blob');
    return await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => res(null);
      fr.readAsDataURL(blob);
    });
  } catch { return null; }
}

/* Convert a storage entry into the shape renderBooks/renderChips expect. */
function folderEntryToBook(e) {
  return {
    name: e.name,
    progressPercent: '',
    metadata: { _id: e.path, createdAt: e.updatedAt || '', authorList: [] },
    coverPath: '',
  };
}

async function loadFolderBooks(dir) {
  // "Focused directory" is where new books should land, so follow it.
  state.libDir = dir;
  state.shelf = 'folder';   // so the beacon + destination resolve to this folder
  state.folderPath = dir;
  renderDest();
  const grid = $('#books');
  grid.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  try {
    const files = await scanFolder(dir);
    state.folderBooks = files.map(folderEntryToBook);
    state.books = state.folderBooks;
    state.libTotal = state.books.length;
    renderBooks();
    if (!state.books.length) {
      grid.innerHTML = emptyBox(t('lib.folderEmpty', { dir }));
      return;
    }
    // Fill in real EPUB covers in the background (max 24 so big folders stay fast).
    const epubs = state.folderBooks.filter((b) => /\.epub$/i.test(b.name)).slice(0, 24);
    for (const b of epubs) {
      if (state.shelf !== 'folder') return;
      const cover = await epubCover({ path: b.metadata._id });
      if (cover) {
        b._cover = cover;
        const idx = state.books.indexOf(b);
        if (idx >= 0) {
          const card = grid.children[idx];
          const cov = card && card.querySelector('.cover');
          if (cov && !cov.querySelector('img')) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = cover;
            cov.insertBefore(img, cov.firstChild);
            const t = cov.querySelector('.t');
            if (t) t.remove();
          }
        }
      }
    }

    // PDF covers need a full download each, so do a smaller batch.
    const pdfs = state.folderBooks.filter((b) => /\.pdf$/i.test(b.name)).slice(0, 8);
    for (const b of pdfs) {
      if (state.shelf !== 'folder') return;
      const cover = await pdfCover({ path: b.metadata._id });
      if (!cover) continue;
      b._cover = cover;
      const idx = state.books.indexOf(b);
      if (idx < 0) continue;
      const card = grid.children[idx];
      const cov = card && card.querySelector('.cover');
      if (cov && !cov.querySelector('img')) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = cover;
        cov.insertBefore(img, cov.firstChild);
        const t = cov.querySelector('.t');
        if (t) t.remove();
      }
    }
  } catch {
    grid.innerHTML = emptyBox(t('lib.scanFail'));
  }
}

/* Flatten the device's shelf tree. The tree is up to 5 levels deep and a parent
   does NOT include its children's books, so every node has to become a chip or
   its books are unreachable. `parent` is kept so nesting can be shown. */
function flattenShelves(node, parent = null, out = []) {
  (node.children || []).forEach((c) => {
    const L = c.library || {};
    const uid = L.idString || null;
    if (uid) {
      out.push({
        name: L.name || 'Untitled',
        bookCount: c.bookCount || 0,
        uid,
        parent,
        depth: parent ? (out.find((s) => s.uid === parent)?.depth ?? 0) + 1 : 0,
        hasKids: !!(c.children && c.children.length),
        cover: L.coverPath || '',
      });
    }
    flattenShelves(c, uid, out);
  });
  return out;
}

/* Build the chip strip from state.shelves plus the pseudo shelves. Kept separate
   from loadLibrary so a newly created shelf can appear without re-fetching. */
/* Direct children of a shelf, plus how many books live anywhere beneath it. */
function subShelvesOf(uid) {
  return (state.shelves || []).filter((s) => s.parent === uid);
}

function subtreeBookCount(uid) {
  const seen = new Set();
  const walk = (id) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const self = (state.shelves || []).find((s) => s.uid === id);
    const own = self ? self.bookCount || 0 : 0;
    return own + subShelvesOf(id).reduce((a, s) => a + walk(s.uid), 0);
  };
  return walk(uid);
}

function makeChip(c) {
  const b = document.createElement('button');
  b.className = 'chip' + (c.uid === state.shelf ? ' on' : '');
  b.dataset.uid = c.uid;
  b.innerHTML = `${escapeHTML(c.name)} <em>${c.bookCount ?? 0}</em>`;
  if (c.kids) {
    // A shelf with sub-shelves gets a "+" that opens them in a popup instead of
    // being flattened into the strip — the top level stays readable.
    b.classList.add('hasKids');
    const plus = document.createElement('span');
    plus.className = 'chip-plus';
    plus.setAttribute('role', 'button');
    plus.setAttribute('tabindex', '0');
    plus.title = t('lib.browseSub');
    plus.textContent = '+';
    plus.onclick = (e) => {
      e.stopPropagation();
      openBranchPop(b, c.uid);
    };
    plus.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        openBranchPop(b, c.uid);
      }
    };
    b.appendChild(plus);
  }
  b.onclick = () => navigateToShelf(c.uid);
  b.oncontextmenu = (e) => {
    e.preventDefault();
    if (c.uid !== 'all' && c.uid !== 'noshelf' && c.uid !== 'folder') openShelfDialog(c.uid);
  };

  // Drop a dragged book straight onto another shelf's chip to file it there.
  // Only real shelves and "No shelf" are valid destinations; "All books" and the
  // folder browser are views, not places a book can live.
  const droppable = c.uid !== 'all' && c.uid !== 'folder';
  if (droppable) {
    b.classList.add('chip-drop');
    b.addEventListener('dragenter', (e) => {
      if (!isItemDrag(e.dataTransfer)) return;
      // WebKit only treats an element as a valid drop target once dragenter
      // has been cancelled, so without this the chip can be skipped entirely.
      e.preventDefault();
      e.stopPropagation();
      dragModifier.copy = captureDragModifier(e);
      const copying = dropIsCopy(e);
      b.classList.toggle('chip-copy', copying);
      b.classList.add('chip-hot');
      setChipCopyBadge(b, copying);
      chipUnderPointer = b;
    });
    b.addEventListener('dragover', (e) => {
      if (!isItemDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      // Dropping files into a shelf is a move; hold ⌘ (or Ctrl) to copy.
      const copying = captureDragModifier(e);
      e.dataTransfer.dropEffect = copying ? 'copy' : 'move';
      b.classList.toggle('chip-copy', copying);
      b.classList.add('chip-hot');
      setChipCopyBadge(b, copying);
      chipUnderPointer = b;
    });
    // dragleave also fires when the pointer crosses onto a child of the chip
    // (the count <em>, the "+" span), which would strip the highlight while the
    // pointer is still over the chip. Ignore those.
    b.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && b.contains(e.relatedTarget)) return;
      if (chipUnderPointer === b) chipUnderPointer = null;
      b.classList.remove('chip-hot');
      b.classList.remove('chip-copy');
      setChipCopyBadge(b, false);
    });
    b.addEventListener('drop', async (e) => {
      if (!isItemDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      b.classList.remove('chip-hot');
      b.classList.remove('chip-copy');
      setChipCopyBadge(b, false);
      if (chipUnderPointer === b) chipUnderPointer = null;
      let paths = [];
      try { paths = JSON.parse(e.dataTransfer.getData('application/x-boox-item') || '[]'); } catch { /* ignore */ }
      if (!paths.length) return;
      const copying = dropIsCopy(e);
      const label = c.name;
      // Dropping onto the shelf you are already in is a no-op; a move here
      // would remove and re-add the same books for nothing.
      if (!copying && c.uid === state.shelf) {
        toast(t('toast.sameShelf'), 'info');
        return;
      }
      const el = $('#sideShelf');
      el?.classList.add('working');
      toast(t(copying ? 'toast.copying' : 'toast.moving', { n: paths.length, dest: label }), 'info');
      try {
        if (copying) {
          // Associate without disturbing the shelf they are already on.
          await addToShelf(paths, c.uid);
        } else {
          // Default: they leave the shelf they came from.
          const r = await moveBetweenShelves(paths, c.uid, state.shelf);
          if (r && r.overwrite) toast(t('toast.moveNeedsSource'), 'err');
        }
        invalidateLibrary();
        toast(t(copying ? 'toast.copied' : 'toast.moved', { n: paths.length, dest: label }), 'ok');
        el?.classList.add('done');
        setTimeout(() => el?.classList.remove('done'), 900);
        refreshFocused();
      } catch (err) {
        toast(t(copying ? 'toast.copyFail' : 'toast.moveFail', { n: paths.length, err: (err && err.message) || '' }), 'err');
      } finally {
        el?.classList.remove('working');
      }
    });
  }
  return b;
}

/* Only root shelves are chips; sub-shelves are reached through the "+" popup
   and the breadcrumb. */
function renderShelves() {
  const el = $('#shelves');
  if (!el) return;
  el.innerHTML = '';
  closeBranchPop();

  const total = state.shelves.reduce((a, x) => a + x.bookCount, 0);
  const roots = (state.shelves || []).filter((s) => !s.parent);
  const chips = [{ name: t('lib.all'), bookCount: total, uid: 'all', kids: false }];
  roots.forEach((s) => chips.push({
    name: s.name,
    bookCount: subtreeBookCount(s.uid),
    uid: s.uid,
    kids: subShelvesOf(s.uid).length > 0,
  }));
  if (state.unshelved && state.unshelved.length) {
    chips.push({ name: t('lib.noShelf'), bookCount: state.unshelved.length, uid: 'noshelf', kids: false });
  }
  chips.push({
    name: t('lib.browseFolder'),
    bookCount: state.folderBooks ? state.folderBooks.length : 0,
    uid: 'folder',
    kids: false,
  });
  chips.forEach((c) => el.appendChild(makeChip(c)));
}

/* ---------------- sub-shelf popup ---------------- */
let branchPop = null;

function closeBranchPop() {
  if (branchPop) { branchPop.remove(); branchPop = null; }
}

/* Open a popup listing the sub-shelves under `uid`, anchored to the chip. Each
   row shows how many books live beneath it and focuses that shelf on click. */
function openBranchPop(anchor, uid) {
  closeBranchPop();
  const kids = subShelvesOf(uid);
  const shelf = (state.shelves || []).find((s) => s.uid === uid);
  if (!kids.length) return;

  const pop = document.createElement('div');
  pop.className = 'branch-pop';
  pop.setAttribute('role', 'menu');

  const head = document.createElement('div');
  head.className = 'branch-head';
  head.textContent = shelf ? shelf.name : '';
  pop.appendChild(head);

  kids.forEach((k) => {
    const row = document.createElement('button');
    row.className = 'branch-row' + (k.uid === state.shelf ? ' on' : '');
    row.setAttribute('role', 'menuitem');
    const deeper = subShelvesOf(k.uid).length > 0;
    row.innerHTML =
      `<span class="branch-name">${escapeHTML(k.name)}</span>` +
      `<em>${subtreeBookCount(k.uid)}</em>` +
      (deeper ? '<span class="branch-more">+</span>' : '');
    row.onclick = (e) => {
      e.stopPropagation();
      if (deeper) {
        openBranchPop(anchor, k.uid);
        return;
      }
      closeBranchPop();
      focusShelf(k.uid);
    };
    pop.appendChild(row);
  });

  const addRow = document.createElement('button');
  addRow.className = 'branch-row branch-add';
  addRow.textContent = '+ ' + t('lib.subShelf');
  addRow.onclick = (e) => { e.stopPropagation(); closeBranchPop(); openShelfDialog(uid); };
  pop.appendChild(addRow);

  document.body.appendChild(pop);
  // Anchor under the chip, clamped to the viewport.
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
  pop.style.left = `${left}px`;
  pop.style.top = `${r.bottom + 6}px`;
  branchPop = pop;
}

async function loadLibrary(force = false, { refreshBooks = true } = {}) {
  const grid = $('#books');
  if (refreshBooks) grid.innerHTML = '<div class="skel"></div><div class="skel"></div>';
  try {
    const tree = await getLibraryTree(force);
    state.shelfTree = tree;
    state.shelves = flattenShelves(tree);

    // Books that belong to NO shelf. The aggregate query (libraryUniqueId:null)
    // returns exactly that set — it is not "all books" paginated, it is the
    // un-shelved remainder, which is why it caps at 19 regardless of `limit`.
    try {
      const un = await getLibrary(null, 0, 300);
      state.unshelved = un.visibleBookList || un.data?.visibleBookList || [];
    } catch { state.unshelved = []; }

    // The device only indexes Books/ and Push/ into its library. Anything saved
    // elsewhere (e.g. a Transfer into /storage/emulated/0 root) never appears in
    // a shelf, so offer a direct folder browser for those, which renderShelves
    // adds alongside the real shelves.
    renderShelves();
    renderCrumb();
    renderSideShelf();
    // `refreshBooks: false` is for callers that already painted the right list
    // (e.g. after a delete) and only need the shelf tree brought up to date.
    if (refreshBooks) await loadShelf();
    if (navIndex === -1) { navHistory = [state.shelf]; navIndex = 0; renderNav(); }
  } catch (e) {
    grid.innerHTML = emptyBox(t('lib.loadFail'));
  }
}

/* Focus a shelf chip (or one of the pseudo shelves). */
/* Move the focus without fetching. The caller decides when books load, so a
   sequence like "delete a shelf, then reload the library" fetches once instead
   of once per step. */
/* ---------------- navigation history ----------------
   Back/forward over the shelves you have visited. Entries are validated on the
   way back: a shelf can be deleted or renamed while it sits in history, so an
   entry is only honoured while its uid still exists. */
let navHistory = [];
let navIndex = -1;

const PSEUDO_SHELVES = ['all', 'noshelf', 'folder'];

function shelfExists(uid) {
  if (!uid) return false;
  if (PSEUDO_SHELVES.includes(uid)) return true;
  return (state.shelves || []).some((s) => s.uid === uid);
}

function recordHistory(uid) {
  if (uid === navHistory[navIndex]) return;
  // Dropping the forward entries mirrors what a browser does when you navigate
  // after going back.
  navHistory = navHistory.slice(0, navIndex + 1);
  navHistory.push(uid);
  navIndex = navHistory.length - 1;
  renderNav();
}

/* Navigate because the user asked to, recording a history entry. */
function navigateToShelf(uid) {
  if (!shelfExists(uid)) return;
  setFocusedShelf(uid);
  recordHistory(uid);
  loadShelf();
}

function navStep(delta) {
  let i = navIndex + delta;
  // Skip over entries whose shelf no longer exists, in the direction of travel.
  while (i >= 0 && i < navHistory.length && !shelfExists(navHistory[i])) i += delta;
  if (i < 0 || i >= navHistory.length) return;
  const uid = navHistory[i];
  navIndex = i;
  setFocusedShelf(uid);
  loadShelf();
  renderNav();
}

function renderNav() {
  const back = $('#btnNavBack');
  const fwd = $('#btnNavFwd');
  if (back) {
    let i = navIndex - 1;
    while (i >= 0 && !shelfExists(navHistory[i])) i--;
    back.disabled = i < 0;
  }
  if (fwd) {
    let i = navIndex + 1;
    while (i < navHistory.length && !shelfExists(navHistory[i])) i++;
    fwd.disabled = i >= navHistory.length;
  }
}

function setFocusedShelf(uid, { keepScroll = false } = {}) {
  closeBranchPop();
  state.shelf = uid;
  $$('#shelves .chip').forEach((x) => x.classList.toggle('on', x.dataset.uid === uid));
  const active = $('#shelves .chip.on');
  if (active && !keepScroll) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderCrumb();
  renderSideShelf();
  renderDest();
}

/* Sidebar mirror of the shelf actions. Only a real shelf can be deleted or
   given a sub-shelf, so the buttons follow the focused view; "New shelf" is
   always available because it creates a root shelf. */
function renderSideShelf() {
  const box = $('#sideShelf');
  if (!box) return;
  const show = state.view === 'library';
  box.hidden = !show;
  if (!show) return;

  // Creating a root shelf is always available — including on "All books", so
  // you can add a nested shelf while browsing the whole library.
  const rootBtn = $('#btnSideNewRoot');
  if (rootBtn) {
    rootBtn.hidden = false;
    rootBtn.title = t('lib.newShelf');
  }

  const uid = state.shelf;
  const isReal = uid && uid !== 'all' && uid !== 'noshelf' && uid !== 'folder';
  const shelf = isReal ? (state.shelves || []).find((s) => s.uid === uid) : null;

  // Title is the focused shelf's name; the count is what lives beneath it.
  const nameEl = $('#sideShelfName');
  if (nameEl) {
    nameEl.textContent = shelf
      ? shelf.name
      : uid === 'noshelf' ? t('lib.noShelf')
      : uid === 'folder' ? t('lib.browseFolder')
      : t('lib.all');
  }
  const countEl = $('#sideShelfCount');
  if (countEl) {
    const n = shelf ? subtreeBookCount(shelf.uid) : (state.books || []).length;
    countEl.textContent = n ? String(n) : '';
    countEl.title = t('lib.booksCount', { n });
  }
  const pathEl = $('#sideShelfPath');
  if (pathEl) {
    const target = beaconTarget();
    const folder = (target?.dir || '').split('/').filter(Boolean).pop() || '';
    pathEl.textContent = folder && folder !== nameEl?.textContent ? folder : '';
    pathEl.title = target?.dir || '';
  }

  // Nothing in the icon row applies to "All books" / "No shelf" / the folder
  // browser — there is a drop zone right below for the one thing that does. Hide
  // the row rather than showing two dead buttons.
  const actRow = $('#sideActRow');
  if (actRow) actRow.hidden = !isReal;
  const sub = $('#btnSideSubShelf');
  if (sub) {
    sub.disabled = !isReal;
    sub.title = t('lib.addNested');
  }
  const ren = $('#btnSideRenameShelf');
  if (ren) {
    ren.disabled = !isReal;
    ren.title = t('lib.renameShelf');
  }
  // Hide the whole delete section rather than showing it greyed out — a
  // disabled destructive control still invites a click, and there is nothing to
  // delete on "All books", "No shelf" or the folder browser anyway.
  const delFoot = $('#sideShelfFoot');
  if (delFoot) delFoot.hidden = !isReal;
  const del = $('#btnSideDelShelf');
  if (del) {
    del.disabled = !isReal;
    del.title = t('lib.deleteShelf');
  }
  // Branch navigation: the parent (when nested) and the direct children, in
  // their own panel above this one.
  const up = $('#sideUp');
  if (up) {
    const parent = shelf && shelf.parent
      ? (state.shelves || []).find((x) => x.uid === shelf.parent)
      : null;
    up.hidden = !parent;
    if (parent) {
      const nm = $('#sideUpName');
      if (nm) nm.textContent = parent.name;
      up.title = t('lib.goUp', { name: parent.name });
    }
  }
  renderSideSubList(shelf ? shelf.uid : null);

  const zone = $('#sideDrop');
  if (zone) zone.title = t('lib.addFilesHere');
}

/* Direct sub-shelves of the focused shelf, as a scrolling list in the sidebar.
   Selecting one focuses it, so a deep branch can be walked without the chip
   strip collapsing everything into a popup. */
function renderSideSubList(parentUid) {
  const box = $('#sideSubList');
  const body = $('#sideSubBody');
  if (!box || !body) return;

  const kids = parentUid ? subShelvesOf(parentUid) : [];
  if (!kids.length) { box.hidden = true; body.innerHTML = ''; return; }

  box.hidden = false;
  body.innerHTML = '';
  kids.forEach((kid) => {
    const row = document.createElement('button');
    row.className = 'sub-row';
    row.title = kid.name;
    row.innerHTML = `<span class="sub-name"></span><em class="sub-count"></em>`;
    row.querySelector('.sub-name').textContent = kid.name;
    row.querySelector('.sub-count').textContent = String(subtreeBookCount(kid.uid) || 0);
    const more = subShelvesOf(kid.uid).length > 0;
    if (more) row.classList.add('has-more');
    row.onclick = () => navigateToShelf(kid.uid);
    body.appendChild(row);
  });
}

/* ---------------- rename shelf ---------------- */
let pendingRename = null;

function openRenameDialog(shelf) {
  if (!shelf) return;
  pendingRename = shelf;
  const input = $('#renName');
  if (input) {
    input.value = shelf.name;
    input.select();
  }
  $('#renDlg').hidden = false;
  setTimeout(() => $('#renName')?.focus(), 30);
}

function closeRenameDialog() {
  const el = $('#renDlg');
  if (el) el.hidden = true;
  pendingRename = null;
}

async function confirmRenameShelf() {
  const shelf = pendingRename;
  const input = $('#renName');
  const name = (input?.value || '').trim();
  if (!shelf) return;
  if (!name) {
    toast(t('lib.renameEmpty'), 'err');
    return;
  }
  if (name === shelf.name) { closeRenameDialog(); return; }

  const go = $('#renDlgGo');
  if (go) go.disabled = true;
  try {
    await renameShelf(shelf.uid, name);
    closeRenameDialog();
    toast(t('lib.renamed', { name }), 'ok');
    // Reflect it locally so the strip and panel update without waiting.
    shelf.name = name;
    renderShelves();
    renderCrumb();
    renderSideShelf();
    loadLibrary(true).catch(() => {});
  } catch (e) {
    toast(t('lib.renameFail', { err: (e && e.message) || '' }), 'err');
  } finally {
    if (go) go.disabled = false;
  }
}

function focusShelf(uid, { keepScroll = false, load = true } = {}) {
  setFocusedShelf(uid, { keepScroll });
  if (!load) return;
  if (uid === 'folder') {
    openPicker(state.folderPath || '/storage/emulated/0', (dir) => {
      state.folderPath = dir;
      loadFolderBooks(dir);
    });
    return;
  }
  loadShelf();
}

/* Breadcrumb for the focused shelf, with a "new subshelf" shortcut. */
function renderCrumb() {
  const el = $('#libCrumb');
  if (!el) return;
  el.innerHTML = '';
  if (state.view !== 'library') return;
  const shelf = (state.shelves || []).find((s) => s.uid === state.shelf);
  if (!shelf) {
    el.innerHTML = `<span class="crumb-root">${escapeHTML(t('lib.all'))}</span>`;
    return;
  }
  const chain = [];
  let cur = shelf;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parent ? (state.shelves || []).find((s) => s.uid === cur.parent) : null;
  }
  chain.forEach((c, i) => {
    if (i) el.appendChild(Object.assign(document.createElement('span'), { className: 'crumb-sep', textContent: '›' }));
    const b = document.createElement('button');
    b.className = 'crumb';
    b.textContent = c.name;
    b.onclick = () => navigateToShelf(c.uid);
    el.appendChild(b);
  });
  // Navigation only — every shelf action lives in the sidebar panel now, so it
  // is not duplicated up here.
}

/* Rename a shelf. The endpoint wants the shelf id twice — `idString` and
   `file` — plus the new `name`; omitting `file` reports success and does
   nothing, the same trap as delete. */
async function renameShelf(uid, name) {
  try {
    const r = await postJSON('/api/library/rename', { idString: uid, file: uid, name });
    if (!r || r.successful === false) throw new Error((r && r.message) || 'rename failed');
  } catch (e) {
    // The device rejects a duplicate name rather than overwriting it, and says
    // so as "exist same name bookshelf" — turn that into something readable.
    if (/exist same name/i.test(String(e && e.message))) {
      throw new Error(t('lib.renameExists'));
    }
    throw e;
  }
  invalidateLibrary();
  return true;
}

/* The chip strip order, as the user sees it: pseudo shelves removed. Returns
   the shelf after `uid`, else the one before it, else 'all'. */
function neighbourShelfUid(uid) {
  // renderShelves paints roots in state.shelves order, so that order is the
  // strip the user actually sees.
  const order = ['all']
    .concat((state.shelves || []).filter((s) => !s.parent).map((s) => s.uid))
    .concat(['noshelf', 'folder']);
  const idx = order.indexOf(uid);
  if (idx === -1) return 'all';
  for (let i = idx + 1; i < order.length; i++) {
    if (order[i] !== uid) return order[i];
  }
  for (let i = idx - 1; i >= 0; i--) {
    if (order[i] !== uid) return order[i];
  }
  return 'all';
}

/* Explain exactly what deleting does before doing it. Books are never deleted:
   the device only drops the shelf record, so anything filed in it becomes
   unshelved and stays reachable from "No shelf". Sub-shelves are emptied of
   their parent and surface at the top level, so say that too. */
let pendingDelete = null;

function removeShelf(shelf) {
  pendingDelete = shelf;
  const kids = subShelvesOf(shelf.uid);
  const books = subtreeBookCount(shelf.uid);

  $('#delTarget').textContent = shelf.name;

  const parts = [];
  if (books) parts.push(t('lib.delBooksMoved', { n: books }));
  if (kids.length) parts.push(t('lib.delKidsPromoted', { n: kids.length }));
  $('#delNote').textContent = parts.length ? parts.join(' ') : t('lib.delEmpty');

  const keep = $('#delKeep');
  keep.hidden = books === 0;
  keep.textContent = books ? t('lib.delKeepSafe') : '';

  // A shelf holding books needs its name typed out — a plain confirm is one
  // stray click away from a mistake. An empty shelf has nothing to lose.
  const wrap = $('#delConfirmWrap');
  const input = $('#delConfirm');
  const label = $('#delConfirmLabel');
  const mustType = books > 0;
  if (wrap) wrap.hidden = !mustType;
  if (input) input.value = '';
  if (label) label.textContent = t('lib.delTypeName', { name: shelf.name });

  $('#delDlg').hidden = false;
  syncDelEnabled();
  setTimeout(() => (mustType ? input : $('#delDlgGo'))?.focus(), 30);
}

/* The delete button stays disabled until the typed name matches exactly. */
function syncDelEnabled() {
  const go = $('#delDlgGo');
  const wrap = $('#delConfirmWrap');
  const input = $('#delConfirm');
  if (!go) return;
  if (!wrap || wrap.hidden) { go.disabled = false; return; }
  const want = (pendingDelete && pendingDelete.name ? pendingDelete.name : '').trim();
  go.disabled = !want || (input?.value || '').trim() !== want;
}

function closeDelDialog() {
  const el = $('#delDlg');
  if (el) el.hidden = true;
  pendingDelete = null;
}

async function confirmDeleteShelf() {
  const shelf = pendingDelete;
  if (!shelf) return;
  const go = $('#delDlgGo');
  if (go) go.disabled = true;
  try {
    // Decide the fallback before the shelf disappears: the strip is ordered, so
    // land on the next shelf, else the previous one, else "All books".
    const fallback = neighbourShelfUid(shelf.uid);

    await deleteShelf(shelf.uid);
    closeDelDialog();
    toast(t('lib.deleted', { name: shelf.name }), 'ok');

    // Reconcile locally so the strip updates even if the refresh is slow, and
    // promote any sub-shelves rather than orphaning them.
    const gone = new Set([shelf.uid]);
    (state.shelves || []).filter((x) => x.parent === shelf.uid)
      .forEach((x) => { x.parent = shelf.parent || null; });
    state.shelves = (state.shelves || []).filter((x) => !gone.has(x.uid));
    renderShelves();
    // Focus only; loading is left to the single refresh below.
    focusShelf(fallback, { keepScroll: true, load: false });
    loadLibrary(true).catch(() => {});
  } catch (e) {
    toast(t('lib.deleteFail', { err: (e && e.message) || '' }), 'err');
  } finally {
    if (go) go.disabled = false;
  }
}

/* ---------------- new shelf ---------------- */
let shelfParentUid = null;

function openShelfDialog(parentUid) {
  if (state.view !== 'library') return;
  shelfParentUid = parentUid || null;
  const parent = shelfParentUid
    ? (state.shelves || []).find((s) => s.uid === shelfParentUid)
    : null;
  // The device has no root shelf; omit `parent` to create at the top level.
  $('#shelfParent').value = shelfParentUid || '';
  $('#shelfWhere').textContent = parent ? parent.name : t('lib.topLevel');
  const input = $('#shelfName');
  input.value = '';
  $('#shelfDlg').hidden = false;
  setTimeout(() => input.focus(), 30);
}

function closeShelfDialog() {
  const el = $('#shelfDlg');
  if (el) el.hidden = true;
  shelfParentUid = null;
}

/* Create a shelf (nested when a parent is set) and focus it. */
async function createShelf(name, parentUid) {
  const body = { name };
  if (parentUid) body.parent = parentUid;
  const r = await postJSON('/api/library', body);
  const d = (r && r.data) || {};
  if (!d.idString) throw new Error((r && r.message) || 'create failed');
  invalidateLibrary();
  return d.idString;
}

/* Delete a shelf. The device deserialises the body into a `Library` object, so
   it has to receive the shelf's own record — a bare `{idString}` is accepted
   with successful:true but silently does nothing. Sending only `idString` also
   makes the server append "-1" to the name, which is why this passes the whole
   record back. Books inside are not deleted; they fall back to "No shelf". */
async function deleteShelf(uid) {
  const tree = await getLibraryTree(true);
  const flat = flattenShelves(tree);
  const shelf = flat.find((s) => s.uid === uid);
  if (!shelf) throw new Error('shelf not found');
  const node = findShelfNode(tree, uid);
  const lib = (node && node.library) || { idString: uid, name: shelf.name };
  const r = await postJSON('/api/library/delete', lib);
  if (!r || r.successful === false) throw new Error((r && r.message) || 'delete failed');
  invalidateLibrary();
  return true;
}

function findShelfNode(node, uid) {
  for (const c of node.children || []) {
    if (c.library && c.library.idString === uid) return c;
    const hit = findShelfNode(c, uid);
    if (hit) return hit;
  }
  return null;
}

/* The API's `limit` is a SHARED budget across the 39 shelves AND the books, and
   the book list for `libraryUniqueId:null` is greedy/reverse-sorted, so "all books"
   cannot be paged — it would return a handful and never change. Fetch every shelf
   separately instead and merge. Each shelf is small (max ~39), so limit=300 is safe. */
const SHELF_LIMIT = 300;

/* Aggregation cache: the "all books" view needs 36 shelf responses, so keep the
   merged result in memory keyed by the shelf list. Cache entries already hold
   the raw responses; this avoids re- merging on every visit. */
let aggCache = null; // { sig, books }

const shelvesSig = () => state.shelves.map((s) => s.uid).join(',');

/* Render immediately from cached per-shelf data if anything is available. */
function paintFromCache() {
  if (!state.shelves.length) return false;
  const lists = state.shelves.map((s) => {
    const url = `${state.base}/api/library?args=${enc({
      limit: SHELF_LIMIT, offset: 0, sortBy: 'CreationTime',
      order: 'Desc', libraryUniqueId: s.uid,
    })}`;
    return cacheGet(cacheKey(url));
  });
  if (!lists.some(Boolean)) return false;
  if (state.shelf === 'all') {
    // Always paint from cache — even a partial set beats a blank grid, and the
    // network pass below replaces it with the complete union.
    const seen = new Set();
    const books = [];
    lists.forEach((hit) => {
      if (!hit) return;
      (hit.data.visibleBookList || []).forEach((b) => {
        const k = b.metadata?._id || b.name;
        if (k && !seen.has(k)) { seen.add(k); books.push(b); }
      });
    });
    books.sort((a, b) => (b.metadata?.createdAt || '').localeCompare(a.metadata?.createdAt || ''));
    state.books = books;
    state.libTotal = books.length;
  } else {
    const shelf = state.shelves.find((s) => s.uid === state.shelf);
    if (!shelf) return false;
    const url = `${state.base}/api/library?args=${enc({
      limit: SHELF_LIMIT, offset: 0, sortBy: 'CreationTime',
      order: 'Desc', libraryUniqueId: state.shelf,
    })}`;
    const hit = cacheGet(cacheKey(url));
    if (!hit) return false;
    state.books = hit.data.visibleBookList || [];
    state.libTotal = hit.data.bookCount ?? state.books.length;
  }
  renderBooks();
  return true;
}

/* Run `fn` over `items` with at most `limit` in flight. The device's HTTP
   server serialises work, so a wide fan-out is slower than a small pool. */
async function pMap(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/* Every load gets a generation. Switching shelves bumps it, so a request that
   lands after the user has moved on can no longer repaint the grid or overwrite
   state.books with the previous shelf's contents. Without this, clicking away
   from "All books" while its ~114 requests were still in flight left the new
   shelf showing either the wrong books or the failure box. */
let loadGen = 0;
let loadInFlight = null;
let loadQueued = null;

/* Only one shelf fetch runs at a time. If something asks while a load is still
   going, the request is remembered and re-run once, after the current load
   finishes — without this, the "render, then refresh" sequence after a delete
   started two full passes over the grid. */
function loadShelf() {
  if (loadInFlight) {
    loadQueued = true;
    return loadInFlight;
  }
  const run = (async () => {
    try {
      await loadShelfOnce();
    } finally {
      loadInFlight = null;
      if (loadQueued) {
        loadQueued = null;
        loadShelf();
      }
    }
  })();
  loadInFlight = run;
  return run;
}

async function loadShelfOnce() {
  const grid = $('#books');
  const gen = ++loadGen;
  const stale = () => gen !== loadGen;

  // Paint cached results instantly so the view never blocks on the device.
  const painted = paintFromCache();
  if (!painted) {
    grid.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  }
  try {
    if (state.shelf === 'all') {
      // A parent shelf does not return its children's books, so the union has to
      // be gathered from every node in the tree — up to ~114 of them. Firing all
      // of those at once stalls the device's single-threaded HTTP server, so run
      // a small pool and paint as batches land.
      // Seed from the cached cards already on screen so they are not rebuilt.
      // paintFromCache painted them before this network pass started. Keyed by
      // book id, not object identity: the network returns fresh objects for the
      // same books, so an identity Set re-appended all 1448 of them.
      const bookKey = (b) => b.metadata?._id || b.name;
      const cachedBooks = state.shelf === 'all' ? (state.books || []).slice() : [];
      const seen = new Set();
      const books = cachedBooks.slice();
      const shown = new Set();
      cachedBooks.forEach((b) => {
        const k = bookKey(b);
        if (!k) return;
        seen.add(k);
        shown.add(k);
      });
      let cleared = true;
      let done = 0;
      // Append only what is new since the last batch. Re-rendering the whole
      // grid here caused a visible redraw on every batch — 114 shelves meant 14
      // full repaints per "All books" refresh.
      const paint = () => {
        if (stale()) return;
        const fresh = books.filter((b) => {
          const k = bookKey(b);
          return k && !shown.has(k);
        });
        if (!fresh.length) return;
        if (!cleared) {
          // No cache was painted (nothing else on screen): drop the skeletons.
          const g = $('#books');
          if (g && !g.querySelector('.book')) g.innerHTML = '';
          cleared = true;
        }
        fresh.forEach((b) => shown.add(bookKey(b)));
        state.books = books.slice();
        state.libTotal = books.length;
        // Keep each batch readable in the order the rest of the app uses.
        fresh.sort((a, b) => (b.metadata?.createdAt || '').localeCompare(a.metadata?.createdAt || ''));
        appendBooks(fresh);
      };
      // Top-level shelves go first: they hold most books and the device indexes
      // them by default, so the grid fills fast. Nested ones stream in after.
      const tiers = [
        state.shelves.filter((s) => !s.depth),
        state.shelves.filter((s) => s.depth),
      ];
      for (const tier of tiers) {
        if (stale()) return;
        await pMap(tier, 5, async (s) => {
          if (stale()) return;
          try {
            const r = await getLibrary(s.uid, 0, SHELF_LIMIT);
            (r.visibleBookList || r.data?.visibleBookList || []).forEach((b) => {
              const key = b.metadata?._id || b.name;
              if (key && !seen.has(key)) { seen.add(key); books.push(b); }
            });
          } catch { /* a single shelf failing must not sink the view */ }
          done++;
          if (done % 8 === 0) paint();
        });
      }
      paint();
    } else if (state.shelf === 'noshelf') {
      state.books = state.unshelved || [];
      state.libTotal = state.books.length;
    } else if (state.shelf === 'folder') {
      state.books = state.folderBooks || [];
      state.libTotal = state.books.length;
    } else {
      // Capture the target before awaiting: `state.shelf` may change under us.
      const uid = state.shelf;
      const r = await getLibrary(uid, 0, SHELF_LIMIT);
      if (stale()) return;
      state.books = r.visibleBookList || r.data?.visibleBookList || [];
      state.libTotal = r.bookCount ?? state.books.length;
    }
    if (stale()) return;
    // The "all" branch has already appended every batch; rendering again would
    // wipe and rebuild all ~1448 cards for no gain. Every other branch just
    // replaced state.books wholesale and does need the render.
    if (state.shelf !== 'all') renderBooks();
  } catch {
    // An abandoned load must not stamp an error over the shelf now on screen.
    if (stale()) return;
    grid.innerHTML = emptyBox(t('lib.booksFail'));
  }
}

function coverFor(b) {
  if (b._cover) return b._cover;
  if (b.coverPath) return thumbURL(b.coverPath);
  const mc = b.metadata?.bookCovers;
  if (mc && typeof mc === 'object') {
    const first = Object.values(mc).find((v) => typeof v === 'string' && v);
    if (first) return thumbURL(first);
  }
  return null;
}

/* ---------------- favorites, filtering, view mode ----------------
   A book is a favorite when the device says so: every book record carries
   metadata.favorite, which is the same flag the BOOX library shows. Reading it
   keeps this in step with the device instead of inventing a second list.

   Note the one-way limitation: EasyTransfer exposes library create/delete/move/
   rename/upload only — its action set has no favourite writer — so the star can
   reflect the device but not change it. toggling is refused with an explanation
   rather than faking a change that the next refresh would silently undo. */
function isFavorite(book) {
  if (!book) return false;
  const m = book.metadata || {};
  return m.favorite === 1 || m.favorite === true;
}

function favoritesWriteable() {
  return false;
}

function toggleFavorite() {
  toast(t('toast.favReadOnly'), 'err');
  return false;
}

/* The books that survive the current filters, in shelf order. */
function visibleBooks() {
  const q = (state.search || '').trim().toLowerCase();
  let list = state.books || [];
  if (state.favOnly) list = list.filter((b) => isFavorite(b));
  if (q) {
    list = list.filter((b) => {
      const name = (b.name || '').toLowerCase();
      const author = (b.metadata?.authorList || []).join(' ').toLowerCase();
      return name.includes(q) || author.includes(q);
    });
  }
  return list;
}

/* Tooltips are built in JS, so they must be recomputed on a language switch —
   data-i18n only covers what is in the HTML. */

/* ---------------- reading fonts ----------------
   The Tab X reads user fonts from /sdcard/Fonts — NeoReader lists them in its
   font picker and KOReader scans them too. Installing a font is therefore just
   an upload; no root and no system partition access are involved.

   The catalogue below is nicoverbruggen/ebook-fonts, a set of OFL-licensed
   faces retuned for E Ink. Not one face in its core collection covers Hebrew,
   so Hebrew-capable faces are marked explicitly — picking a Hebrew-less face
   for a Hebrew book would silently fall back and look like nothing happened. */
const FONT_DIR = '/storage/emulated/0/Fonts';
const FONT_REPO = 'https://raw.githubusercontent.com/nicoverbruggen/ebook-fonts/main/fonts';

const FONT_FACES = [
  { key: 'Libron', stack: 'Libron', dir: 'core', label: 'Libron', note: 'fonts.note.libron', heb: false, core: true },
  { key: 'Sourcerer', stack: 'Sourcerer', dir: 'core', label: 'Sourcerer', note: 'fonts.note.sourcerer', heb: false, core: true },
  { key: 'Cartisse', stack: 'Cartisse', dir: 'core', label: 'Cartisse', note: 'fonts.note.cartisse', heb: false, core: true },
  { key: 'NV_Charis', stack: 'NV Charis', dir: 'core', label: 'NV Charis', note: 'fonts.note.charis', heb: false, core: true },
  { key: 'NV_Garamond', stack: 'NV Garamond', dir: 'core', label: 'NV Garamond', note: 'fonts.note.garamond', heb: false, core: true },
  { key: 'NV_Palatium', stack: 'NV Palatium', dir: 'core', label: 'NV Palatium', note: 'fonts.note.palatium', heb: false, core: true },
  { key: 'NV_Bitter', stack: 'NV Bitter', dir: 'core', label: 'NV Bitter', note: 'fonts.note.bitter', heb: false, core: true },
  { key: 'NV_Legible_Next', stack: 'NV Legible Next', dir: 'core', label: 'NV Legible Next', note: 'fonts.note.legible', heb: false, core: true },
  { key: 'NV_Jost', stack: 'NV Jost', dir: 'core', label: 'NV Jost', note: 'fonts.note.jost', heb: false, core: true },
  { key: 'NV_Libertinus', stack: 'NV Libertinus', dir: 'extra', label: 'NV Libertinus', note: 'fonts.note.libertinus', heb: true, core: false },
];
const FONT_STYLES = ['Regular', 'Italic', 'Bold', 'BoldItalic'];

const fontsState = { tab: 'collection', q: '', installed: null, busy: {} };

function fontSizeLabel(bytes) {
  if (!bytes) return '';
  const kb = bytes / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} kB`;
}

/* Installed fonts are whatever sits in FONT_DIR whose name belongs to a face we
   know about. A face counts as installed only when all four styles are present,
   because NeoReader offers a face in its picker but renders missing styles by
   synthesising them — which looks wrong and is hard to attribute. */
async function scanInstalledFonts(force = false) {
  if (fontsState.installed && !force) return fontsState.installed;
  let names = [];
  try {
    const r = await listDir(FONT_DIR);
    const d = (r && r.data) || r || {};
    names = (d.list || []).map((e) => e.name).filter(Boolean);
  } catch { names = []; }
  const byFace = {};
  for (const f of FONT_FACES) {
    const styles = FONT_STYLES.filter((st) => names.includes(`${f.key}-${st}.ttf`));
    byFace[f.key] = styles;
  }
  fontsState.installed = { names, byFace };
  return fontsState.installed;
}

/* byFace holds bare style names ('Regular', 'Bold', ...), not filenames. */
function faceInstalled(key) {
  const got = (fontsState.installed && fontsState.installed.byFace[key]) || [];
  return FONT_STYLES.every((st) => got.includes(st));
}

function renderFontList() {
  const list = $('#fntList');
  const status = $('#fntStatus');
  if (!list) return;
  const q = fontsState.q.trim().toLowerCase();

  if (fontsState.tab === 'installed') {
    const inst = fontsState.installed || { names: [], byFace: {} };
    const rows = FONT_FACES.filter((f) => faceInstalled(f.key) || (inst.byFace[f.key] || []).length)
      .filter((f) => !q || f.label.toLowerCase().includes(q));
    list.innerHTML = '';
    if (!rows.length) {
      list.innerHTML = `<li class="fnt-empty">${escapeHTML(t('fonts.noneInstalled'))}</li>`;
    }
    for (const f of rows) {
      list.appendChild(fontRow(f, (inst.byFace[f.key] || []).length));
    }
    if (status) status.textContent = '';
    return;
  }

  const rows = FONT_FACES.filter((f) => !q || f.label.toLowerCase().includes(q)
    || t(f.note).toLowerCase().includes(q));
  list.innerHTML = '';
  if (!rows.length) list.innerHTML = `<li class="fnt-empty">${escapeHTML(t('fonts.noMatch'))}</li>`;
  for (const f of rows) list.appendChild(fontRow(f, null));
  if (status) status.textContent = '';
}

function fontRow(face, haveCount) {
  const li = document.createElement('li');
  li.className = 'fnt-row';
  const installed = faceInstalled(face.key);
  if (installed) li.classList.add('fnt-have');

  const meta = document.createElement('div');
  meta.className = 'fnt-meta';
  const name = document.createElement('div');
  name.className = 'fnt-name';
  name.style.fontFamily = `"${face.stack}", serif`;
  name.textContent = face.label;
  const desc = document.createElement('div');
  desc.className = 'fnt-desc';
  desc.textContent = t(face.note);
  meta.append(name, desc);

  const tags = document.createElement('div');
  tags.className = 'fnt-tags';
  if (face.core) {
    const b = document.createElement('span');
    b.className = 'fnt-badge';
    b.textContent = t('fonts.core');
    tags.appendChild(b);
  }
  if (face.heb) {
    const b = document.createElement('span');
    b.className = 'fnt-badge heb';
    b.textContent = t('fonts.hebrew');
    tags.appendChild(b);
  }
  meta.appendChild(tags);

  const act = document.createElement('button');
  act.className = 'btn' + (installed ? ' ghost' : ' primary');
  act.dataset.face = face.key;
  if (fontsState.busy[face.key]) {
    act.disabled = true;
    act.textContent = t('fonts.installing', { n: fontsState.busy[face.key].n, total: FONT_STYLES.length });
  } else if (installed) {
    act.classList.add('fnt-remove');
    act.textContent = t('fonts.remove');
    act.onclick = () => removeFontFace(face);
  } else {
    act.textContent = haveCount ? t('fonts.complete') : t('fonts.install');
    act.onclick = () => installFontFace(face);
  }
  if (haveCount !== null && haveCount > 0 && !installed) {
    const warn = document.createElement('span');
    warn.className = 'fnt-partial';
    warn.textContent = t('fonts.partial', { n: haveCount, total: FONT_STYLES.length });
    tags.appendChild(warn);
  }

  li.append(meta, act);
  return li;
}

async function installFontFace(face) {
  fontsState.busy[face.key] = { n: 0 };
  renderFontList();
  const status = $('#fntStatus');
  let done = 0;
  try {
    for (const style of FONT_STYLES) {
      const url = `${FONT_REPO}/${face.dir}/${face.key}-${style}.ttf`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${style}`);
      const blob = await res.blob();
      const file = new File([blob], `${face.key}-${style}.ttf`, { type: 'font/ttf' });
      await uploadFile(file, FONT_DIR, () => {});
      done += 1;
      fontsState.busy[face.key] = { n: done };
      if (status) status.textContent = t('fonts.progress', { name: face.label, n: done, total: FONT_STYLES.length });
      renderFontList();
    }
    toast(t('fonts.installedToast', { name: face.label }), 'ok');
  } catch (err) {
    toast(t('fonts.failed', { name: face.label, err: (err && err.message) || '' }), 'err');
  } finally {
    delete fontsState.busy[face.key];
    await scanInstalledFonts(true);
    renderFontList();
  }
}

async function removeFontFace(face) {
  fontsState.busy[face.key] = { n: 0 };
  renderFontList();
  try {
    for (const style of FONT_STYLES) {
      const p = `${FONT_DIR}/${face.key}-${style}.ttf`;
      try { await deletePath(p); } catch { /* already gone */ }
    }
    toast(t('fonts.removed', { name: face.label }), 'ok');
  } catch (err) {
    toast(t('fonts.failedRemove', { name: face.label, err: (err && err.message) || '' }), 'err');
  } finally {
    delete fontsState.busy[face.key];
    await scanInstalledFonts(true);
    renderFontList();
  }
}

/* Previews need the real files. The device serves any file over
   /api/storage/file, so the installed faces are registered as @font-face
   straight from the device rather than bundled into the app. */
async function registerInstalledFontFaces() {
  const inst = fontsState.installed;
  if (!inst) return;
  const style = $('#fntFontFaces') || (() => {
    const el = document.createElement('style');
    el.id = 'fntFontFaces';
    document.head.appendChild(el);
    return el;
  })();
  const face = { Regular: 'normal', Italic: 'italic', Bold: 'normal', BoldItalic: 'italic' };
  const weight = { Regular: '400', Italic: '400', Bold: '700', BoldItalic: '700' };
  style.textContent = FONT_FACES.flatMap((f) => FONT_STYLES
    .filter((st) => (inst.byFace[f.key] || []).includes(st))
    .map((st) => `@font-face{font-family:"${f.stack}";src:url("${state.base}/api/storage/file?args=${encodeURIComponent(`${FONT_DIR}/${f.key}-${st}.ttf`)}");font-style:${face[st]};font-weight:${weight[st]};font-display:swap}`))
    .join('\n');
}

async function openFonts() {
  const dlg = $('#fntDlg');
  if (!dlg) return;
  dlg.hidden = false;
  $('#btnFonts')?.setAttribute('aria-pressed', 'true');
  await scanInstalledFonts(true);
  await registerInstalledFontFaces();
  renderFontList();
}

function closeFonts() {
  const dlg = $('#fntDlg');
  if (dlg) dlg.hidden = true;
  $('#btnFonts')?.setAttribute('aria-pressed', 'false');
}

function initFonts() {
  $('#btnFonts')?.addEventListener('click', () => openFonts());
  $('#fntDlgClose')?.addEventListener('click', closeFonts);
  $('#fntDlgDone')?.addEventListener('click', closeFonts);
  $('#fntDlg')?.addEventListener('click', (e) => { if (e.target.id === 'fntDlg') closeFonts(); });

  const tabColl = $('#fntTabColl');
  const tabInst = $('#fntTabInst');
  const setTab = (tab) => {
    fontsState.tab = tab;
    tabColl?.setAttribute('aria-selected', String(tab === 'collection'));
    tabInst?.setAttribute('aria-selected', String(tab === 'installed'));
    tabColl?.classList.toggle('on', tab === 'collection');
    tabInst?.classList.toggle('on', tab === 'installed');
    renderFontList();
  };
  tabColl?.addEventListener('click', () => setTab('collection'));
  tabInst?.addEventListener('click', () => setTab('installed'));

  const search = $('#fntSearch');
  if (search) {
    search.addEventListener('input', () => { fontsState.q = search.value; renderFontList(); });
  }
  setTab('collection');
}

function renderLibraryTools() {
  const fav = $('#btnFavOnly');
  if (fav) fav.title = state.favOnly ? t('lib.favOnlyOn') : t('lib.favOnly');
  const view = $('#btnViewMode');
  if (view) view.title = state.viewMode === 'list' ? t('lib.galleryView') : t('lib.listView');
  const srch = $('#libSearch');
  if (srch) srch.placeholder = t('lib.searchBooks');
  const back = $('#btnNavBack');
  if (back) back.title = t('lib.back');
  const fwd = $('#btnNavFwd');
  if (fwd) fwd.title = t('lib.fwd');
  const clr = $('#libSearchClear');
  if (clr) clr.setAttribute('aria-label', t('lib.clear'));
  const fnt = $('#btnFonts');
  if (fnt) fnt.title = t('fonts.title');
  const fs = $('#fntSearch');
  if (fs) fs.placeholder = t('fonts.search');
  if (!$('#fntDlg')?.hidden) renderFontList();
}

/* Filters stay put when you change shelf: if favorites-only is on, the shelf you
   switch to shows its own favorites rather than quietly dropping the filter.
   Search is kept too, so the same term can be carried across shelves; the clear
   button is the explicit way out. */
function clearFilters() {
  state.search = '';
  state.favOnly = false;
  const el = $('#libSearch');
  if (el) el.value = '';
  const clear = $('#libSearchClear');
  if (clear) clear.hidden = true;
  const fav = $('#btnFavOnly');
  if (fav) { fav.classList.remove('on'); fav.setAttribute('aria-pressed', 'false'); }
  applyFilters();
}

function applyFilters() {
  renderLibraryTools();
  const grid = $('#books');
  if (!grid) return;
  // Reveal/hide the cards already built rather than rebuilding the grid: with
  // ~1400 books, re-running makeBookCard on every keystroke is not usable.
  const allowed = new Set(visibleBooks());
  let shown = 0;
  grid.querySelectorAll('.book').forEach((el) => {
    const b = el.__book;
    const keep = b && allowed.has(b);
    el.hidden = !keep;
    if (keep) shown++;
  });
  const clearBtn = $('#libSearchClear');
  if (clearBtn) clearBtn.hidden = !(state.favOnly || (state.search || '').trim());
  const note = $('#libFilterNote');
  if (note) {
    const filtering = state.favOnly || (state.search || '').trim();
    note.hidden = !filtering;
    note.textContent = filtering ? t('lib.filterCount', { n: shown }) : '';
  }
  if (!shown) {
    let empty = grid.querySelector('.filter-empty');
    if (!empty) {
      // emptyBox returns markup, so wrap it before touching it as a node.
      const wrap = document.createElement('div');
      wrap.innerHTML = emptyBox(t('lib.noMatches'));
      empty = wrap.firstElementChild;
      empty?.classList.add('filter-empty');
      if (empty) grid.appendChild(empty);
    }
    if (empty) empty.hidden = false;
  } else {
    grid.querySelector('.filter-empty')?.remove();
  }
}

function setViewMode(mode) {
  state.viewMode = mode === 'list' ? 'list' : 'gallery';
  document.body.classList.toggle('list-view', state.viewMode === 'list');
  const btn = $('#btnViewMode');
  if (btn) {
    btn.setAttribute('aria-pressed', state.viewMode === 'list' ? 'true' : 'false');
    btn.title = state.viewMode === 'list' ? t('lib.galleryView') : t('lib.listView');
  }
  try { localStorage.setItem('boox.viewMode', state.viewMode); } catch { /* ignore */ }
}

/* Build one card. Pulled out of renderBooks so the "All books" view can append
   results as shelves arrive instead of rebuilding the whole grid each batch. */
function makeBookCard(b) {
  {
    const name = b.name || b.metadata?._id?.split('/').pop() || 'Untitled';
    const clean = name.replace(/\.(pdf|epub|mobi|azw3?|fb2|djvu|cbz|cbr)$/i, '');
    const author = (b.metadata?.authorList || []).join(', ');
    const pct = parseInt(b.progressPercent) || 0;
    const cover = coverFor(b);
    const el = document.createElement('div');
    el.className = 'book';
    el.__book = b;
    el.title = name;
    const bookPath = b.metadata?._id;
    el.dataset.key = bookPath || name;
    el.innerHTML = `
      <div class="cover">
        ${cover ? `<img loading="lazy" alt="" src="${cover}">` : '<div class="t"></div>'}
        <span class="fmt">${escapeHTML(fileExt(name))}</span>
        ${pct ? `<div class="pr"><i style="width:${pct}%"></i></div>` : ''}
      </div>
      <div class="cap"><b></b><span></span></div>`;
    if (!cover) el.querySelector('.t').textContent = clean;
    el.querySelector('.cap b').textContent = clean;
    el.querySelector('.cap span').textContent = author || b.progressPercent || t('lib.notStarted');

    // Star sits on the cover; the context menu offers the same toggle so a list
    // row can be starred without hunting for the badge.
    const star = document.createElement('button');
    const fav = isFavorite(b);
    star.className = 'star' + (fav ? ' on' : '');
    star.type = 'button';
    star.title = fav ? t('lib.favoriteOn') : t('lib.favoriteReadOnly');
    star.setAttribute('aria-pressed', fav ? 'true' : 'false');
    star.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z"/></svg>';
    star.onclick = (e) => {
      e.stopPropagation();
      toggleFavorite();
    };
    el.querySelector('.cover').appendChild(star);

    // Right-click (and long-press) toggles the same favorite flag.
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      toggleFavorite();
    });

    el.onclick = () => {
      const p = b.metadata?._id;
      if (p) window.BooxReader.open(p, name);
      else toast(t('toast.noPath'), 'err');
    };
    // drag a card onto the beacon to relocate the file
    const srcPath = b.metadata?._id;
    if (srcPath) {
      el.draggable = true;
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-boox-item', JSON.stringify([srcPath]));
        // Must allow copy as well: effectAllowed caps what a drop target may ask
        // for, so 'move' here makes dropEffect='copy' illegal and the ⌘-drag
        // silently degrades to a move.
        e.dataTransfer.effectAllowed = 'copyMove';
        window.__booxDragCount = '1';
        draggedCard = el;
        el.classList.add('dragging');
        el.classList.toggle('copying', dropIsCopy(null));
        setChipCopyBadge(el, dropIsCopy(null));
        // Lets the sidebar drop zone grow while a book is in flight.
        document.body.classList.add('dragging-book');
      });
      el.addEventListener('dragend', () => {
        el.classList.remove('dragging');
        el.classList.remove('copying');
        setChipCopyBadge(el, false);
        if (draggedCard === el) draggedCard = null;
        window.__booxDragCount = '';
        document.body.classList.remove('dragging-book');
      });
    }
    return el;
  }
}

/* Append cards without touching the ones already on screen. */
function appendBooks(list) {
  const grid = $('#books');
  if (!grid || !list.length) return;
  // Drop the placeholder/skeleton, but never wipe real cards.
  if (!grid.querySelector('.book')) grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  list.forEach((b) => frag.appendChild(makeBookCard(b)));
  grid.appendChild(frag);
  applyFilters();
}

function renderBooks() {
  const grid = $('#books');
  grid.innerHTML = '';
  if (!state.books.length) {
    // When a filter is active, applyFilters decides what message fits.
    grid.innerHTML = (state.favOnly || (state.search || '').trim())
      ? '' : emptyBox(t('lib.empty'));
    applyFilters();
    return;
  }
  const frag = document.createDocumentFragment();
  state.books.forEach((b) => frag.appendChild(makeBookCard(b)));
  grid.appendChild(frag);
  applyFilters();
}

/* Media categories come from the device in English; translate for display. */
const mediaLabel = (n) => {
  const k = 'media.' + n;
  const v = t(k);
  return v === k ? n : v;
};

const escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadMedia() {
  const chips = $('#mediaChips'), box = $('#mediaBox');
  box.innerHTML = '<div class="skel"></div><div class="skel"></div>';
  try {
    const cats = await getMedia();
    chips.innerHTML = '';
    cats.forEach((c) => {
      const b = document.createElement('button');
      b.className = 'chip' + (c.type === state.mediaType ? ' on' : '');
      b.innerHTML = `${escapeHTML(mediaLabel(c.name))} <em>${c.count}</em>`;
      b.onclick = () => { state.mediaType = c.type; loadMedia(); };
      chips.appendChild(b);
    });
    const r = await getMediaList(state.mediaType);
    const items = (r.data || r).list || [];
    box.innerHTML = '';
    if (!items.length) { box.innerHTML = emptyBox(t('media.empty')); return; }
    const grid = document.createElement('div');
    grid.className = 'tiles';
    items.forEach((e) => {
      const isImg = /\.(png|jpe?g|gif|webp|bmp)$/i.test(e.name);
      const t = document.createElement('div');
      t.className = 'tile';
      t.innerHTML = `
        <div class="thumb">${isImg
          ? `<img loading="lazy" src="${thumbURL(e.thumbnail || e.path)}" alt="">`
          : ICON.file}
          <span class="fmt">${escapeHTML(fileExt(e.name))}</span></div>
        <div class="cap"><b></b><span dir="ltr" style="unicode-bidi:isolate">${fmtSize(e.size)}</span></div>`;
      t.querySelector('.cap b').textContent = e.name;
      t.onclick = () => {
        if (READABLE.test(e.name)) window.BooxReader.open(e.path, e.name);
        else window.open(fileURL(e.path), '_blank');
      };
      grid.appendChild(t);
    });
    box.appendChild(grid);
  } catch { box.innerHTML = emptyBox(t('media.loadFail')); }
}

/* ---------------- transfer ---------------- */

/* ---------------- folder picker ----------------
   A real browser for device folders. The previous UI had a static destination
   label with no way to change it, so uploads were stuck at whatever the Files
   view happened to be showing. */
let pickerDir = '/storage/emulated/0';
let pickerOnPick = null;

function openPicker(startDir, onPick) {
  pickerOnPick = onPick;
  pickerDir = startDir || '/storage/emulated/0';
  const el = $('#picker');
  if (!el) return;
  el.hidden = false;
  loadPickerDir(pickerDir);
}

function closePicker() {
  const el = $('#picker');
  if (el) el.hidden = true;
  pickerOnPick = null;
}

function pickerParent(dir) {
  const parts = dir.split('/').filter(Boolean);
  if (parts.length <= 1) return '/storage/emulated/0';
  parts.pop();
  return '/' + parts.join('/');
}

async function loadPickerDir(dir) {
  pickerDir = dir;
  $('#pickerPath').textContent = dir;
  const list = $('#pickerList');
  list.innerHTML = '<div class="picker-empty">' + t('pick.loading') + '</div>';
  try {
    const r = await api('/api/storage', { args: { dir, refresh: false } });
    const d = r.data || r;
    const dirs = (d.list || []).filter((e) => e.dir)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    list.innerHTML = '';
    if (!dirs.length) {
      list.innerHTML = '<div class="picker-empty">' + t('pick.noSub') + '</div>';
      return;
    }
    for (const e of dirs) {
      const b = document.createElement('button');
      b.className = 'picker-item';
      b.innerHTML = `${ICON.folder}<span class="n"></span><span class="c">open</span>`;
      b.querySelector('.n').textContent = e.name;
      b.onclick = () => loadPickerDir(e.path);
      list.appendChild(b);
    }
  } catch {
    list.innerHTML = '<div class="picker-empty">' + t('pick.readFail') + '</div>';
  }
}

/* ---------------- relocate ----------------
   Moving uses the device's real endpoint, POST /api/storage/file/move, which
   renames server-side instead of copying bytes through the browser. The old
   download -> upload -> delete fallback is kept for devices that reject it:
   that path can lose data if the destination already holds the same name, so
   it verifies the copy by byte length and requires `force` to overwrite. */
/* DELETE with a plain path arg (api() JSON-encodes, which silently no-ops). */
async function deleteRaw(path) {
  const u = `${state.base}/api/storage/delete?args=${encodeURIComponent(path)}`;
  const r = await fetch(u, { method: 'DELETE' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/* Ask the device to move each path into destDir. Returns true on success. */
async function nativeMove(paths, destDir) {
  const body = {
    force: false,
    parent: destDir,
    map: {
      selectedMap: {
        null: { count: 0, selectedAllMode: false, selectedList: paths },
      },
    },
  };
  const j = await postJSON('/api/storage/file/move', body);
  return !!(j && j.successful);
}

/* Copy through the browser when the device refuses the native move. */
async function copyThenDelete(path, destDir, onProgress) {
  const name = path.split('/').pop();
  const resp = await fetch(`${state.base}/api/storage/file?args=${enc(path)}`);
  if (!resp.ok) throw new Error(`read failed (${resp.status})`);
  const buf = await resp.arrayBuffer();
  if (!buf.byteLength) throw new Error('file is empty');

  const file = new File([buf], name, {
    type: resp.headers.get('Content-Type') || 'application/octet-stream',
  });
  await uploadFile(file, destDir, (p) => onProgress && onProgress(name, p));

  const check = await fetch(`${state.base}/api/storage/file?args=${enc(destDir + '/' + name)}`);
  if (!check.ok) throw new Error('copy not found after upload');
  const copied = await check.arrayBuffer();
  if (copied.byteLength !== buf.byteLength) throw new Error('size mismatch after copy');

  await deleteRaw(path);
}

/* Relocate a batch into destDir, reporting progress per file. */
async function relocateFiles(paths, destDir, onProgress) {
  const results = [];
  const dest = (destDir || '').replace(/\/+$/, '');
  const movable = [];

  for (const path of paths) {
    const parent = path.slice(0, path.lastIndexOf('/'));
    // Dropping onto the folder you are already in is a no-op. Without this the
    // legacy copy path lands the file on itself and the delete destroys it.
    if (parent === dest) {
      results.push({ path, ok: false, error: 'already here', skipped: true });
    } else {
      movable.push(path);
    }
  }
  if (!movable.length) return results;

  try {
    if (await nativeMove(movable, dest)) {
      for (const path of movable) {
        if (onProgress) onProgress(path.split('/').pop(), 100);
        results.push({ path, ok: true });
      }
      return results;
    }
  } catch {
    /* fall through to the copy path below */
  }

  for (const path of movable) {
    try {
      await copyThenDelete(path, destDir, onProgress);
      results.push({ path, ok: true });
    } catch (e) {
      results.push({ path, ok: false, error: e && e.message ? e.message : String(e) });
    }
  }
  return results;
}

/* Relocate with beacon feedback: per-file progress in the toast area. */
async function doRelocate(paths, destDir) {
  if (!paths || !paths.length) return;
  const target = beaconTarget();
  const el = $('#sideDrop');
  el.classList.add('working');
  const label = target ? target.label : destDir;

  // A shelf is a library grouping, not a folder: relocating onto one files the
  // books into it and leaves them on disk where they are.
  if (target && (target.kind === 'shelf' || target.kind === 'noshelf')) {
    const uid = target.kind === 'noshelf' ? 'noshelf' : target.shelfUid;
    toast(t('toast.moving', { n: paths.length, dest: label }), 'info');
    try {
      await addToShelf(paths, uid);
      invalidateLibrary();
      toast(t('toast.moved', { n: paths.length, dest: label }), 'ok');
      pulseBeacon();
    } catch (e) {
      toast(t('toast.moveFail', { n: paths.length, err: (e && e.message) || '' }), 'err');
    }
    el.classList.remove('working');
    refreshFocused();
    renderDest();
    return;
  }

  toast(t('toast.moving', { n: paths.length, dest: label }), 'info');

  const results = await relocateFiles(paths, destDir, (name, pct) => {
    const hint = $('#beaconHint');
    if (hint) hint.textContent = `${name} · ${pct}%`;
  });

  el.classList.remove('working');
  const ok = results.filter(r => r.ok).length;
  const skipped = results.filter(r => r.skipped);
  const failed = results.filter(r => !r.ok && !r.skipped);
  if (ok) {
    invalidateLibrary();
    toast(t('toast.moved', { n: ok, dest: label }), 'ok');
    pulseBeacon();
  }
  if (skipped.length && !ok && !failed.length) {
    toast(t('toast.alreadyHere', { n: skipped.length }), 'info');
  }
  if (failed.length) {
    toast(t('toast.moveFail', { n: failed.length, err: failed[0].error || '' }), 'err');
  }
  refreshFocused();
  renderDest();
}

/* Little success flash on the shelf panel. */
function pulseBeacon() {
  const el = $('#sideShelf');
  if (!el) return;
  el.classList.add('done');
  setTimeout(() => el.classList.remove('done'), 900);
}

/* The folder an upload should land in, depending on context.
   Library + a focused folder → that folder; otherwise the explicit destination. */
/* ---------------- drop beacon ----------------
   Shows only when we are in the Library AND a concrete target is known.
   "No shelf" counts as a target (it maps to the device's indexed folders), but a
   shelf is a virtual grouping with no path, so it is NOT a valid drop target. */
function beaconTarget() {
  if (state.view !== 'library') return null;
  if (state.shelf === 'folder' && state.folderPath) {
    return { dir: state.folderPath, label: state.folderPath.split('/').pop(), kind: 'folder' };
  }
  if (state.shelf === 'noshelf') {
    return { dir: state.upDir || state.path, label: t('lib.noShelf'), kind: 'noshelf' };
  }
  if (state.shelf === 'all') {
    return { dir: state.libDir || state.upDir || state.path, label: t('lib.all'), kind: 'all' };
  }
  if (state.shelf) {
    const shelf = (state.shelves || []).find((x) => x.uid === state.shelf);
    if (shelf) {
      return {
        dir: state.libDir || state.upDir || state.path,
        label: shelf.name,
        kind: 'shelf',
        shelfUid: shelf.uid,
      };
    }
  }
  return null;
}

/* The panel title names the destination, so the drop strip only needs its hint
   line — the file picker lives in the action cube. */
function updateBeacon() {
  const el = $('#sideDrop');
  if (!el) return;
  const target = beaconTarget();
  if (!target) { el.hidden = true; return; }
  el.hidden = false;
  el.dataset.kind = target.kind;
}

/* Item drags carry the source path; external file drags do not. */
function isItemDrag(dt) {
  if (!dt) return false;
  const types = Array.from(dt.types || []);
  return types.includes('application/x-boox-item');
}

/* A "+" marker on the chip under the pointer while ⌘/Ctrl is held, so the copy
   intent is visible before the drop rather than only after it. */
function setChipCopyBadge(chip, on) {
  let badge = chip.querySelector('.chip-copy-badge');
  if (!on) {
    if (badge) badge.remove();
    return;
  }
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'chip-copy-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = '+';
    chip.appendChild(badge);
  }
}

/* The chip the pointer is currently over, so a modifier press that happens
   mid-drag can repaint the right chip without waiting for the next dragover. */
let chipUnderPointer = null;

/* The card being dragged. The copy cue belongs on the item being copied, not
   only on the shelf it is heading for. */
let draggedCard = null;

/* WebKit reports modifier keys unreliably on 'drop' (often not at all), so the
   ⌘/Ctrl state is latched on every dragover and read back on drop. A release of
   the key mid-drag is honoured by the next dragover, which fires continuously. */
const dragModifier = { copy: false, keyHeld: false };

function captureDragModifier(e) {
  dragModifier.copy = !!(e.metaKey || e.ctrlKey);
  return dropIsCopy(e);
}

/* True when the in-flight drag should copy rather than move. A live modifier
   poll backs up the event flags because WebKit drops them during a drag. */
function dropIsCopy(e) {
  return !!(e && (e.metaKey || e.ctrlKey)) || dragModifier.copy || modifierKeyDown();
}

/* Track the real modifier state so a held ⌘ is seen even if no event carries it. */
function modifierKeyDown() {
  return !!(modifierKeyState.meta || modifierKeyState.ctrl);
}
const modifierKeyState = { meta: false, ctrl: false };

function syncModifierKey(e) {
  const before = dropIsCopy(null);
  modifierKeyState.meta = !!e.metaKey;
  modifierKeyState.ctrl = !!e.ctrlKey;
  dragModifier.copy = modifierKeyState.meta || modifierKeyState.ctrl;
  if (before !== dropIsCopy(null)) repaintCopyCue();
}

/* Pressing or releasing ⌘ mid-drag happens between dragovers (WebKit stops
   firing them while a modifier changes). Repaint the chip already under the
   pointer so the "+" and the highlight still track the key live. */
function repaintCopyCue() {
  if (!document.body.classList.contains('dragging-book')) return;
  const copying = dropIsCopy(null);
  if (draggedCard) {
    draggedCard.classList.toggle('copying', copying);
    setChipCopyBadge(draggedCard, copying);
  }
  if (chipUnderPointer) {
    chipUnderPointer.classList.toggle('chip-copy', copying);
    setChipCopyBadge(chipUnderPointer, copying);
  }
}

function activeDest() {
  if (state.view === 'library' && state.shelf === 'folder' && state.folderPath) {
    return state.folderPath;
  }
  if (state.view === 'library') return state.libDir || state.upDir || state.path;
  return state.upDir || state.path;
}

/* Reflect the resolved destination in both drop zones + the sidebar. */
function renderDest() {
  updateBeacon();
  const dest = activeDest();
  // #sideDest is owned by updateBeacon() (it shows a name, not a path).
  const el = $('#upDest');
  if (el && state.view === 'transfer') el.value = dest;
}

/* Refresh whatever list is focused so a new upload shows up immediately. */
function refreshFocused() {
  if (state.view === 'library') {
    if (state.shelf === 'folder' && state.folderPath) loadFolderBooks(state.folderPath);
    else loadShelf();
  } else if (state.view === 'files') {
    loadFiles();
  }
}

/* Shared handler for the sidebar and any other drop target. */
async function uploadToFocused(files) {
  const dest = activeDest();
  if (!files || !files.length) return;
  const target = beaconTarget();
  const shelfUid = target && target.kind === 'shelf' ? target.shelfUid : null;
  const n = await doUpload(files, { dest, shelfUid, upsEl: $('#ups'), onDone: refreshFocused });
  if (n) {
    const label = target ? target.label : dest;
    toast(t('side.addedTo', { n, dir: label }), 'ok');
  }
}


/* Upload a batch into an explicit destination folder.
   `ctx` lets the same code drive the Transfer view and the Library view:
     { dest, upsEl, onDone } */
async function doUpload(files, ctx = {}) {
  const dest = ctx.dest || state.upDir || state.path;
  const shelfUid = ctx.shelfUid || null;
  const upsEl = ctx.upsEl || $('#ups');
  const list = [...files];
  let ok = 0;
  for (const f of list) {
    const row = document.createElement('div');
    row.className = 'up';
    row.innerHTML = `<span class="n"></span><span class="p">0%</span><span></span>`;
    row.querySelector('.n').textContent = f.name;
    if (upsEl) upsEl.prepend(row);
    const pct = row.querySelector('.p');
    try {
      await uploadFile(f, dest, (p) => { pct.textContent = p + '%'; }, shelfUid);
      row.classList.add('done'); pct.textContent = t('tr.done');
      ok++;
      invalidateLibrary();
      toast(t('tr.sent', { name: f.name }), 'ok');
    } catch (e) {
      row.classList.add('err'); pct.textContent = t('tr.failed');
      toast(t('tr.sendFail', { name: f.name }), 'err');
    }
  }
  if (ctx.onDone) ctx.onDone(ok);
  else if (state.view === 'files') loadFiles();
  return ok;
}


/* ---------------- wire up ---------------- */
function boot() {
  $('#base').value = state.base.replace(/^https?:\/\//, '');
  $$('.nav button').forEach((b) => b.onclick = () => showView(b.dataset.view));
  $('#btnConnect').onclick = async () => {
    let v = $('#base').value.trim().replace(/^https?:\/\//, '');
    if (!/:\d+$/.test(v)) v += ':8085';
    state.base = 'http://' + v;
    localStorage.setItem('boox.base', state.base);
    toast(t('conn.connecting'), 'info');
    if (await ping()) { toast(t('conn.connected'), 'ok'); showView(state.view); }
    else toast(t('conn.noResponse'), 'err');
  };
  // language toggle
  const langBtn = $('#btnLang');
  if (langBtn) langBtn.onclick = () => {
    i18n.toggle();
    // re-render the active view so dynamically built strings refresh
    renderDest();
    renderCrumbs();
    showView(state.view);
  };
  window.addEventListener('langchange', () => {
    const lbl = $('#langLabel');
    if (lbl) lbl.textContent = t('lang.toggle');
    if (state.books.length) renderBooks();
    // Shelf chips carry translated labels for the pseudo shelves ("All books",
    // "No shelf", "Browse folder…"), so they need rebuilding on a language swap.
    if (state.view === 'library' && state.shelves && state.shelves.length) {
      renderShelves();
      renderCrumb();
    }
    // The sidebar panel holds translated labels and tooltips.
    renderSideShelf();
    renderLibraryTools();
    // setConn was called with a translated label, so re-run the health check to
    // repaint it in the new language instead of leaving the old text.
    ping().catch(() => setConn(false));
    applyAdvanced();
  });

  const sideUp = $('#sideUp');
  if (sideUp) sideUp.onclick = () => {
    const shelf = (state.shelves || []).find((s) => s.uid === state.shelf);
    if (shelf && shelf.parent) navigateToShelf(shelf.parent);
  };
  const navBack = $('#btnNavBack');
  if (navBack) navBack.onclick = () => navStep(-1);
  const navFwd = $('#btnNavFwd');
  if (navFwd) navFwd.onclick = () => navStep(1);

  // Alt+Left / Alt+Right walk the shelf history, the usual back/forward gesture.
  // Keep the ⌘/Ctrl latch current for the whole session, not only while a
  // dragover happens to carry the flag.
  ['keydown', 'keyup'].forEach((ev) => document.addEventListener(ev, syncModifierKey));
  window.addEventListener('blur', () => { modifierKeyState.meta = modifierKeyState.ctrl = false; });

  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.metaKey || e.ctrlKey) return;
    if (state.view !== 'library') return;
    const typing = /^(input|textarea|select)$/i.test(e.target?.tagName || '')
      || e.target?.isContentEditable;
    if (typing) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); navStep(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); navStep(1); }
  });

  // ---- library tools: search, favorites-only, view mode ----
  const searchEl = $('#libSearch');
  if (searchEl) {
    let debounce = 0;
    searchEl.oninput = () => {
      const clear = $('#libSearchClear');
      if (clear) clear.hidden = !searchEl.value;
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        state.search = searchEl.value;
        applyFilters();
      }, 120);
    };
    searchEl.onkeydown = (e) => {
      if (e.key === 'Escape') { searchEl.value = ''; state.search = ''; applyFilters(); searchEl.blur(); }
    };
  }
  const searchClear = $('#libSearchClear');
  if (searchClear) searchClear.onclick = () => {
    const el = $('#libSearch');
    const hadFav = state.favOnly;
    state.search = '';
    if (el) el.value = '';
    if (hadFav) {
      // An X on a filter that is partly favorites-only should clear that too,
      // otherwise the grid stays filtered with an empty search box.
      state.favOnly = false;
      const fav = $('#btnFavOnly');
      if (fav) { fav.classList.remove('on'); fav.setAttribute('aria-pressed', 'false'); }
    }
    searchClear.hidden = true;
    applyFilters();
  };
  const favBtn = $('#btnFavOnly');
  if (favBtn) favBtn.onclick = () => {
    state.favOnly = !state.favOnly;
    favBtn.classList.toggle('on', state.favOnly);
    favBtn.setAttribute('aria-pressed', state.favOnly ? 'true' : 'false');
    applyFilters();
  };
  const viewBtn = $('#btnViewMode');
  if (viewBtn) viewBtn.onclick = () => setViewMode(state.viewMode === 'list' ? 'gallery' : 'list');
  setViewMode(state.viewMode);

  const sideRoot = $('#btnSideNewRoot');
  if (sideRoot) sideRoot.onclick = () => openShelfDialog(null);
  const sideSub = $('#btnSideSubShelf');
  if (sideSub) sideSub.onclick = () => {
    const uid = state.shelf;
    if (uid && uid !== 'all' && uid !== 'noshelf' && uid !== 'folder') openShelfDialog(uid);
  };
  const sideRen = $('#btnSideRenameShelf');
  if (sideRen) sideRen.onclick = () => {
    const shelf = (state.shelves || []).find((s) => s.uid === state.shelf);
    if (shelf) openRenameDialog(shelf);
  };
  const renClose = $('#renDlgClose');
  if (renClose) renClose.onclick = closeRenameDialog;
  const renCancel = $('#renDlgCancel');
  if (renCancel) renCancel.onclick = closeRenameDialog;
  const renBox = $('#renDlg');
  if (renBox) renBox.onclick = (e) => { if (e.target === renBox) closeRenameDialog(); };
  const renGo = $('#renDlgGo');
  if (renGo) renGo.onclick = confirmRenameShelf;
  const renInput = $('#renName');
  if (renInput) renInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmRenameShelf(); } };
  const delConfirm = $('#delConfirm');
  if (delConfirm) {
    delConfirm.oninput = syncDelEnabled;
    delConfirm.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!$('#delDlgGo')?.disabled) confirmDeleteShelf();
    };
  }

  const sideDel = $('#btnSideDelShelf');
  if (sideDel) sideDel.onclick = () => {
    const shelf = (state.shelves || []).find((s) => s.uid === state.shelf);
    if (shelf) removeShelf(shelf);
  };

  const advBtn = $('#btnAdvanced');
  if (advBtn) advBtn.onclick = () => setAdvanced(!isAdvanced());
  applyAdvanced();

  $('#fileSearch').oninput = () => loadFiles();
  $('#btnNewFolder').onclick = async () => {
    const name = prompt(t('files.newFolderPrompt'));
    if (!name || !name.trim()) return;
    try {
      const r = await makeFolder(state.path, name.trim());
      if (r.successful === false) throw new Error(r.message || 'failed');
      invalidateLibrary();
      toast(t('toast.created', { name: name.trim() }), 'ok');
      loadFiles();
    } catch { toast(t('toast.createFail'), 'err'); }
  };
  $('#ovRefresh').onclick = () => loadOverview();
  $('#btnRefreshFiles').onclick = () => loadFiles();
  const cc = $('#btnClearCache');
  if (cc) cc.onclick = () => {
    const n = clearCache();
    aggCache = null;
    state.books = [];
    toast(t('toast.cacheCleared', { n }), 'ok');
    if (state.view === 'library') loadLibrary();
    else loadFiles();
  };  $('#btnBrowse').onclick = () => $('#upFilename').click();

  // destination: editable + picker
  const destInput = $('#upDest');
  if (destInput) {
    destInput.value = state.path;
    destInput.onchange = () => {
      const v = destInput.value.trim();
      state.upDir = v || state.path;
      renderDest();
    };
  }
  const pickBtn = $('#upDestPick');
  if (pickBtn) pickBtn.onclick = () => {
    openPicker(state.upDir || state.path, (dir) => {
      state.upDir = dir;
      if (destInput) destInput.value = dir;
      renderDest();
      toast(t('toast.uploadsTo', { dir }), 'info');
    });
  };
  const pc = $('#pickerClose');
  if (pc) pc.onclick = closePicker;
  const pu = $('#pickerUp');
  if (pu) pu.onclick = () => loadPickerDir(pickerParent(pickerDir));
  const puse = $('#pickerUse');
  if (puse) puse.onclick = () => {
    if (pickerOnPick) pickerOnPick(pickerDir);
    closePicker();
  };
  const pk = $('#picker');
  if (pk) pk.onclick = (e) => { if (e.target === pk) closePicker(); };
  document.addEventListener('keydown', (e) => {
    const el = $('#picker');
    if (el && !el.hidden && e.key === 'Escape') { e.stopPropagation(); closePicker(); }
    const sd = $('#shelfDlg');
    if (sd && !sd.hidden && e.key === 'Escape') { e.stopPropagation(); closeShelfDialog(); }
    if (branchPop && e.key === 'Escape') { e.stopPropagation(); closeBranchPop(); }
    const dd = $('#delDlg');
    if (dd && !dd.hidden && e.key === 'Escape') { e.stopPropagation(); closeDelDialog(); }
    const rd = $('#renDlg');
    if (rd && !rd.hidden && e.key === 'Escape') { e.stopPropagation(); closeRenameDialog(); }
  }, true);
  document.addEventListener('mousedown', (e) => {
    if (branchPop && !branchPop.contains(e.target) && !e.target.closest?.('.chip-plus')) {
      closeBranchPop();
    }
  });
  window.addEventListener('resize', closeBranchPop);
  // The strip scrolls horizontally; a popup anchored to a chip would drift.
  $('#shelves')?.addEventListener('scroll', closeBranchPop, { passive: true });

  // ---- new shelf ----
  const newShelfBtn = $('#btnNewShelf');
  if (newShelfBtn) newShelfBtn.onclick = () => openShelfDialog(null);
  const sdClose = $('#shelfDlgClose');
  if (sdClose) sdClose.onclick = closeShelfDialog;
  const sdCancel = $('#shelfDlgCancel');
  if (sdCancel) sdCancel.onclick = closeShelfDialog;
  const sdBox = $('#shelfDlg');
  if (sdBox) sdBox.onclick = (e) => { if (e.target === sdBox) closeShelfDialog(); };
  const delClose = $('#delDlgClose');
  if (delClose) delClose.onclick = closeDelDialog;
  const delCancel = $('#delDlgCancel');
  if (delCancel) delCancel.onclick = closeDelDialog;
  const delBox = $('#delDlg');
  if (delBox) delBox.onclick = (e) => { if (e.target === delBox) closeDelDialog(); };
  const delGo = $('#delDlgGo');
  if (delGo) delGo.onclick = confirmDeleteShelf;

  const sdCreate = $('#shelfDlgCreate');
  const submitShelf = async () => {
    const input = $('#shelfName');
    const name = (input.value || '').trim();
    if (!name) { input.focus(); return; }
    if (sdCreate) sdCreate.disabled = true;
    try {
      const uid = await createShelf(name, shelfParentUid);
      const parentUid = shelfParentUid;
      closeShelfDialog();
      toast(t('lib.created', { name }), 'ok');

      // Insert the shelf locally so it appears at once, then reconcile with the
      // device in the background — a full tree refresh takes ~2 s.
      const parentShelf = parentUid
        ? (state.shelves || []).find((x) => x.uid === parentUid)
        : null;
      state.shelves.push({
        name,
        bookCount: 0,
        uid,
        parent: parentUid || null,
        depth: parentShelf ? (parentShelf.depth ?? 0) + 1 : 0,
        hasKids: false,
        cover: '',
      });
      if (parentShelf) parentShelf.hasKids = true;
      renderShelves();
      // Focus only, then let the single refresh below paint the (empty) grid.
      focusShelf(uid, { keepScroll: true, load: false });
      loadLibrary(true).catch(() => {});
    } catch (e) {
      toast(t('lib.createFail', { err: (e && e.message) || '' }), 'err');
    } finally {
      if (sdCreate) sdCreate.disabled = false;
    }
  };
  if (sdCreate) sdCreate.onclick = submitShelf;
  const sdName = $('#shelfName');
  if (sdName) sdName.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitShelf(); }
  };

  $('#upFilename').onchange = (e) => { doUpload(e.target.files); e.target.value = ''; };

  // ---- sidebar drop target ----
  // The whole shelf panel accepts a drop; the cube is the primary affordance and
  // the hint strip underneath explains it.
  const sideDrop = $('#sideShelf');
  // Safety net: if a drag is cancelled (Escape, dropped outside), the card's own
  // dragend may not fire before the class would linger and leave the zone huge.
  document.addEventListener('dragend', () => {
    document.body.classList.remove('dragging-book');
    dragModifier.copy = false;
  });
  document.addEventListener('drop', () => {
    document.body.classList.remove('dragging-book');
    dragModifier.copy = false;
  });

  const sideInput = $('#sideFileInput');
  const sideZone = $('#sideDrop');
  if (sideZone) sideZone.onclick = () => sideInput && sideInput.click();
  if (sideInput) sideInput.onchange = async (e) => {
    await uploadToFocused(e.target.files);
    e.target.value = '';
  };
  if (sideDrop) {
    ['dragenter', 'dragover'].forEach((ev) => sideDrop.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation();
      const item = isItemDrag(e.dataTransfer);
      sideDrop.classList.add('hot');
      sideDrop.dataset.mode = item ? 'move' : 'add';
      const target = beaconTarget();
      const intoShelf = target && (target.kind === 'shelf' || target.kind === 'noshelf');
      $('#beaconHint').textContent = item
        ? t(intoShelf ? 'beacon.dropToShelf' : 'beacon.dropToMove', { n: window.__booxDragCount || '' })
        : t('beacon.dropNew');
    }));
    ['dragleave', 'dragend'].forEach((ev) => sideDrop.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation();
      // ignore leaves into child elements
      if (ev === 'dragleave' && sideDrop.contains(e.relatedTarget)) return;
      sideDrop.classList.remove('hot');
      sideDrop.dataset.mode = '';
      $('#beaconHint').textContent = t('beacon.dropNew');
    }));
    sideDrop.addEventListener('drop', async (e) => {
      e.preventDefault(); e.stopPropagation();
      sideDrop.classList.remove('hot');
      sideDrop.dataset.mode = '';
      $('#beaconHint').textContent = t('beacon.dropNew');

      const dest = activeDest();
      if (isItemDrag(e.dataTransfer)) {
        const raw = e.dataTransfer.getData('application/x-boox-item');
        let paths = [];
        try { paths = JSON.parse(raw) || []; } catch {}
        if (!paths.length) return;
        await doRelocate(paths, dest);
      } else {
        await uploadToFocused(e.dataTransfer.files);
      }
    });
  }

  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => {
    e.preventDefault(); dz.classList.add('hot');
  }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => {
    e.preventDefault(); dz.classList.remove('hot');
  }));
  dz.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) doUpload(e.dataTransfer.files); });

  initFonts();

  ping().then((up) => { if (up) showView('overview'); else showView('overview'); });
}

document.addEventListener('DOMContentLoaded', boot);
