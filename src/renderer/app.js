const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let state = null;
let data = null;
let lastNoteFromMain = '';

// ---------- Tabs ----------
$$('.tabs button').forEach((b) => b.addEventListener('click', () => {
  $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'stats') renderStats();
}));

// ---------- Timer view ----------
const ring = $('#ringProgress');

function renderState() {
  if (!state) return;
  document.body.dataset.phase = state.phase;
  $('#time').textContent = fmtTime(state.remainingMs);
  $('#phaseLabel').textContent = PHASE_LABEL[state.phase] + (state.status === 'paused' ? ' · paused' : '');
  setRing(ring, state.durationMs ? 1 - state.remainingMs / state.durationMs : 0);

  $('#startBtn').textContent = state.status === 'running' ? 'Pause' : state.status === 'paused' ? 'Resume' : 'Start';
  $$('#phases button').forEach((b) => {
    b.classList.toggle('active', b.dataset.phase === state.phase);
    b.disabled = state.status !== 'idle';
    b.title = state.status !== 'idle' ? 'Reset or finish the current phase to switch' : '';
  });

  const dots = $('#dots');
  if (dots.childElementCount !== state.longEvery) {
    dots.replaceChildren(...Array.from({ length: state.longEvery }, () => el('span')));
  }
  [...dots.children].forEach((d, i) => d.classList.toggle('on', i < state.cycle));

  const sel = $('#project');
  if (sel.value !== (state.projectId || '')) sel.value = state.projectId || '';

  const note = $('#note');
  if (state.note !== lastNoteFromMain) {
    lastNoteFromMain = state.note;
    if (document.activeElement !== note || state.note === '') note.value = state.note;
  }
}

$('#startBtn').addEventListener('click', () => api.timer('toggle'));
$('#resetBtn').addEventListener('click', () => api.timer('reset'));
$('#skipBtn').addEventListener('click', () => api.timer('skip'));
$$('#phases button').forEach((b) => b.addEventListener('click', () => api.timer('phase', b.dataset.phase)));
$('#miniBtn').addEventListener('click', () => api.mini('show'));
$('#distractBtn').addEventListener('click', () => api.openDistract());
$('#project').addEventListener('change', (e) => api.setSession({ projectId: e.target.value || null }));

let noteTimer;
$('#note').addEventListener('input', (e) => {
  clearTimeout(noteTimer);
  const v = e.target.value;
  noteTimer = setTimeout(() => { lastNoteFromMain = v; api.setSession({ note: v }); }, 250);
});
$('#note').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

// In-window shortcuts (when the global ones are unavailable) — Space toggles if not typing.
document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  if (e.code === 'Space' && !typing && $('#tab-timer').classList.contains('active')) {
    e.preventDefault(); api.timer('toggle');
  }
});

function renderProjectsSelect() {
  const sel = $('#project');
  const active = data.projects.filter((p) => !p.archived);
  const opts = active.map((p) => el('option', { value: p.id }, p.name));
  if (!active.length) opts.push(el('option', { value: '' }, 'No project'));
  sel.replaceChildren(...opts);
  sel.value = state?.projectId || '';
}

// ---------- Stats ----------
const DAY = 86400000;
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const startOfWeek = () => {
  const d = new Date(startOfDay());
  const offset = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - offset);
  return d.getTime();
};
const mins = (ms) => Math.round(ms / 60000);

function projectName(id) {
  const p = data.projects.find((x) => x.id === id);
  if (!p) return 'No project';
  return p.archived ? `${p.name} (deleted)` : p.name;
}

