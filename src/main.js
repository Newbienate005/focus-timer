const {
  app, BrowserWindow, ipcMain, globalShortcut, Notification, nativeTheme, screen, Menu, shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');

const APP_ID = 'com.focustimer.app';
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());
}

const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const PRELOAD = path.join(__dirname, 'preload.js');
const page = (f) => path.join(__dirname, 'renderer', f);
const dataFile = () => path.join(app.getPath('userData'), 'focus-data.json');

// Dev/testing only: FOCUS_TIMER_DEV_SECONDS=1 makes every "minute" one second.
const UNIT = process.env.FOCUS_TIMER_DEV_SECONDS ? 1000 : 60000;
const MINI_SIZE = 156;
const PHASE_KEY = { focus: 'focusMin', short: 'shortMin', long: 'longMin' };
const PHASE_LABEL = { focus: 'Focus', short: 'Short break', long: 'Long break' };

let data;
let mainWin = null;
let miniWin = null;
let distractWin = null;
let distractReady = null;
let ticker = null;
let lastSec = null;
const shortcutStatus = { shortcutToggle: true, shortcutDistract: true };
const liveNotifications = new Set();

// ---------- Timer engine (lives in main so it keeps running regardless of windows) ----------
const T = {
  phase: 'focus', status: 'idle', durationMs: 0, remainingMs: 0, endAt: 0,
  cycle: 0, projectId: null, note: '', startedAt: null,
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const phaseMs = (p) => data.settings[PHASE_KEY[p]] * UNIT;
const remaining = () => (T.status === 'running' ? Math.max(0, T.endAt - Date.now()) : T.remainingMs);
const fmt = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const persist = (now = false) => store.save(dataFile(), data, now);

function setPhase(p) {
  stopTicker();
  T.phase = p;
  T.status = 'idle';
  T.durationMs = phaseMs(p);
  T.remainingMs = T.durationMs;
  T.endAt = 0;
  T.startedAt = null;
}

function snapshot() {
  return {
    phase: T.phase, status: T.status, durationMs: T.durationMs, remainingMs: remaining(),
    cycle: T.cycle, longEvery: data.settings.longEvery, projectId: T.projectId, note: T.note,
  };
}

function broadcast(force = false) {
  const s = snapshot();
  const sec = Math.ceil(s.remainingMs / 1000);
  if (!force && sec === lastSec) return;
  lastSec = sec;
  for (const w of [mainWin, miniWin]) {
    if (w && !w.isDestroyed()) w.webContents.send('state', s);
  }
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.setTitle(T.status === 'idle' ? 'Focus Timer' : `${fmt(s.remainingMs)} · ${PHASE_LABEL[T.phase]}`);
  }
}

function startTicker() {
  stopTicker();
  ticker = setInterval(() => {
    if (remaining() <= 0) complete();
    else broadcast();
  }, 200);
}
function stopTicker() { if (ticker) clearInterval(ticker); ticker = null; }

function start() {
  if (T.status === 'running') return;
  if (T.phase === 'focus' && !T.startedAt) T.startedAt = Date.now();
  T.endAt = Date.now() + T.remainingMs;
  T.status = 'running';
  startTicker();
  broadcast(true);
}
function pause() {
  if (T.status !== 'running') return;
  T.remainingMs = remaining();
  T.status = 'paused';
  stopTicker();
  broadcast(true);
}
function toggle() { (T.status === 'running' ? pause : start)(); }
function reset() { setPhase(T.phase); broadcast(true); }

// Partial focus time (>= 1 min) is kept when you skip or quit, but doesn't count as a completed session.
function recordFocus(completed) {
  const elapsed = T.durationMs - remaining();
  if (!completed && elapsed < UNIT) return;
  data.sessions.push({
    id: uid(),
    projectId: T.projectId,
    note: (T.note || '').trim(),
    start: T.startedAt || Date.now() - elapsed,
    end: Date.now(),
    focusMs: completed ? T.durationMs : elapsed,
    completed,
  });
  persist();
}

