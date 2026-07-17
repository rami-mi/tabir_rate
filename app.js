import { store, CATEGORIES, SCENES, totalScore } from './store.js';

/* ============================================================
   СЦЕНИ: перемикання екранів презентації
   ============================================================ */
const sceneEls = {};
SCENES.forEach((s) => { sceneEls[s.key] = document.getElementById(`scene-${s.key}`); });

function applyScene(sceneKey) {
  Object.entries(sceneEls).forEach(([key, el]) => {
    if (!el) return;
    el.classList.toggle('active', key === sceneKey);
  });
  // Деякі сцени потребують дії при показі
  if (sceneKey === 'wheel') ensureWheelBuilt();
  if (sceneKey === 'chance') ensureChanceWheelBuilt(store.getChance());
}

/* ============================================================
   РЕЙТИНГ (як і раніше)
   ============================================================ */
const podiumEl = document.getElementById('podium');
const listEl = document.getElementById('list');

function renderLegendColors() {
  document.querySelectorAll('.legend-item .legend-dot').forEach((dot) => {
    const key = dot.dataset.cat;
    const cat = CATEGORIES.find((c) => c.key === key);
    if (cat) { dot.style.background = cat.color; dot.style.color = cat.color; }
  });
}

function buildColumn(team, maxTotal, rankClass) {
  const wrap = document.createElement('div');
  wrap.className = `column-wrap ${rankClass}`;
  CATEGORIES.forEach((cat) => {
    const seg = document.createElement('div');
    seg.className = 'col-segment';
    seg.dataset.cat = cat.key;
    seg.style.background = cat.color;
    const val = team.scores[cat.key] || 0;
    seg.style.height = (val / maxTotal * 100) + '%';
    seg.textContent = val;
    wrap.prepend(seg);
  });
  return wrap;
}

function medalFor(rank) {
  const cls = rank === 1 ? 'gold' : rank === 2 ? 'silver' : 'bronze';
  return `<span class="medal ${cls}">${rank}</span>`;
}

function renderRating(teams, meta = {}) {
  if (!podiumEl || !listEl) return;
  const sorted = [...teams].sort((a, b) => totalScore(b) - totalScore(a));
  const top3 = sorted.slice(0, 3);
  const rest = sorted.slice(3);
  const maxTotal = Math.max(...sorted.map(totalScore), 1) * 1.05;

  podiumEl.innerHTML = '';
  top3.forEach((team, idx) => {
    const rank = idx + 1;
    const card = document.createElement('div');
    card.className = 'podium-card';
    card.dataset.rank = rank;

    const placeRow = document.createElement('div');
    placeRow.className = 'place-row';
    placeRow.innerHTML = `${medalFor(rank)} <span class="team-icon">${team.icon}</span> <span class="team-name">${team.name}</span>`;
    card.appendChild(placeRow);

    const col = buildColumn(team, maxTotal, rank === 1 ? 'rank-1' : '');
    card.appendChild(col);

    const base = document.createElement('div');
    base.className = 'podium-base';
    card.appendChild(base);

    const total = document.createElement('div');
    total.className = 'podium-total';
    total.textContent = totalScore(team);
    if (meta.teamId === team.id) total.classList.add('flash');
    card.appendChild(total);

    podiumEl.appendChild(card);
  });

  const firstRects = new Map();
  listEl.querySelectorAll('.list-row').forEach((row) => {
    firstRects.set(row.dataset.id, row.getBoundingClientRect());
  });

  listEl.innerHTML = '';
  rest.forEach((team, idx) => {
    const rank = idx + 4;
    const row = document.createElement('div');
    row.className = 'list-row';
    row.dataset.id = team.id;

    const total = totalScore(team);
    const barSegs = CATEGORIES.map((cat) => {
      const val = team.scores[cat.key] || 0;
      const w = (val / maxTotal * 100);
      const flash = meta.teamId === team.id ? 'flash' : '';
      return `<div class="bar-seg ${flash}" style="width:${w}%;background:${cat.color}" title="${cat.label}: ${val}"></div>`;
    }).join('');

    row.innerHTML = `
      <div class="list-rank">${rank}</div>
      <div class="list-icon">${team.icon}</div>
      <div class="list-name">${team.name}</div>
      <div class="bar-track">${barSegs}</div>
      <div class="list-total ${meta.teamId === team.id ? 'flash' : ''}">${total}</div>
    `;
    if (meta.teamId === team.id) row.classList.add('flash');
    listEl.appendChild(row);
  });

  listEl.querySelectorAll('.list-row').forEach((row) => {
    const first = firstRects.get(row.dataset.id);
    if (!first) return;
    const last = row.getBoundingClientRect();
    const dy = first.top - last.top;
    if (dy) {
      row.style.transition = 'none';
      row.style.transform = `translateY(${dy}px)`;
      requestAnimationFrame(() => {
        row.style.transition = 'transform .6s cubic-bezier(.2,.8,.2,1)';
        row.style.transform = '';
      });
    }
  });

  if (meta.teamId) {
    setTimeout(() => {
      document.querySelectorAll('.flash').forEach((el) => el.classList.remove('flash'));
    }, 900);
  }
}

