/**
 * store.js — синхронізація даних рейтингу команд.
 *
 * РЕЖИМ ЗА ЗАМОВЧУВАННЯМ (готовий до роботи одразу, без налаштувань):
 *   localStorage + BroadcastChannel. Дані оновлюються в реальному часі
 *   між усіма вкладками/вікнами ОДНОГО браузера на одному пристрої.
 *   Це ідеально для тестування та для випадку "ноутбук адміністратора
 *   керує тим самим браузером, що показує проектор" (друге вікно).
 *
 * ДЛЯ РЕАЛЬНОГО ЗАХОДУ (адмінка на телефоні, табло на проекторі —
 * РІЗНІ пристрої): підключіть Firebase Firestore, розкоментувавши
 * блок FIREBASE нижче і вставивши свій firebaseConfig.
 * Інтерфейс store.getTeams / store.subscribe / store.updateScore
 * лишається той самий — решту коду міняти не потрібно.
 */

const STORAGE_KEY = 'camp_leaderboard_teams_v1';
const CHANNEL_NAME = 'camp_leaderboard_sync_v1';

export const CATEGORIES = [
  { key: 'discipline', label: 'Табірна гра', color: '#3ecf6b' },
  { key: 'activity',   label: 'Вірш', color: '#3b82f6' },
  { key: 'bible',      label: 'Участь лідерів',   color: '#eab308' },
  { key: 'teamwork',   label: 'Пунктуальність', color: '#a855f7' },
];

const DEFAULT_TEAMS = [
  { id: 'eagles',   name: '1',     icon: '🦅', scores: { discipline: 24, activity: 25, bible: 23, teamwork: 24 } },
  { id: 'lions',    name: '2',     icon: '🦁', scores: { discipline: 23, activity: 24, bible: 22, teamwork: 22 } },
  { id: 'wolves',   name: '3',    icon: '🐺', scores: { discipline: 23, activity: 24, bible: 20, teamwork: 21 } },
  { id: 'foxes',    name: '4',   icon: '🦊', scores: { discipline: 21, activity: 21, bible: 21, teamwork: 21 } },
  { id: 'bears',    name: '5',  icon: '🐻', scores: { discipline: 20, activity: 21, bible: 20, teamwork: 21 } },
  { id: 'falcons',  name: '6',   icon: '🦅', scores: { discipline: 19, activity: 20, bible: 20, teamwork: 20 } },
  { id: 'dolphins', name: '7', icon: '🐬', scores: { discipline: 18, activity: 19, bible: 19, teamwork: 19 } },
  { id: 'owls',     name: '8',     icon: '🦉', scores: { discipline: 17, activity: 18, bible: 18, teamwork: 19 } },
];

function loadTeams() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore, fall through to defaults */ }
  saveTeamsRaw(DEFAULT_TEAMS);
  return DEFAULT_TEAMS;
}

function saveTeamsRaw(teams) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(teams));
}

const channel = ('BroadcastChannel' in window) ? new BroadcastChannel(CHANNEL_NAME) : null;
const listeners = new Set();

function notifyLocal(teams, meta) {
  listeners.forEach((cb) => cb(teams, meta));
}

// Реагуємо на зміни з інших вкладок
if (channel) {
  channel.onmessage = (ev) => {
    if (ev.data && ev.data.type === 'update') {
      notifyLocal(ev.data.teams, ev.data.meta || {});
    }
  };
}
// Фолбек: старий механізм storage-подій (працює навіть без BroadcastChannel)
window.addEventListener('storage', (ev) => {
  if (ev.key === STORAGE_KEY && ev.newValue) {
    try {
      const teams = JSON.parse(ev.newValue);
      notifyLocal(teams, {});
    } catch (e) { /* ignore */ }
  }
});

