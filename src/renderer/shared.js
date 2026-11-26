// Helpers shared by all windows.
const PHASE_LABEL = { focus: 'Focus', short: 'Short break', long: 'Long break' };

function fmtTime(ms) {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// Electron accelerator -> human label ("CommandOrControl+Shift+F" -> "Ctrl+Shift+F")
function prettyAccel(acc) {
  return (acc || '').replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl').replace(/Super|Meta/g, 'Win');
}

function setRing(circle, fraction) {
  const r = circle.r.baseVal.value;
  const c = 2 * Math.PI * r;
  circle.style.strokeDasharray = `${c}`;
  circle.style.strokeDashoffset = `${c * (1 - Math.min(1, Math.max(0, fraction)))}`;
}

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of children) n.append(c);
  return n;
}