function complete() {
  const s = data.settings;
  if (T.phase === 'focus') {
    recordFocus(true);
    T.cycle += 1;
    T.note = '';
    const isLong = T.cycle >= s.longEvery;
    notify('Focus session complete', isLong
      ? `Nice work — that's ${s.longEvery} in a row. Take a ${s.longMin}-minute break.`
      : `Take a ${s.shortMin}-minute break.`);
    sound('focus-end');
    setPhase(isLong ? 'long' : 'short');
    if (s.autoStartBreaks) start();
  } else {
    if (T.phase === 'long') T.cycle = 0;
    notify('Break over', 'Ready for the next focus session?');
    sound('break-end');
    setPhase('focus');
    if (s.autoStartFocus) start();
  }
  broadcast(true);
  sendData();
}

function skip() {
  if (T.phase === 'focus') {
    recordFocus(false);
    T.note = '';
    setPhase('short');
  } else {
    if (T.phase === 'long') T.cycle = 0;
    setPhase('focus');
  }
  broadcast(true);
  sendData();
}

function selectPhase(p) {
  if (!PHASE_KEY[p] || T.status !== 'idle') return;
  setPhase(p);
  broadcast(true);
}

// ---------- Alerts ----------
function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON, silent: true });
  liveNotifications.add(n);
  n.on('click', () => { showMain(); liveNotifications.delete(n); });
  n.on('close', () => liveNotifications.delete(n));
  n.show();
}
function sound(kind) {
  if (data.settings.sound && mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('sound', kind);
}

// ---------- Shortcuts ----------
function registerShortcuts() {
  globalShortcut.unregisterAll();
  const map = { shortcutToggle: toggle, shortcutDistract: openDistract };
  for (const [key, fn] of Object.entries(map)) {
    const acc = data.settings[key];
    let ok = false;
    try { ok = !!acc && globalShortcut.register(acc, fn); } catch (_) { ok = false; }
    shortcutStatus[key] = ok;
  }
}

// ---------- Windows ----------
const bg = () => (nativeTheme.shouldUseDarkColors ? '#121417' : '#f5f5f2');
const webPrefs = { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true };

function createMain() {
  mainWin = new BrowserWindow({
    width: 440, height: 720, minWidth: 380, minHeight: 620,
    show: false, icon: ICON, title: 'Focus Timer', backgroundColor: bg(), autoHideMenuBar: true,
    webPreferences: { ...webPrefs, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  mainWin.removeMenu();
  mainWin.on('page-title-updated', (e) => e.preventDefault());
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.on('closed', () => { mainWin = null; app.quit(); });
  mainWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWin.loadFile(page('index.html'));
}

function showMain() {
  if (!mainWin) return;
  if (miniWin && !miniWin.isDestroyed() && miniWin.isVisible()) miniWin.hide();
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

function defaultMiniPos() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - MINI_SIZE - 16, y: wa.y + wa.height - MINI_SIZE - 16 };
}
function validMiniPos(p) {
  if (!p) return false;
  return screen.getAllDisplays().some(({ workArea: w }) =>
    p.x >= w.x - 8 && p.y >= w.y - 8 && p.x + MINI_SIZE <= w.x + w.width + 8 && p.y + MINI_SIZE <= w.y + w.height + 8);
}

function createMini() {
  const pos = validMiniPos(data.settings.miniPos) ? data.settings.miniPos : defaultMiniPos();
  miniWin = new BrowserWindow({
    ...pos, width: MINI_SIZE, height: MINI_SIZE,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false,
    icon: ICON, title: 'Focus Timer (mini)', webPreferences: webPrefs,
  });
  miniWin.setAlwaysOnTop(true, 'floating');
  miniWin.on('closed', () => { miniWin = null; });
  miniWin.loadFile(page('mini.html'));
  return new Promise((res) => miniWin.webContents.once('did-finish-load', res));
}

async function showMini() {
  if (!miniWin) await createMini();
  miniWin.show();
  if (mainWin) mainWin.hide();
  broadcast(true);
}

function snapMini() {
  if (!miniWin) return;
  const b = miniWin.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const M = 12;
  const SNAP = 56;
  let x = Math.min(Math.max(b.x, wa.x), wa.x + wa.width - MINI_SIZE);
  let y = Math.min(Math.max(b.y, wa.y), wa.y + wa.height - MINI_SIZE);
  if (x - wa.x < SNAP) x = wa.x + M;
  else if (wa.x + wa.width - (x + MINI_SIZE) < SNAP) x = wa.x + wa.width - MINI_SIZE - M;
  if (y - wa.y < SNAP) y = wa.y + M;
  else if (wa.y + wa.height - (y + MINI_SIZE) < SNAP) y = wa.y + wa.height - MINI_SIZE - M;
  miniWin.setBounds({ x, y, width: MINI_SIZE, height: MINI_SIZE });
  data.settings.miniPos = { x, y };
  persist();
}

function recentReasons() {
  const seen = [];
  for (let i = data.distractions.length - 1; i >= 0 && seen.length < 6; i--) {
    const r = data.distractions[i].reason;
    if (r && r !== 'unlabelled' && !seen.includes(r)) seen.push(r);
  }
  for (const r of ['phone', 'message', 'idea', 'email']) if (seen.length < 6 && !seen.includes(r)) seen.push(r);
  return seen;
}

async function openDistract() {
  if (!distractWin) {
    distractWin = new BrowserWindow({
      width: 400, height: 192, frame: false, resizable: false, maximizable: false, minimizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false, backgroundColor: bg(),
      icon: ICON, title: 'Got distracted', webPreferences: webPrefs,
    });
    distractWin.setAlwaysOnTop(true, 'screen-saver');
    distractWin.on('blur', () => distractWin && distractWin.hide());
    distractWin.on('closed', () => { distractWin = null; distractReady = null; });
    distractReady = new Promise((res) => distractWin.webContents.once('did-finish-load', res));
    distractWin.loadFile(page('distract.html'));
  }
  await distractReady;
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [w, h] = distractWin.getSize();
  distractWin.setPosition(Math.round(wa.x + (wa.width - w) / 2), Math.round(wa.y + wa.height * 0.28));
  distractWin.webContents.send('distract-open', {
    recent: recentReasons(), phase: T.phase, status: T.status, remainingMs: remaining(),
  });
  distractWin.show();
  distractWin.focus();
}

// ---------- Data / IPC ----------
function publicData() {
  return { ...data, shortcutStatus, dataPath: dataFile() };
}
function sendData() {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('data', publicData());
}
function activeProjects() { return data.projects.filter((p) => !p.archived); }

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

function applySettings(patch) {
  const s = data.settings;
  const prev = { ...s };
  if ('focusMin' in patch) s.focusMin = clampInt(patch.focusMin, 1, 180, s.focusMin);
  if ('shortMin' in patch) s.shortMin = clampInt(patch.shortMin, 1, 60, s.shortMin);
  if ('longMin' in patch) s.longMin = clampInt(patch.longMin, 1, 90, s.longMin);
  if ('longEvery' in patch) s.longEvery = clampInt(patch.longEvery, 2, 12, s.longEvery);
  for (const k of ['autoStartBreaks', 'autoStartFocus', 'sound']) if (k in patch) s[k] = !!patch[k];
  if ('theme' in patch && ['system', 'light', 'dark'].includes(patch.theme)) s.theme = patch.theme;
  for (const k of ['shortcutToggle', 'shortcutDistract']) {
    if (k in patch && typeof patch[k] === 'string') s[k] = patch[k].slice(0, 60);
  }

  nativeTheme.themeSource = s.theme;
  if (s.shortcutToggle !== prev.shortcutToggle || s.shortcutDistract !== prev.shortcutDistract) registerShortcuts();
  if (T.status === 'idle' && s[PHASE_KEY[T.phase]] !== prev[PHASE_KEY[T.phase]]) setPhase(T.phase);
  if (T.cycle > s.longEvery) T.cycle = s.longEvery;
  persist();
  broadcast(true);
  sendData();
  return { settings: s, shortcutStatus };
}

function projectOp(op, arg = {}) {
  const name = typeof arg.name === 'string' ? arg.name.trim().slice(0, 40) : '';
  if (op === 'add') {
    if (!name) return { error: 'Name required' };
    const p = { id: 'p' + uid(), name, archived: false };
    data.projects.push(p);
    persist(); sendData();
    return { id: p.id };
  }
  const p = data.projects.find((x) => x.id === arg.id);
  if (!p) return { error: 'Not found' };
  if (op === 'rename') {
    if (!name) return { error: 'Name required' };
    p.name = name;
  } else if (op === 'delete') {
    // Soft delete: history keeps pointing at it so old stats still show the name.
    p.archived = true;
    if (T.projectId === p.id) {
      T.projectId = activeProjects()[0]?.id || null;
      data.settings.lastProjectId = T.projectId;
      broadcast(true);
    }
  }
  persist(); sendData();
  return { ok: true };
}

function setupIpc() {
  ipcMain.handle('init', () => ({ state: snapshot(), data: publicData() }));
  ipcMain.on('timer', (_e, action, arg) => {
    ({ start, pause, toggle, reset, skip }[action] || (() => {}))();
    if (action === 'phase') selectPhase(arg);
  });
  ipcMain.on('session', (_e, patch = {}) => {
    if ('projectId' in patch) {
      const ok = patch.projectId === null || activeProjects().some((p) => p.id === patch.projectId);
      if (ok) { T.projectId = patch.projectId; data.settings.lastProjectId = T.projectId; persist(); }
    }
    if ('note' in patch) T.note = String(patch.note || '').slice(0, 140);
    broadcast(true);
  });
  ipcMain.handle('settings', (_e, patch) => applySettings(patch || {}));
  ipcMain.handle('project', (_e, op, arg) => projectOp(op, arg));
  ipcMain.handle('distraction', (_e, reason) => {
    const r = String(reason || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30) || 'unlabelled';
    data.distractions.push({ id: uid(), at: Date.now(), reason: r, projectId: T.projectId, phase: T.phase });
    persist(); sendData();
    return { ok: true };
  });
  ipcMain.on('open-distract', () => openDistract());
  ipcMain.on('close-distract', () => distractWin && distractWin.hide());
  ipcMain.on('mini', (_e, action) => {
    if (action === 'show') showMini();
    else if (action === 'expand') showMain();
  });
  ipcMain.handle('mini-pos', () => (miniWin ? miniWin.getPosition() : [0, 0]));
  ipcMain.on('mini-move', (_e, x, y) => {
    if (miniWin) miniWin.setBounds({ x: Math.round(x), y: Math.round(y), width: MINI_SIZE, height: MINI_SIZE });
  });
  ipcMain.on('mini-drop', () => snapMini());
  ipcMain.on('mini-menu', () => {
    if (!miniWin) return;
    Menu.buildFromTemplate([
      { label: T.status === 'running' ? 'Pause' : 'Start', click: toggle },
      { label: 'Skip', click: skip },
      { label: 'Got distracted…', click: openDistract },
      { type: 'separator' },
      { label: 'Expand', click: showMain },
      { label: 'Quit Focus Timer', click: () => app.quit() },
    ]).popup({ window: miniWin });
  });
  ipcMain.on('open-data-folder', () => shell.showItemInFolder(dataFile()));
}

// Windows only shows toast notifications for apps that have a Start Menu shortcut carrying their
// AppUserModelID. The installer creates one; the portable/zip builds create it themselves on first run.
function ensureStartMenuShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Focus Timer.lnk');
  const target = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  try {
    if (fs.existsSync(lnk)) {
      const cur = shell.readShortcutLink(lnk);
      if (cur.appUserModelId === APP_ID && fs.existsSync(cur.target)) return;
    }
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'replace' : 'create', {
      target, appUserModelId: APP_ID, description: 'Focus Timer', icon: target, iconIndex: 0,
    });
  } catch (_) { /* notifications may be silent, but the app still works */ }
}

// ---------- Lifecycle ----------
app.whenReady().then(() => {
  data = store.load(dataFile());
  nativeTheme.themeSource = data.settings.theme;
  const active = activeProjects();
  T.projectId = active.some((p) => p.id === data.settings.lastProjectId)
    ? data.settings.lastProjectId : (active[0]?.id || null);
  setPhase('focus');
  setupIpc();
  registerShortcuts();
  ensureStartMenuShortcut();
  createMain();
});

app.on('before-quit', () => {
  if (!data) return;
  if (T.phase === 'focus' && T.status !== 'idle') recordFocus(false);
  persist(true);
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
