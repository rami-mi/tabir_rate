import { store, CATEGORIES, SCENES, totalScore } from './store.js';

const listEl = document.getElementById('admin-list');
const DELTAS = [1, 5, -1, -5];

function render(teams) {
  listEl.innerHTML = '';
  teams.forEach((team) => {
    const card = document.createElement('div');
    card.className = 'admin-card';

    const head = document.createElement('div');
    head.className = 'admin-card-head';
    head.innerHTML = `
      <div class="admin-team-name">${team.icon} ${team.name}</div>
      <div class="admin-total">${totalScore(team)}</div>
    `;
    card.appendChild(head);

    const catsWrap = document.createElement('div');
    catsWrap.className = 'admin-cats';

    CATEGORIES.forEach((cat) => {
      const catEl = document.createElement('div');
      catEl.className = 'admin-cat';
      catEl.innerHTML = `
        <div class="admin-cat-head">
          <div class="admin-cat-label"><span class="admin-cat-dot" style="background:${cat.color}"></span>${cat.label}</div>
          <div class="admin-cat-score">${team.scores[cat.key] || 0}</div>
        </div>
        <div class="admin-btn-row">
          ${DELTAS.map((d) => `<button class="admin-btn ${d > 0 ? 'plus' : 'minus'}" data-team="${team.id}" data-cat="${cat.key}" data-delta="${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}
        </div>
      `;
      catsWrap.appendChild(catEl);
    });

    card.appendChild(catsWrap);
    listEl.appendChild(card);
  });
}

listEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.admin-btn');
  if (!btn) return;
  const { team, cat, delta } = btn.dataset;
  store.updateScore(team, cat, Number(delta));
});

document.getElementById('reset-btn').addEventListener('click', () => {
  if (confirm('Скинути всі бали до нуля? Цю дію не можна скасувати.')) {
    store.resetAll();
  }
});
document.getElementById('demo-btn').addEventListener('click', () => {
  if (confirm('Відновити демонстраційні дані (як на макеті)?')) {
    store.restoreDemo();
  }
});

/* ============================================================
   ЕКСПОРТ / ІМПОРТ ДАНИХ
   ============================================================ */
document.getElementById('export-btn')?.addEventListener('click', () => {
  const data = store.exportAllData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const a = document.createElement('a');
  a.href = url;
  a.download = `camp-leaderboard-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

const importFileInput = document.getElementById('import-file-input');
document.getElementById('import-btn')?.addEventListener('click', () => importFileInput.click());
importFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (confirm('Імпортувати дані з файлу? Це замінить поточні бали, учасників і налаштування на цьому пристрої.')) {
      store.importAllData(data);
      alert('Дані успішно імпортовано.');
    }
  } catch (err) {
    alert('Не вдалося прочитати файл. Перевірте, що це правильний файл резервної копії (.json).');
  }
  importFileInput.value = '';
});

render(store.getTeams());
store.subscribe((teams) => {
  render(teams);
  populateAwardSelect(teams);
});

/* ============================================================
   КЕРУВАННЯ ПРЕЗЕНТАЦІЄЮ
   ============================================================ */
const presSceneBtnsEl = document.getElementById('pres-scene-btns');
const wheelSpinBtn = document.getElementById('pres-wheel-spin');
const wheelStatusEl = document.getElementById('pres-wheel-status');
const timerMinEl = document.getElementById('timer-min');
const timerSecEl = document.getElementById('timer-sec');
const timerStartBtn = document.getElementById('timer-start');
const timerPauseBtn = document.getElementById('timer-pause');
const timerResumeBtn = document.getElementById('timer-resume');
const timerResetBtn = document.getElementById('timer-reset');
const awardSelectEl = document.getElementById('award-team-select');
const awardShowBtn = document.getElementById('award-show-btn');
const announceInputEl = document.getElementById('announce-input');
const announceShowBtn = document.getElementById('announce-show-btn');

function renderSceneButtons(currentScene) {
  if (!presSceneBtnsEl) return;
  presSceneBtnsEl.innerHTML = SCENES.map((s) =>
    `<button class="pres-scene-btn ${s.key === currentScene ? 'current' : ''}" data-scene="${s.key}">Показати: ${s.label}</button>`
  ).join('');
}

const adminSceneBlocks = document.querySelectorAll('.pres-row[data-scene], .pres-panel[data-scene]');
function applyAdminSceneVisibility(sceneKey) {
  adminSceneBlocks.forEach((el) => {
    // На чорному екрані показуємо керування всіма режимами одразу (зручно готувати наперед на перерві)
    const show = sceneKey === 'black' || el.dataset.scene === sceneKey;
    el.classList.toggle('admin-scene-active', show);
  });
}

presSceneBtnsEl?.addEventListener('click', (e) => {
  const btn = e.target.closest('.pres-scene-btn');
  if (!btn) return;
  store.setScene(btn.dataset.scene);
});

wheelSpinBtn?.addEventListener('click', () => {
  const winner = store.spinWheel();
  if (winner && wheelStatusEl) {
    wheelStatusEl.textContent = `Крутимо... переможець: ${winner.icon} ${winner.name}`;
  }
});

function populateAwardSelect(teams) {
  if (!awardSelectEl) return;
  const prev = awardSelectEl.value;
  awardSelectEl.innerHTML = teams.map((t) => `<option value="${t.id}">${t.icon} ${t.name}</option>`).join('');
  if (prev && teams.some((t) => t.id === prev)) awardSelectEl.value = prev;
}

awardShowBtn?.addEventListener('click', () => {
  if (!awardSelectEl.value) return;
  store.setAward(awardSelectEl.value);
  store.setScene('awards');
});

announceShowBtn?.addEventListener('click', () => {
  const text = (announceInputEl.value || '').trim();
  if (!text) return;
  store.setAnnouncement(text);
  store.setScene('announcements');
});

function totalSecondsFromInputs() {
  const min = Math.max(0, Number(timerMinEl.value) || 0);
  const sec = Math.max(0, Number(timerSecEl.value) || 0);
  return min * 60 + sec;
}
timerStartBtn?.addEventListener('click', () => {
  store.startTimer(totalSecondsFromInputs());
  store.setScene('timer');
});
timerPauseBtn?.addEventListener('click', () => store.pauseTimer());
timerResumeBtn?.addEventListener('click', () => store.resumeTimer());
timerResetBtn?.addEventListener('click', () => store.resetTimer(totalSecondsFromInputs()));

populateAwardSelect(store.getTeams());
renderSceneButtons(store.getPresentation().scene);
applyAdminSceneVisibility(store.getPresentation().scene);
store.subscribePresentation((pres) => {
  renderSceneButtons(pres.scene);
  applyAdminSceneVisibility(pres.scene);
});

/* ============================================================
   КОЛЕСО ШАНСІВ
   ============================================================ */
const chanceNameInput = document.getElementById('chance-name-input');
const chancePointsInput = document.getElementById('chance-points-input');
const chanceAddBtn = document.getElementById('chance-add-btn');
const chanceListEl = document.getElementById('chance-list');
const chanceSpinBtnAdmin = document.getElementById('chance-spin-btn-admin');
const chanceResetBtn = document.getElementById('chance-reset-btn');
const chanceClearHistoryBtn = document.getElementById('chance-clear-history-btn');
const chanceExcludeToggle = document.getElementById('chance-exclude-toggle');
const chanceStatusEl = document.getElementById('chance-status');
const chanceHistoryListEl = document.getElementById('chance-history-list');
const CHANCE_DELTAS = [1, 5, 10, -1, -5, -10];

function renderChance(chance) {
  if (!chanceListEl) return;

  if (chance.participants.length === 0) {
    chanceListEl.innerHTML = '<div class="chance-empty">Список порожній — додайте першого учасника вище.</div>';
  } else {
    chanceListEl.innerHTML = chance.participants.map((p) => `
      <div class="chance-row">
        <div class="chance-row-name">${p.name}</div>
        <div class="chance-row-points">${p.points} б.</div>
        <div class="chance-row-btns">
          ${CHANCE_DELTAS.map((d) => `<button class="${d > 0 ? 'plus' : 'minus'}" data-id="${p.id}" data-delta="${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}
        </div>
        <button class="chance-row-del" data-del="${p.id}">🗑 Видалити</button>
      </div>
    `).join('');
  }

  if (chanceExcludeToggle) chanceExcludeToggle.checked = !!chance.excludeLastWinner;

  if (chanceHistoryListEl) {
    chanceHistoryListEl.innerHTML = chance.history.length
      ? chance.history.map((h) => `<li>${h.name}</li>`).join('')
      : '<li style="color:var(--muted); list-style:none; margin-left:-20px;">Ще немає переможців</li>';
  }
}

chanceAddBtn?.addEventListener('click', () => {
  const name = chanceNameInput.value;
  const points = chancePointsInput.value;
  if (!name.trim()) return;
  store.addChanceParticipant(name, points);
  chanceNameInput.value = '';
  chancePointsInput.value = '10';
  chanceNameInput.focus();
});
chanceNameInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') chanceAddBtn.click(); });

chanceListEl?.addEventListener('click', (e) => {
  const delBtn = e.target.closest('[data-del]');
  if (delBtn) { store.removeChanceParticipant(delBtn.dataset.del); return; }
  const btn = e.target.closest('button[data-id]');
  if (btn) { store.adjustChancePoints(btn.dataset.id, Number(btn.dataset.delta)); }
});

chanceSpinBtnAdmin?.addEventListener('click', () => {
  const winner = store.spinChanceWheel();
  if (chanceStatusEl) {
    chanceStatusEl.textContent = winner ? `Крутимо... переможець: ${winner.name}` : 'Додайте учасників із балами > 0, щоб крутити колесо.';
  }
});
chanceResetBtn?.addEventListener('click', () => {
  if (confirm('Прибрати всіх учасників колеса шансів? Цю дію не можна скасувати.')) {
    store.resetChanceList();
  }
});
chanceClearHistoryBtn?.addEventListener('click', () => {
  if (confirm('Очистити історію переможців?')) {
    store.clearChanceHistory();
  }
});
chanceExcludeToggle?.addEventListener('change', () => {
  store.setChanceExcludeToggle(chanceExcludeToggle.checked);
});

renderChance(store.getChance());
store.subscribeChance((chance) => renderChance(chance));