export const store = {
  /** Отримати поточний список команд (масив) */
  getTeams() {
    return loadTeams();
  },

  /** Підписатися на оновлення. Повертає функцію відписки. */
  subscribe(callback) {
    listeners.add(callback);
    return () => listeners.delete(callback);
  },

  /** Змінити бал команди у категорії на delta (може бути від'ємним) */
  updateScore(teamId, categoryKey, delta) {
    const teams = loadTeams();
    const team = teams.find((t) => t.id === teamId);
    if (!team) return;
    const next = Math.max(0, (team.scores[categoryKey] || 0) + delta);
    team.scores[categoryKey] = next;
    saveTeamsRaw(teams);
    const meta = { teamId, categoryKey, delta };
    notifyLocal(teams, meta);
    if (channel) channel.postMessage({ type: 'update', teams, meta });
  },

  /** Скинути всі бали до нуля (для нового заходу) */
  resetAll() {
    const teams = loadTeams().map((t) => ({
      ...t,
      scores: { discipline: 0, activity: 0, bible: 0, teamwork: 0 },
    }));
    saveTeamsRaw(teams);
    notifyLocal(teams, { reset: true });
    if (channel) channel.postMessage({ type: 'update', teams, meta: { reset: true } });
  },

  /** Повернути до демо-даних (як на макеті) */
  restoreDemo() {
    saveTeamsRaw(DEFAULT_TEAMS);
    notifyLocal(DEFAULT_TEAMS, { reset: true });
    if (channel) channel.postMessage({ type: 'update', teams: DEFAULT_TEAMS, meta: { reset: true } });
  },
};

export function totalScore(team) {
  return CATEGORIES.reduce((sum, c) => sum + (team.scores[c.key] || 0), 0);
}

/* ============================================================
   ПРЕЗЕНТАЦІЙНІ РЕЖИМИ (сцени)
   Єдине джерело даних для перемикання екранів, колеса фортуни,
   таймера, нагородження та оголошень. Усі відкриті вікна (табло,
   адмінка) підписуються на ці дані й миттєво синхронізуються.
   ============================================================ */

export const SCENES = [
  { key: 'rating',        label: 'Рейтинг' },
  { key: 'wheel',         label: 'Колесо фортуни' },
  { key: 'chance',        label: 'Колесо шансів' },
  { key: 'timer',         label: 'Таймер' },
  { key: 'awards',        label: 'Нагородження' },
  { key: 'announcements', label: 'Оголошення' },
  { key: 'black',         label: 'Чорний екран' },
];

const PRES_KEY = 'camp_leaderboard_presentation_v1';
const PRES_CHANNEL_NAME = 'camp_leaderboard_presentation_sync_v1';

const DEFAULT_PRESENTATION = {
  scene: 'rating',
  wheel: { lastWinnerId: null, currentRotation: 0, spin: null }, // spin: {rotation, winnerId, ts}
  timer: { durationSec: 300, endTime: null, running: false, remainingSec: 300 },
  awards: { teamId: null, ts: null },
  announcement: { text: '', ts: null },
};

function loadPresentation() {
  try {
    const raw = localStorage.getItem(PRES_KEY);
    if (raw) return { ...DEFAULT_PRESENTATION, ...JSON.parse(raw) };
  } catch (e) { /* ignore */ }
  savePresentationRaw(DEFAULT_PRESENTATION);
  return DEFAULT_PRESENTATION;
}
function savePresentationRaw(pres) {
  localStorage.setItem(PRES_KEY, JSON.stringify(pres));
}

const presChannel = ('BroadcastChannel' in window) ? new BroadcastChannel(PRES_CHANNEL_NAME) : null;
const presListeners = new Set();
function notifyPresLocal(pres) { presListeners.forEach((cb) => cb(pres)); }

if (presChannel) {
  presChannel.onmessage = (ev) => {
    if (ev.data && ev.data.type === 'presentation') notifyPresLocal(ev.data.pres);
  };
}
window.addEventListener('storage', (ev) => {
  if (ev.key === PRES_KEY && ev.newValue) {
    try { notifyPresLocal({ ...DEFAULT_PRESENTATION, ...JSON.parse(ev.newValue) }); } catch (e) { /* ignore */ }
  }
});