/* ============================================================
   КОЛЕСО ФОРТУНИ
   ============================================================ */
const WHEEL_PALETTE = ['#3ecf6b', '#3b82f6', '#eab308', '#a855f7', '#f97316', '#ef4444', '#14b8a6', '#e879f9', '#84cc16', '#38bdf8'];
const wheelSvg = document.getElementById('wheel-svg');
const wheelWinnerEl = document.getElementById('wheel-winner');
const wheelSpinBtn = document.getElementById('wheel-spin-btn');
let wheelBuiltForIds = null;
let lastAppliedSpinTs = null;

function polar(cx, cy, r, angleDeg) {
  const a = (angleDeg - 90) * Math.PI / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function ensureWheelBuilt() {
  const teams = store.getTeams();
  const idsKey = teams.map((t) => t.id).join(',');
  if (!wheelSvg || wheelBuiltForIds === idsKey) return;
  wheelBuiltForIds = idsKey;

  const n = teams.length;
  wheelSvg.innerHTML = '';
  if (n === 0) return;
  const sliceAngle = 360 / n;
  const R = 100;

  teams.forEach((team, i) => {
    const startA = i * sliceAngle;
    const endA = startA + sliceAngle;
    const [x1, y1] = polar(0, 0, R, startA);
    const [x2, y2] = polar(0, 0, R, endA);
    const largeArc = sliceAngle > 180 ? 1 : 0;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M0,0 L${x1},${y1} A${R},${R} 0 ${largeArc} 1 ${x2},${y2} Z`);
    path.setAttribute('fill', WHEEL_PALETTE[i % WHEEL_PALETTE.length]);
    path.setAttribute('stroke', '#050a16');
    path.setAttribute('stroke-width', '1');
    wheelSvg.appendChild(path);

    const midA = startA + sliceAngle / 2;
    const [lx, ly] = polar(0, 0, R * 0.58, midA);
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', lx);
    label.setAttribute('y', ly);
    label.setAttribute('transform', `rotate(${midA}, ${lx}, ${ly})`);
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('font-size', n > 8 ? '9' : '11');
    label.setAttribute('font-weight', '800');
    label.setAttribute('fill', '#0c1120');
    label.textContent = `${team.icon} ${team.name}`;
    wheelSvg.appendChild(label);
  });
}

function applyWheelState(pres) {
  ensureWheelBuilt();
  const spin = pres.wheel && pres.wheel.spin;
  if (!wheelSvg) return;

  // Встановити поточне положення колеса (без анімації) при першому завантаженні
  if (lastAppliedSpinTs === null) {
    wheelSvg.style.transition = 'none';
    wheelSvg.style.transform = `rotate(${pres.wheel.currentRotation || 0}deg)`;
    // force reflow, then re-enable transition
    void wheelSvg.offsetWidth;
    wheelSvg.style.transition = '';
  }

  if (spin && spin.ts !== lastAppliedSpinTs) {
    lastAppliedSpinTs = spin.ts;
    if (wheelWinnerEl) wheelWinnerEl.classList.remove('show');
    wheelSvg.style.transform = `rotate(${spin.rotation}deg)`;
    if (wheelSpinBtn) wheelSpinBtn.disabled = true;
    clearTimeout(applyWheelState._t);
    applyWheelState._t = setTimeout(() => {
      const teams = store.getTeams();
      const winner = teams.find((t) => t.id === spin.winnerId);
      if (wheelWinnerEl && winner) {
        wheelWinnerEl.textContent = `🎉 ${winner.icon} ${winner.name}!`;
        wheelWinnerEl.classList.add('show');
      }
      if (wheelSpinBtn) wheelSpinBtn.disabled = false;
    }, 4600);
  }
}

if (wheelSpinBtn) {
  wheelSpinBtn.addEventListener('click', () => {
    wheelSpinBtn.disabled = true;
    store.spinWheel();
  });
}

/* ============================================================
   КОЛЕСО ШАНСІВ (зважена лотерея за балами учасників)
   ============================================================ */
const chanceWheelSvg = document.getElementById('chance-wheel-svg');
const chanceWinnerEl = document.getElementById('chance-winner');
const chanceSpinBtn = document.getElementById('chance-spin-btn');
let chanceBuiltForKey = null;
let lastAppliedChanceSpinTs = null;

function ensureChanceWheelBuilt(chance) {
  if (!chanceWheelSvg) return;
  const participants = chance.participants;
  const key = participants.map((p) => `${p.id}:${p.points}`).join(',');
  if (chanceBuiltForKey === key) return;
  chanceBuiltForKey = key;

  chanceWheelSvg.innerHTML = '';
  const n = participants.length;
  if (n === 0) return;
  const totalPoints = participants.reduce((s, p) => s + Math.max(0, p.points), 0) || 1;
  const R = 100;
  let angleAcc = 0;

  participants.forEach((p, i) => {
    const size = (Math.max(0, p.points) / totalPoints) * 360;
    const startA = angleAcc;
    const endA = angleAcc + size;
    angleAcc = endA;

    const [x1, y1] = polar(0, 0, R, startA);
    const [x2, y2] = polar(0, 0, R, endA);
    const largeArc = size > 180 ? 1 : 0;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M0,0 L${x1},${y1} A${R},${R} 0 ${largeArc} 1 ${x2},${y2} Z`);
    path.setAttribute('fill', WHEEL_PALETTE[i % WHEEL_PALETTE.length]);
    path.setAttribute('stroke', '#050a16');
    path.setAttribute('stroke-width', '1');
    chanceWheelSvg.appendChild(path);

    const midA = startA + size / 2;
    const [lx, ly] = polar(0, 0, R * 0.66, midA);
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    const arcLength = (Math.PI * (R * 0.66) * size) / 180;

    let fontSize = 11;

    if (arcLength < 70) fontSize = 10;
    if (arcLength < 55) fontSize = 9;
    if (arcLength < 45) fontSize = 8;
    if (arcLength < 35) fontSize = 7;
    if (arcLength < 25) fontSize = 6;

    label.setAttribute('font-size', fontSize);
    let text = `${p.name} (${p.points})`;

    const maxChars = Math.floor(arcLength / (fontSize * 0.55));

    if (text.length > maxChars) {
        text = text.substring(0, Math.max(2, maxChars - 1)) + '…';
    }

    label.textContent = text;
    label.setAttribute('x', lx);
    label.setAttribute('y', ly);
    let textRotation = midA + 90;

    // щоб текст зліва не був догори ногами
    if (textRotation > 180 && textRotation < 360) {
      textRotation += 180;
    }

    label.setAttribute(
      'transform',
      `rotate(${textRotation}, ${lx}, ${ly})`
    );
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('font-size', n > 8 ? '9' : '11');
    label.setAttribute('font-weight', '800');
    label.setAttribute('fill', '#0c1120');
    label.textContent = `${p.name} (${p.points})`;
    chanceWheelSvg.appendChild(label);
  });
}

