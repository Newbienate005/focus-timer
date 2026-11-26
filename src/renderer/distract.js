const input = document.getElementById('reason');
let busy = false;
async function log(reason) {
  if (busy) return;
  busy = true;
  await api.logDistraction(reason);
  const msg = document.getElementById('msg');
  msg.textContent = 'Logged. Back to it.';
  msg.className = 'done';
  setTimeout(() => { api.closeDistract(); busy = false; }, 450);
}
api.onDistractOpen((p) => {
  busy = false;
  document.body.dataset.phase = p.phase;
  document.getElementById('msg').textContent = 'Timer keeps running.';
  document.getElementById('msg').className = '';
  document.getElementById('status').textContent =
    p.status === 'idle' ? 'Timer not running' : `${fmtTime(p.remainingMs)} left · ${PHASE_LABEL[p.phase]}`;
  document.getElementById('chips').replaceChildren(...p.recent.map((r) =>
    el('button', { class: 'chip', onclick: () => log(r) }, r)));
  input.value = '';
  setTimeout(() => input.focus(), 30);
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') log(input.value);
  if (e.key === 'Escape') api.closeDistract();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.closeDistract(); });