function commitPresentation(pres) {
  savePresentationRaw(pres);
  notifyPresLocal(pres);
  if (presChannel) presChannel.postMessage({ type: 'presentation', pres });
}

Object.assign(store, {
  /** Поточний стан презентації (сцена, колесо, таймер, нагородження, оголошення) */
  getPresentation() {
    return loadPresentation();
  },

  /** Підписатися на зміни презентації. Повертає функцію відписки. */
  subscribePresentation(callback) {
    presListeners.add(callback);
    return () => presListeners.delete(callback);
  },

  /** Перемкнути активний екран презентації */
  setScene(sceneKey) {
    const pres = loadPresentation();
    pres.scene = sceneKey;
    commitPresentation(pres);
  },

  /**
   * Крутити колесо фортуни. Переможець обирається випадково серед
   * команд рейтингу; команда, яка виграла минулого разу, виключається
   * лише з ЦЬОГО розіграшу (потім знову бере участь).
   */
  spinWheel() {
    const teams = loadTeams();
    if (teams.length === 0) return null;
    const pres = loadPresentation();

    let candidates = teams;
    candidates = candidates.filter(t => ![ 'dolphins' ].includes(t.id));
    if (teams.length > 1 && pres.wheel.lastWinnerId) {
      const filtered = teams.filter((t) => t.id !== pres.wheel.lastWinnerId);
      if (filtered.length > 0) candidates = filtered;
    }
    const winner = candidates[Math.floor(Math.random() * candidates.length)];
    const idx = teams.findIndex((t) => t.id === winner.id);
    const n = teams.length;
    const sliceAngle = 360 / n;
    const centerAngle = idx * sliceAngle + sliceAngle / 2;
    const jitter = (Math.random() - 0.5) * sliceAngle * 0.5;

    // Ціль (mod 360), щоб сектор переможця опинився під вказівником (0deg зверху)
    const targetMod = ((360 - centerAngle - jitter) % 360 + 360) % 360;
    const prevMod = ((pres.wheel.currentRotation % 360) + 360) % 360;
    let delta = targetMod - prevMod;
    if (delta < 0) delta += 360;
    const extraSpins = 5 + Math.floor(Math.random() * 3); // 5-7 повних обертів для ефекту
    const newRotation = pres.wheel.currentRotation + extraSpins * 360 + delta;

    pres.wheel.currentRotation = newRotation;
    pres.wheel.lastWinnerId = winner.id;
    pres.wheel.spin = { rotation: newRotation, winnerId: winner.id, ts: Date.now() };
    commitPresentation(pres);
    return winner;
  },

  /** Запустити таймер на вказану кількість секунд */
  startTimer(durationSec) {
    const pres = loadPresentation();
    const dur = durationSec ?? pres.timer.durationSec;
    pres.timer = { durationSec: dur, endTime: Date.now() + dur * 1000, running: true, remainingSec: dur };
    commitPresentation(pres);
  },
  /** Поставити таймер на паузу */
  pauseTimer() {
    const pres = loadPresentation();
    if (!pres.timer.running) return;
    const remaining = Math.max(0, Math.round((pres.timer.endTime - Date.now()) / 1000));
    pres.timer = { ...pres.timer, running: false, remainingSec: remaining, endTime: null };
    commitPresentation(pres);
  },
  /** Продовжити таймер з місця паузи */
  resumeTimer() {
    const pres = loadPresentation();
    if (pres.timer.running) return;
    const remaining = pres.timer.remainingSec ?? pres.timer.durationSec;
    pres.timer = { ...pres.timer, running: true, endTime: Date.now() + remaining * 1000 };
    commitPresentation(pres);
  },
  /** Скинути таймер до заданої тривалості (без запуску) */
  resetTimer(durationSec) {
    const pres = loadPresentation();
    const dur = durationSec ?? pres.timer.durationSec;
    pres.timer = { durationSec: dur, endTime: null, running: false, remainingSec: dur };
    commitPresentation(pres);
  },

  /** Показати екран нагородження для конкретної команди */
  setAward(teamId) {
    const pres = loadPresentation();
    pres.awards = { teamId, ts: Date.now() };
    commitPresentation(pres);
  },

  /** Показати екран оголошення з текстом */
  setAnnouncement(text) {
    const pres = loadPresentation();
    pres.announcement = { text, ts: Date.now() };
    commitPresentation(pres);
  },
});