function applyChanceState(chance) {
  if (!chanceWheelSvg) return;
  ensureChanceWheelBuilt(chance);

  if (lastAppliedChanceSpinTs === null) {
    chanceWheelSvg.style.transition = 'none';
    chanceWheelSvg.style.transform = `rotate(${chance.currentRotation || 0}deg)`;
    void chanceWheelSvg.offsetWidth;
    chanceWheelSvg.style.transition = '';
  }

  const spin = chance.spin;
  if (spin && spin.ts !== lastAppliedChanceSpinTs) {
    lastAppliedChanceSpinTs = spin.ts;
    if (chanceWinnerEl) chanceWinnerEl.classList.remove('show');
    chanceWheelSvg.style.transform = `rotate(${spin.rotation}deg)`;
    if (chanceSpinBtn) chanceSpinBtn.disabled = true;
    clearTimeout(applyChanceState._t);
    applyChanceState._t = setTimeout(() => {
      const winner = chance.participants.find((p) => p.id === spin.winnerId);
      if (chanceWinnerEl && winner) {
        chanceWinnerEl.textContent = `🎉 ${winner.name}!`;
        chanceWinnerEl.classList.add('show');
      }
      if (chanceSpinBtn) chanceSpinBtn.disabled = false;
    }, 4600);
  }
}

