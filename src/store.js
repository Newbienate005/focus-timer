// Local JSON persistence with atomic writes.
const fs = require('fs');
const path = require('path');

const DEFAULT_PROJECTS = ['Content', 'Client work', 'Website', 'Admin'];

function defaults() {
  return {
    version: 1,
    settings: {
      focusMin: 25,
      shortMin: 5,
      longMin: 15,
      longEvery: 4,
      autoStartBreaks: true,
      autoStartFocus: false,
      sound: true,
      theme: 'system', // system | light | dark
      shortcutToggle: 'CommandOrControl+Shift+F',
      shortcutDistract: 'CommandOrControl+Shift+D',
      lastProjectId: 'p1',
      miniPos: null,
    },
    projects: DEFAULT_PROJECTS.map((name, i) => ({ id: 'p' + (i + 1), name, archived: false })),
    sessions: [], // { id, projectId, note, start, end, focusMs, completed }
    distractions: [], // { id, at, reason, projectId, phase }
  };
}

function load(file) {
  const d = defaults();
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT' && fs.existsSync(file)) {
      // Keep a copy of an unreadable file instead of silently overwriting it.
      try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`); } catch (_) {}
    }
    return d;
  }
  return {
    ...d,
    ...raw,
    settings: { ...d.settings, ...(raw.settings || {}) },
    projects: Array.isArray(raw.projects) ? raw.projects : d.projects,
    sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
    distractions: Array.isArray(raw.distractions) ? raw.distractions : [],
  };
}

let pending = null;
function save(file, data, immediate = false) {
  clearTimeout(pending);
  const write = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, file);
  };
  if (immediate) write();
  else pending = setTimeout(write, 250);
}

module.exports = { load, save, defaults };