/* ============================================================
   КОЛЕСО ШАНСІВ (зважена лотерея)
   Незалежний список учасників (ім'я + бали). Розмір сектора і
   ймовірність перемоги пропорційні кількості балів. Єдине джерело
   даних для адмінки й презентаційного екрана.
   ============================================================ */

const CHANCE_KEY = 'camp_chance_wheel_v1';
const CHANCE_CHANNEL_NAME = 'camp_chance_wheel_sync_v1';

const DEFAULT_CHANCE = {
  participants: [
    { id: 'chance_ivan',  name: 'Іван',  points: 40 },
    { id: 'chance_petro', name: 'Петро', points: 20 },
    { id: 'chance_marko', name: 'Марко', points: 10 },
    { id: 'chance_yura',  name: 'Юра',   points: 5 },
  ],
  lastWinnerId: null,
  currentRotation: 0,
  spin: null, // {rotation, winnerId, ts}
  excludeLastWinner: true,
  history: [], // [{id, name, ts}]
};

function loadChance() {
  try {
    const raw = localStorage.getItem(CHANCE_KEY);
    if (raw) return { ...DEFAULT_CHANCE, ...JSON.parse(raw) };
  } catch (e) { /* ignore */ }
  saveChanceRaw(DEFAULT_CHANCE);
  return DEFAULT_CHANCE;
}
function saveChanceRaw(chance) {
  localStorage.setItem(CHANCE_KEY, JSON.stringify(chance));
}

const chanceChannel = ('BroadcastChannel' in window) ? new BroadcastChannel(CHANCE_CHANNEL_NAME) : null;
const chanceListeners = new Set();
function notifyChanceLocal(chance) { chanceListeners.forEach((cb) => cb(chance)); }

if (chanceChannel) {
  chanceChannel.onmessage = (ev) => {
    if (ev.data && ev.data.type === 'chance') notifyChanceLocal(ev.data.chance);
  };
}
window.addEventListener('storage', (ev) => {
  if (ev.key === CHANCE_KEY && ev.newValue) {
    try { notifyChanceLocal({ ...DEFAULT_CHANCE, ...JSON.parse(ev.newValue) }); } catch (e) { /* ignore */ }
  }
});

function commitChance(chance) {
  saveChanceRaw(chance);
  notifyChanceLocal(chance);
  if (chanceChannel) chanceChannel.postMessage({ type: 'chance', chance });
}

