const ring = document.getElementById('ring');
const mini = document.getElementById('mini');

function render(s) {
  document.body.dataset.phase = s.phase;
  document.body.classList.toggle('paused', s.status !== 'running');
  document.getElementById('t').textContent = fmtTime(s.remainingMs);
  const label = s.phase === 'focus' ? 'Focus' : 'Break';
  document.getElementById('p').textContent = s.status === 'paused' ? 'Paused' : s.status === 'idle' ? 'Ready' : label;
  setRing(ring, s.durationMs ? 1 - s.remainingMs / s.durationMs : 0);
}
api.onState(render);
api.init().then(({ state }) => render(state));

// Manual drag so a plain click can still mean "expand".
let drag = null;
mini.addEventListener('pointerdown', async (e) => {
  if (e.button !== 0) return;
  mini.setPointerCapture(e.pointerId);
  const start = { sx: e.screenX, sy: e.screenY, moved: false, win: null };
  drag = start;
  const [x, y] = await api.miniPos();
  start.win = { x, y };
});
mini.addEventListener('pointermove', (e) => {
  if (!drag || !drag.win) return;
  const dx = e.screenX - drag.sx;
  const dy = e.screenY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  api.miniMove(drag.win.x + dx, drag.win.y + dy);
});
mini.addEventListener('pointerup', () => {
  if (!drag) return;
  const wasDrag = drag.moved;
  drag = null;
  if (wasDrag) api.miniDrop();
  else api.mini('expand');
});
mini.addEventListener('contextmenu', (e) => { e.preventDefault(); api.miniMenu(); });