if (chanceSpinBtn) {
  chanceSpinBtn.addEventListener('click', () => {
    chanceSpinBtn.disabled = true;
    store.spinChanceWheel();
  });
}

/* ============================================================
   ТАЙМЕР
   ============================================================ */
const timerDisplay = document.getElementById('timer-display');
const timerRingFg = document.getElementById('timer-ring-fg');
const timerScene = document.getElementById('scene-timer');
const RING_CIRCUM = 2 * Math.PI * 100;
let timerInterval = null;
let currentTimerState = null;

function formatTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function tickTimer() {
  if (!currentTimerState || !timerDisplay) return;
  const { running, endTime, remainingSec, durationSec } = currentTimerState;
  const remaining = running ? Math.max(0, (endTime - Date.now()) / 1000) : remainingSec;
  timerDisplay.textContent = formatTime(remaining);
  const frac = durationSec > 0 ? remaining / durationSec : 0;
  if (timerRingFg) timerRingFg.style.strokeDashoffset = String(RING_CIRCUM * (1 - frac));
  if (timerScene) timerScene.classList.toggle('danger', remaining <= 10 && remaining > 0);
  if (running && remaining <= 0) {
    clearInterval(timerInterval);
  }
}

function applyTimerState(pres) {
  currentTimerState = pres.timer;
  if (timerRingFg && !timerRingFg.style.strokeDasharray) {
    timerRingFg.style.strokeDasharray = String(RING_CIRCUM);
  }
  clearInterval(timerInterval);
  tickTimer();
  if (pres.timer.running) {
    timerInterval = setInterval(tickTimer, 500);
  }
}

/* ============================================================
   НАГОРОДЖЕННЯ
   ============================================================ */
const awardIconEl = document.getElementById('award-icon');
const awardNameEl = document.getElementById('award-name');
const awardScoreEl = document.getElementById('award-score');
const confettiEl = document.getElementById('awards-confetti');
const CONFETTI_EMOJI = ['🎉', '⭐', '🎊', '🏅', '✨'];
let lastAwardsTs = null;

function spawnConfetti() {
  if (!confettiEl) return;
  confettiEl.innerHTML = '';
  for (let i = 0; i < 26; i++) {
    const span = document.createElement('span');
    span.textContent = CONFETTI_EMOJI[Math.floor(Math.random() * CONFETTI_EMOJI.length)];
    span.style.left = Math.random() * 100 + '%';
    span.style.animationDuration = (2.5 + Math.random() * 2.5) + 's';
    span.style.animationDelay = (Math.random() * 1.5) + 's';
    confettiEl.appendChild(span);
  }
}

function applyAwardsState(pres) {
  const { teamId, ts } = pres.awards || {};
  if (!teamId || !awardNameEl) return;
  const team = store.getTeams().find((t) => t.id === teamId);
  if (!team) return;
  awardIconEl.textContent = team.icon;
  awardNameEl.textContent = team.name;
  awardScoreEl.textContent = `${totalScore(team)} балів`;
  if (ts !== lastAwardsTs) {
    lastAwardsTs = ts;
    spawnConfetti();
  }
}

/* ============================================================
   ОГОЛОШЕННЯ
   ============================================================ */
const announceTextEl = document.getElementById('announce-text');
function applyAnnouncementState(pres) {
  if (!announceTextEl) return;
  announceTextEl.textContent = pres.announcement && pres.announcement.text ? pres.announcement.text : '—';
}

/* ============================================================
   ІНІЦІАЛІЗАЦІЯ
   ============================================================ */
renderLegendColors();
renderRating(store.getTeams());
store.subscribe((teams, meta) => {
  renderRating(teams, meta);
  applyAwardsState(store.getPresentation());
  applyAnnouncementState(store.getPresentation());
  wheelBuiltForIds = null; // склад команд міг змінитись — перебудувати колесо
});

const initialPres = store.getPresentation();
applyScene(initialPres.scene);
applyWheelState(initialPres);
applyTimerState(initialPres);
applyAwardsState(initialPres);
applyAnnouncementState(initialPres);
applyChanceState(store.getChance());

store.subscribePresentation((pres) => {
  applyScene(pres.scene);
  applyWheelState(pres);
  applyTimerState(pres);
  applyAwardsState(pres);
  applyAnnouncementState(pres);
});

store.subscribeChance((chance) => applyChanceState(chance));