function makeChanceId() {
  return 'chance_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

Object.assign(store, {
  /** Поточний стан колеса шансів (учасники, налаштування, історія) */
  getChance() {
    return loadChance();
  },

  /** Підписатися на зміни колеса шансів. Повертає функцію відписки. */
  subscribeChance(callback) {
    chanceListeners.add(callback);
    return () => chanceListeners.delete(callback);
  },

  /** Додати учасника */
  addChanceParticipant(name, points) {
    const trimmed = (name || '').trim();
    if (!trimmed) return;
    const chance = loadChance();
    chance.participants.push({ id: makeChanceId(), name: trimmed, points: Math.max(0, Number(points) || 0) });
    commitChance(chance);
  },

  /** Видалити учасника */
  removeChanceParticipant(id) {
    const chance = loadChance();
    chance.participants = chance.participants.filter((p) => p.id !== id);
    if (chance.lastWinnerId === id) chance.lastWinnerId = null;
    commitChance(chance);
  },

  /** Змінити бали учасника на delta (не менше 0) */
  adjustChancePoints(id, delta) {
    const chance = loadChance();
    const p = chance.participants.find((x) => x.id === id);
    if (!p) return;
    p.points = Math.max(0, p.points + delta);
    commitChance(chance);
  },

  /** Прибрати всіх учасників (почати новий список) */
  resetChanceList() {
    const chance = loadChance();
    chance.participants = [];
    chance.lastWinnerId = null;
    chance.currentRotation = 0;
    chance.spin = null;
    commitChance(chance);
  },

  /** Очистити тільки історію переможців */
  clearChanceHistory() {
    const chance = loadChance();
    chance.history = [];
    commitChance(chance);
  },

  /** Увімкнути/вимкнути заборону повторної перемоги останнього переможця */
  setChanceExcludeToggle(enabled) {
    const chance = loadChance();
    chance.excludeLastWinner = !!enabled;
    commitChance(chance);
  },

  /**
   * Крутити колесо шансів. Переможець обирається зваженим випадковим
   * вибором: імовірність перемоги пропорційна кількості балів учасника.
   */
  spinChanceWheel() {
    const chance = loadChance();
    const all = chance.participants;
    if (all.length === 0) return null;

    let pool = all;
    if (chance.excludeLastWinner && all.length > 1 && chance.lastWinnerId) {
      const filtered = all.filter((p) => p.id !== chance.lastWinnerId);
      if (filtered.length > 0) pool = filtered;
    }
    const poolTotal = pool.reduce((s, p) => s + Math.max(0, p.points), 0);
    if (poolTotal <= 0) return null;

    let rnd = Math.random() * poolTotal;
    let winner = pool[0];
    for (const p of pool) {
      const w = Math.max(0, p.points);
      if (rnd < w) { winner = p; break; }
      rnd -= w;
    }

    // Знайти сектор переможця серед УСІХ учасників (так само, як намальоване колесо)
    const totalAll = all.reduce((s, p) => s + Math.max(0, p.points), 0) || 1;
    let angleAcc = 0, winnerStart = 0, winnerSize = 360 / all.length;
    for (const p of all) {
      const size = (Math.max(0, p.points) / totalAll) * 360;
      if (p.id === winner.id) { winnerStart = angleAcc; winnerSize = size; break; }
      angleAcc += size;
    }
    const centerAngle = winnerStart + winnerSize / 2;
    const jitter = (Math.random() - 0.5) * winnerSize * 0.5;
    const targetMod = ((360 - centerAngle - jitter) % 360 + 360) % 360;
    const prevMod = ((chance.currentRotation % 360) + 360) % 360;
    let delta = targetMod - prevMod;
    if (delta < 0) delta += 360;
    const extraSpins = 5 + Math.floor(Math.random() * 3);
    const newRotation = chance.currentRotation + extraSpins * 360 + delta;

    chance.currentRotation = newRotation;
    chance.lastWinnerId = winner.id;
    chance.spin = { rotation: newRotation, winnerId: winner.id, ts: Date.now() };
    chance.history = [{ id: winner.id, name: winner.name, ts: Date.now() }, ...chance.history].slice(0, 30);
    commitChance(chance);
    return winner;
  },
});

/* ============================================================
   ЕКСПОРТ / ІМПОРТ ДАНИХ
   Резервна копія всього стану (бали команд, презентація, колесо
   шансів) в один JSON-файл — незалежно від браузера чи порту сервера.
   ============================================================ */

Object.assign(store, {
  /** Зібрати всі дані застосунку в один об'єкт для збереження у файл */
  exportAllData() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      teams: loadTeams(),
      presentation: loadPresentation(),
      chance: loadChance(),
    };
  },

  /** Відновити всі дані застосунку з раніше експортованого об'єкта */
  importAllData(data) {
    if (!data || typeof data !== 'object') return false;
    if (Array.isArray(data.teams)) {
      saveTeamsRaw(data.teams);
      notifyLocal(data.teams, {});
      if (channel) channel.postMessage({ type: 'update', teams: data.teams, meta: {} });
    }
    if (data.presentation) commitPresentation({ ...DEFAULT_PRESENTATION, ...data.presentation });
    if (data.chance) commitChance({ ...DEFAULT_CHANCE, ...data.chance });
    return true;
  },
});