function renderStats() {
  if (!data) return;
  const sod = startOfDay();
  const today = data.sessions.filter((s) => s.end >= sod);
  $('#stSessions').textContent = today.filter((s) => s.completed).length;
  $('#stMinutes').textContent = mins(today.reduce((a, s) => a + s.focusMs, 0));
  const distractToday = data.distractions.filter((d) => d.at >= sod).length;
  $('#stDistract').textContent = distractToday;

  // Per project
  const byProj = new Map();
  for (const s of today) {
    const cur = byProj.get(s.projectId) || { ms: 0, n: 0 };
    cur.ms += s.focusMs; if (s.completed) cur.n += 1;
    byProj.set(s.projectId, cur);
  }
  const rows = [...byProj.entries()].sort((a, b) => b[1].ms - a[1].ms);
  const maxMs = Math.max(1, ...rows.map((r) => r[1].ms));
  $('#stProjects').replaceChildren(...(rows.length ? rows.map(([id, v]) => el('div', { class: 'hbar' },
    el('span', { class: 'name' }, projectName(id)),
    el('span', { class: 'val' }, `${mins(v.ms)} min · ${v.n} session${v.n === 1 ? '' : 's'}`),
    el('div', { class: 'bar' }, el('i', { style: `width:${(v.ms / maxMs) * 100}%` })),
  )) : [el('div', { class: 'empty' }, 'No focus time yet today.')]));

  // Week chart (Mon–Sun)
  const sow = startOfWeek();
  const days = Array.from({ length: 7 }, (_, i) => ({ start: sow + i * DAY, ms: 0 }));
  // DST-safe day boundaries
  days.forEach((d, i) => { const x = new Date(sow); x.setDate(x.getDate() + i); d.start = x.getTime(); });
  for (const s of data.sessions) {
    if (s.end < sow) continue;
    for (let i = 6; i >= 0; i--) if (s.end >= days[i].start) { days[i].ms += s.focusMs; break; }
  }
  const maxDay = Math.max(60, ...days.map((d) => mins(d.ms)));
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  $('#stWeek').replaceChildren(...days.map((d, i) => {
    const m = mins(d.ms);
    const isToday = d.start === sod;
    const future = d.start > sod;
    return el('div', { class: 'col' + (isToday ? ' today' : ''), title: `${names[i]}: ${m} focus minutes` },
      el('div', { class: 'v' }, future ? '' : String(m)),
      el('div', { class: 'b', style: `height:${(m / maxDay) * 100}%` }),
      el('div', { class: 'd' }, names[i]));
  }));
  const weekMin = days.reduce((a, d) => a + mins(d.ms), 0);
  const elapsedDays = days.filter((d) => d.start <= sod).length;
  $('#stWeekTotal').textContent = `${weekMin} min total (${(weekMin / 60).toFixed(1)} h)`;
  $('#stWeekAvg').textContent = `${Math.round(weekMin / elapsedDays)} min / day avg`;

  // Top 3 distractions this week
  const counts = new Map();
  for (const d of data.distractions) if (d.at >= sow) counts.set(d.reason, (counts.get(d.reason) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  $('#stReasons').replaceChildren(...(top.length ? top.map(([r, n], i) => el('li', {},
    el('span', {}, el('span', { class: 'rank' }, `${i + 1}.`), r),
    el('span', { class: 'subtle' }, `${n}×`))) : [el('li', { class: 'empty', style: 'justify-content:center' }, 'No distractions logged this week.')]));

  $('#distractCount').textContent = distractToday ? `${distractToday} today` : '';
}

// ---------- Settings ----------
function renderSettings() {
  const s = data.settings;
  $$('[data-setting]').forEach((inp) => {
    if (document.activeElement === inp) return;
    if (inp.type === 'checkbox') inp.checked = !!s[inp.dataset.setting];
    else inp.value = s[inp.dataset.setting];
  });
  $$('[data-shortcut]').forEach((inp) => {
    if (inp.dataset.recording) return;
    const key = inp.dataset.shortcut;
    inp.value = prettyAccel(s[key]);
    $('#warn-' + key).textContent = data.shortcutStatus[key]
      ? '' : ' — couldn’t register (another app is using it). Pick another.';
  });
  $('#toggleKbd').textContent = prettyAccel(s.shortcutToggle);
  $('#distractKbd').textContent = prettyAccel(s.shortcutDistract);
  $('#dataPath').textContent = data.dataPath;
  renderProjectList();
}

$$('[data-setting]').forEach((inp) => inp.addEventListener('change', () => {
  const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Number(inp.value) : inp.value;
  api.saveSettings({ [inp.dataset.setting]: v });
}));
$('#testSound').addEventListener('click', () => chime('focus-end'));
$('#openData').addEventListener('click', () => api.openDataFolder());

// Shortcut recorder
const KEYMAP = {
  ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Escape: 'Escape', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert',
};
$$('[data-shortcut]').forEach((inp) => {
  inp.addEventListener('focus', () => { inp.dataset.recording = '1'; inp.value = 'Press keys…'; });
  inp.addEventListener('blur', () => { delete inp.dataset.recording; renderSettings(); });
  inp.addEventListener('keydown', (e) => {
    e.preventDefault();
    if (e.key === 'Escape') { inp.blur(); return; }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    let key = KEYMAP[e.key] || (/^F\d{1,2}$/.test(e.key) ? e.key : null);
    if (!key && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
    if (!key && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
    if (!key) return;
    const mods = [];
    if (e.ctrlKey) mods.push('CommandOrControl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Super');
    if (!mods.length && !/^F\d/.test(key)) { inp.value = 'Add Ctrl / Alt / Shift'; return; }
    const acc = [...mods, key].join('+');
    const other = inp.dataset.shortcut === 'shortcutToggle' ? 'shortcutDistract' : 'shortcutToggle';
    if (acc === data.settings[other]) { inp.value = 'Already used above'; return; }
    delete inp.dataset.recording;
    api.saveSettings({ [inp.dataset.shortcut]: acc });
    inp.blur();
  });
});

// Projects management
function renderProjectList() {
  const list = $('#projList');
  if (list.contains(document.activeElement)) return; // don't clobber while editing
  const active = data.projects.filter((p) => !p.archived);
  list.replaceChildren(...active.map((p) => {
    const input = el('input', { type: 'text', value: p.name, maxlength: '40', 'aria-label': 'Project name' });
    const commit = () => {
      const name = input.value.trim();
      if (!name) { input.value = p.name; return; }
      if (name !== p.name) api.project('rename', { id: p.id, name });
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = p.name; input.blur(); } });
    const del = el('button', { class: 'small-btn danger', type: 'button' }, 'Delete');
    let armed;
    del.addEventListener('click', () => {
      if (!del.classList.contains('confirm')) {
        del.classList.add('confirm'); del.textContent = 'Confirm';
        armed = setTimeout(() => { del.classList.remove('confirm'); del.textContent = 'Delete'; }, 3000);
      } else { clearTimeout(armed); api.project('delete', { id: p.id }); }
    });
    return el('div', { class: 'proj-row' }, input, del);
  }));
  if (!active.length) list.append(el('div', { class: 'empty' }, 'No projects yet.'));
}
$('#projAdd').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#projNew').value.trim();
  if (!name) return;
  const res = await api.project('add', { name });
  $('#projNew').value = '';
  if (res?.id && state?.status === 'idle') api.setSession({ projectId: res.id });
});

// ---------- Sound: soft synthesized chime (no audio files) ----------
let audioCtx;
function chime(kind) {
  audioCtx = audioCtx || new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  // focus end: gentle descending; break end: gentle ascending
  const notes = kind === 'focus-end' ? [783.99, 659.25, 523.25] : [523.25, 659.25, 783.99];
  const t0 = audioCtx.currentTime + 0.05;
  notes.forEach((f, i) => {
    const t = t0 + i * 0.28;
    for (const [mult, vol] of [[1, 0.14], [2, 0.03]]) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = f * mult;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      o.connect(g).connect(audioCtx.destination);
      o.start(t); o.stop(t + 1.9);
    }
  });
}

// ---------- Wiring ----------
function applyData(d) {
  data = d;
  renderProjectsSelect();
  renderSettings();
  renderStats();
  renderState();
}

api.onState((s) => { state = s; renderState(); });
api.onData(applyData);
api.onSound(chime);
api.init().then(({ state: s, data: d }) => { state = s; lastNoteFromMain = s.note; applyData(d); });
setInterval(renderStats, 60000); // roll over at midnight