/* ============================================================
   АВТОЗБЕРЕЖЕННЯ У ФАЙЛ НА СЕРВЕРІ
   Браузерний профіль, у якому запускається презентація, — тимчасовий
   (створюється заново при кожному старті start_presentation.py), тому
   саму localStorage не можна вважати надійним сховищем між заходами.
   Натомість start_presentation.py піднімає невеликий API поруч зі
   статичними файлами:
     GET  /api/data    -> вміст останнього збереженого data.json
     POST /api/save    -> зберегти надісланий JSON у data.json
     GET  /api/events  -> SSE-канал, яким сервер попросить зберегти
                          дані негайно перед зупинкою (Ctrl+C)
   Ця секція: (1) одразу після завантаження сторінки підвантажує дані
   з файлу, (2) зберігає на диск через ~2с після будь-якої зміни,
   (3) підстраховує це автозбереженням раз на 30с, (4) зберігає при
   закритті вкладки/вікна і (5) зберігає негайно, коли сервер
   попереджає про зупинку по Ctrl+C.
   ============================================================ */

const AUTO_SAVE_INTERVAL_MS = 30000;
const AUTO_SAVE_DEBOUNCE_MS = 2000;

let saveInFlight = false;
let saveQueuedAgain = false;

async function saveToServer() {
  if (saveInFlight) { saveQueuedAgain = true; return; }
  saveInFlight = true;
  try {
    await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(store.exportAllData()),
      keepalive: true,
    });
  } catch (e) {
    console.warn('Не вдалося зберегти дані на сервері:', e);
  } finally {
    saveInFlight = false;
    if (saveQueuedAgain) { saveQueuedAgain = false; saveToServer(); }
  }
}

function saveToServerBeacon() {
  try {
    const blob = new Blob([JSON.stringify(store.exportAllData())], { type: 'application/json' });
    navigator.sendBeacon('/api/save', blob);
  } catch (e) { /* ignore */ }
}

function debounce(fn, waitMs) {
  let timer = null;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, waitMs);
  };
}
const debouncedSave = debounce(saveToServer, AUTO_SAVE_DEBOUNCE_MS);

async function importFromServerOnStartup() {
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && typeof data === 'object' && (data.teams || data.presentation || data.chance)) {
      store.importAllData(data);
      console.log('✅ Дані відновлено з файлу на сервері (data.json).');
    }
  } catch (e) {
    console.warn('Не вдалося завантажити збережені дані з сервера:', e);
  }
}

function initAutoSave() {
  // 1) Автоімпорт при запуску
  importFromServerOnStartup();

  // 2) Зберігати незабаром після кожної зміни (бали, сцени, колесо шансів)
  store.subscribe(debouncedSave);
  store.subscribePresentation(debouncedSave);
  store.subscribeChance(debouncedSave);

  // 3) Автозбереження кожні 30 секунд (підстраховка)
  setInterval(saveToServer, AUTO_SAVE_INTERVAL_MS);

  // 4) Зберегти при закритті вкладки/вікна браузера
  window.addEventListener('pagehide', saveToServerBeacon);
  window.addEventListener('beforeunload', saveToServerBeacon);

  // 5) Сервер попросить зберегти негайно перед зупинкою (Ctrl+C у консолі)
  if ('EventSource' in window) {
    try {
      const es = new EventSource('/api/events');
      es.addEventListener('save-now', saveToServerBeacon);
    } catch (e) { /* ignore */ }
  }
}

if (typeof window !== 'undefined') {
  initAutoSave();
}

/* ============================================================
   FIREBASE (опційно) — щоб увімкнути синхронізацію між РІЗНИМИ
   пристроями (телефон адміністратора ↔ проектор), замініть вміст
   store вище на реалізацію нижче.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, onSnapshot, collection, getDocs }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "...",
  authDomain: "...",
  projectId: "...",
  // ...
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const teamsCol = collection(db, "teams");

// getTeams -> getDocs(teamsCol)
// subscribe -> onSnapshot(teamsCol, snapshot => ...)
// updateScore -> updateDoc(doc(db,"teams",teamId), { [`scores.${categoryKey}`]: increment(delta) })

============================================================ */