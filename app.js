/* ==========================================================================
   MED ENEM PRO — Core Application Logic (2016–2026)
   ========================================================================== */

const AREA_META = {
  CN: { name: 'Ciências da Natureza', short: 'CN', color: '#059669', weightNote: 'Peso Alto Medicina' },
  MT: { name: 'Matemática', short: 'MT', color: '#2563eb', weightNote: 'Maior Teto TRI' },
  CH: { name: 'Ciências Humanas', short: 'CH', color: '#d97706', weightNote: 'Constância TRI' },
  LC: { name: 'Linguagens e Códigos', short: 'LC', color: '#7c3aed', weightNote: 'Base + Redação' }
};

const DIFF_ORDER = { 'Fácil': 1, 'Médio': 2, 'Difícil': 3 };

const STATE = {
  allQuestions: [],
  redacoes: [],
  taxonomia: null,
  resumos: {},
  resumosAprofundados: null,
  deepChaptersList: [],
  deepChapterMap: new Map(),
  deepByFileMap: new Map(),
  materiais: null,
  altExps: {},
  meta: null,
  topicFrequency: {}, // assunto -> count (for selected language)
  selectedSummaryTopic: null,
  selectedDeepChapterId: null,
  summariesMode: 'resumos', // 'resumos' | 'aprofundados' | 'biblioteca'
  hasLocalServer: false,

  // Persisted user data
  user: {
    lang: 'ingles',
    theme: 'light',
    planConfig: {
      mode: 'progressive',
      days: 90,
      startPerDay: 22,
      targetPerDay: 90,
      rampStyle: 'fit_pool_weekly',
      weeklyStep: 10,
      yearsScope: 'all',
      strategy: 'medicina_tri',
      excludeAnnulled: true,
      startDate: new Date().toISOString().slice(0, 10)
    },
    answers: {},   // qId -> { chosen, correct, ts, attempts, timeSec }
    bookmarks: {}, // qId -> true
    notes: {},     // qId -> { text, resolved, updatedAt }
    blindMode: false,
    autoReveal: false,
    strictTimer: true,
    srs: {
      intervals: [1, 7, 15, 30, 60, 90],
      autoEnroll: true,
      items: {} // assunto -> { stage, firstStudied, lastReviewed, nextReview, reviewsDone, history: [] }
    },
    gamification: {
      xp: 0,
      streak: 0,
      bestStreak: 0,
      freezes: 1,
      lastActiveDate: null,
      soundEnabled: true,
      dailyLog: {},
      claimedQuests: {},
      claimedPlanDays: {},
      unlockedAchievements: {},
      bestCombo: 0,
      redeemedCount: 0,
      previouslyWrongIds: {}
    },
    simulados: {
      history: [],
      active: null
    }
  },

  simUi: {
    subview: 'lobby', // 'lobby' | 'prestart' | 'exam' | 'report'
    selectedExam: null,
    selectedReportId: null,
    omrFilter: 'all',
    reportFilter: 'all',
    pdfMode: 'crop', // 'crop' | 'full' | 'base' | 'essay'
    zoom: 1.0,
    renderToken: 0,
    tickIntervalId: null
  },

  combo: 0,

  // Generated study plan
  planDays: [], // array of { dayNumber, questionIds: [] }

  // Active solver session
  session: {
    label: 'Missão do Dia 1',
    questionIds: [],
    index: 0,
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop', // 'crop' | 'full' | 'base'
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: null
  },

  pdfCache: new Map(),
  renderToken: 0,

  // Active Question Timer
  timer: {
    qId: null,
    running: false,
    startedOnce: false,
    skippedOverlay: false,
    startedAtMs: null,
    accumulatedMs: 0,
    intervalId: null
  }
};

// ---------------- Persistence ----------------

function loadLocalProgress() {
  try {
    const raw = localStorage.getItem('med_enem_pro_state_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      mergeUserState(parsed);
    }
  } catch (e) {
    console.warn('localStorage load failed', e);
  }
}

function mergeUserState(parsed, unionMode = false) {
  if (!parsed || typeof parsed !== 'object') return;
  if (parsed.lang) STATE.user.lang = parsed.lang;
  if (parsed.theme) STATE.user.theme = parsed.theme;
  if (parsed.planConfig) STATE.user.planConfig = { ...STATE.user.planConfig, ...parsed.planConfig };
  if (typeof parsed.blindMode === 'boolean') STATE.user.blindMode = parsed.blindMode;
  if (typeof parsed.autoReveal === 'boolean') STATE.user.autoReveal = parsed.autoReveal;
  if (typeof parsed.strictTimer === 'boolean') STATE.user.strictTimer = parsed.strictTimer;

  if (parsed.answers && typeof parsed.answers === 'object') {
    if (unionMode) {
      const mergedAns = { ...(STATE.user.answers || {}) };
      for (const [qId, a] of Object.entries(parsed.answers)) {
        const cur = mergedAns[qId];
        if (!cur || (a?.ts || 0) >= (cur?.ts || 0)) {
          mergedAns[qId] = a;
        }
      }
      STATE.user.answers = mergedAns;
    } else {
      STATE.user.answers = parsed.answers;
    }
  }

  if (parsed.bookmarks && typeof parsed.bookmarks === 'object') {
    STATE.user.bookmarks = unionMode
      ? { ...(STATE.user.bookmarks || {}), ...parsed.bookmarks }
      : parsed.bookmarks;
  }

  if (parsed.notes && typeof parsed.notes === 'object') {
    if (unionMode) {
      const mergedNotes = { ...(STATE.user.notes || {}) };
      for (const [qId, n] of Object.entries(parsed.notes)) {
        const cur = mergedNotes[qId];
        if (!cur || (n?.updatedAt || 0) >= (cur?.updatedAt || 0)) {
          mergedNotes[qId] = n;
        }
      }
      STATE.user.notes = mergedNotes;
    } else {
      STATE.user.notes = parsed.notes;
    }
  }

  if (parsed.srs && typeof parsed.srs === 'object') {
    const validIntervals = Array.isArray(parsed.srs.intervals) && parsed.srs.intervals.length
      ? parsed.srs.intervals.map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= 365)
      : STATE.user.srs.intervals;
    const incomingItems = (parsed.srs.items && typeof parsed.srs.items === 'object') ? parsed.srs.items : {};
    let mergedItems = incomingItems;
    if (unionMode) {
      mergedItems = { ...(STATE.user.srs.items || {}) };
      for (const [topic, it] of Object.entries(incomingItems)) {
        const cur = mergedItems[topic];
        if (!cur) {
          mergedItems[topic] = it;
        } else {
          const curScore = (cur.reviewsDone || 0) * 10 + (cur.lastReviewed || '').localeCompare(it.lastReviewed || '');
          const incScore = (it.reviewsDone || 0) * 10;
          if (incScore >= curScore) mergedItems[topic] = it;
        }
      }
    }
    STATE.user.srs = {
      intervals: validIntervals.length ? validIntervals : [1, 7, 15, 30, 60, 90],
      autoEnroll: typeof parsed.srs.autoEnroll === 'boolean' ? parsed.srs.autoEnroll : true,
      items: mergedItems
    };
  }

  if (parsed.gamification && typeof parsed.gamification === 'object') {
    const g = parsed.gamification;
    const curG = STATE.user.gamification || {};
    if (unionMode) {
      const mergedDaily = { ...(curG.dailyLog || {}) };
      for (const [dt, lg] of Object.entries(g.dailyLog || {})) {
        const c = mergedDaily[dt];
        if (!c) {
          mergedDaily[dt] = lg;
        } else {
          mergedDaily[dt] = {
            answered: Math.max(c.answered || 0, lg.answered || 0),
            correct: Math.max(c.correct || 0, lg.correct || 0),
            reviews: Math.max(c.reviews || 0, lg.reviews || 0),
            summaries: Math.max(c.summaries || 0, lg.summaries || 0),
            xp: Math.max(c.xp || 0, lg.xp || 0)
          };
        }
      }
      const lastAct = [curG.lastActiveDate, g.lastActiveDate].filter(Boolean).sort().pop() || null;
      STATE.user.gamification = {
        xp: Math.max(curG.xp || 0, typeof g.xp === 'number' ? g.xp : 0),
        streak: Math.max(curG.streak || 0, typeof g.streak === 'number' ? g.streak : 0),
        bestStreak: Math.max(curG.bestStreak || 0, typeof g.bestStreak === 'number' ? g.bestStreak : 0),
        freezes: Math.max(curG.freezes || 0, typeof g.freezes === 'number' ? g.freezes : 1),
        lastActiveDate: lastAct,
        soundEnabled: typeof g.soundEnabled === 'boolean' ? g.soundEnabled : (curG.soundEnabled !== false),
        dailyLog: mergedDaily,
        claimedQuests: { ...(curG.claimedQuests || {}), ...(g.claimedQuests || {}) },
        claimedPlanDays: { ...(curG.claimedPlanDays || {}), ...(g.claimedPlanDays || {}) },
        unlockedAchievements: { ...(curG.unlockedAchievements || {}), ...(g.unlockedAchievements || {}) },
        bestCombo: Math.max(curG.bestCombo || 0, typeof g.bestCombo === 'number' ? g.bestCombo : 0),
        redeemedCount: Math.max(curG.redeemedCount || 0, typeof g.redeemedCount === 'number' ? g.redeemedCount : 0),
        previouslyWrongIds: { ...(curG.previouslyWrongIds || {}), ...(g.previouslyWrongIds || {}) }
      };
    } else {
      STATE.user.gamification = {
        xp: typeof g.xp === 'number' ? g.xp : 0,
        streak: typeof g.streak === 'number' ? g.streak : 0,
        bestStreak: typeof g.bestStreak === 'number' ? g.bestStreak : 0,
        freezes: typeof g.freezes === 'number' ? g.freezes : 1,
        lastActiveDate: g.lastActiveDate || null,
        soundEnabled: typeof g.soundEnabled === 'boolean' ? g.soundEnabled : true,
        dailyLog: (g.dailyLog && typeof g.dailyLog === 'object') ? g.dailyLog : {},
        claimedQuests: (g.claimedQuests && typeof g.claimedQuests === 'object') ? g.claimedQuests : {},
        claimedPlanDays: (g.claimedPlanDays && typeof g.claimedPlanDays === 'object') ? g.claimedPlanDays : {},
        unlockedAchievements: (g.unlockedAchievements && typeof g.unlockedAchievements === 'object') ? g.unlockedAchievements : {},
        bestCombo: typeof g.bestCombo === 'number' ? g.bestCombo : 0,
        redeemedCount: typeof g.redeemedCount === 'number' ? g.redeemedCount : 0,
        previouslyWrongIds: (g.previouslyWrongIds && typeof g.previouslyWrongIds === 'object') ? g.previouslyWrongIds : {}
      };
    }
  }

  if (parsed.simulados && typeof parsed.simulados === 'object') {
    const incHist = Array.isArray(parsed.simulados.history) ? parsed.simulados.history : [];
    const curHist = Array.isArray(STATE.user.simulados?.history) ? STATE.user.simulados.history : [];
    let mergedHist = incHist;
    if (unionMode) {
      const byId = new Map();
      for (const h of curHist) if (h && h.id) byId.set(h.id, h);
      for (const h of incHist) if (h && h.id && !byId.has(h.id)) byId.set(h.id, h);
      mergedHist = [...byId.values()].sort((a, b) => (b.finishedAtMs || 0) - (a.finishedAtMs || 0));
    }
    let mergedActive = parsed.simulados.active || null;
    if (unionMode) {
      const curAct = STATE.user.simulados?.active || null;
      if (curAct && !mergedActive) mergedActive = curAct;
      else if (curAct && mergedActive) {
        const curCount = Object.keys(curAct.responses || {}).length;
        const incCount = Object.keys(mergedActive.responses || {}).length;
        if (curCount > incCount) mergedActive = curAct;
      }
    }
    STATE.user.simulados = { history: mergedHist, active: mergedActive };
  }
}

let saveTimer = null;
let hasPendingServerSave = false;

function flushProgressToServer(useBeacon = false) {
  clearTimeout(saveTimer);
  hasPendingServerSave = false;
  if (!STATE.hasLocalServer) return;
  const payload = JSON.stringify(STATE.user);
  if (useBeacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/progress', blob);
      return;
    } catch (e) {}
  }
  fetch('/api/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true
  }).catch(() => {});
}

function saveProgress(immediate = false) {
  try {
    localStorage.setItem('med_enem_pro_state_v1', JSON.stringify(STATE.user));
  } catch (e) {}
  if (STATE.hasLocalServer) {
    hasPendingServerSave = true;
    if (immediate) {
      flushProgressToServer(false);
    } else {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => flushProgressToServer(false), 200);
    }
  }
  scheduleGitHubPush(immediate);
}

let lastFocusSyncMs = 0;
async function syncFromServerOnFocus() {
  const now = Date.now();
  if (now - lastFocusSyncMs < 8000) return;
  lastFocusSyncMs = now;
  if (STATE.hasLocalServer) {
    try {
      const res = await fetch('/api/progress', { cache: 'no-store' });
      if (res.ok) {
        const serverState = await res.json();
        if (serverState && Object.keys(serverState).length > 0) {
          applyMergedRemoteState(serverState, false);
        }
      }
    } catch (e) {}
  }
  if (GH_SYNC.token && GH_SYNC.gistId) {
    ghSyncPullAndMerge(false);
  }
}

window.addEventListener('pagehide', () => {
  if (hasPendingServerSave) flushProgressToServer(true);
  if (GH_SYNC.pendingPush && GH_SYNC.token && GH_SYNC.gistId) {
    ghSyncPushKeepalive();
  }
});
window.addEventListener('focus', () => {
  syncFromServerOnFocus();
});
window.addEventListener('online', () => {
  if (GH_SYNC.token && GH_SYNC.gistId) {
    ghSyncTwoWay(false);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (hasPendingServerSave) flushProgressToServer(true);
    if (GH_SYNC.pendingPush && GH_SYNC.token && GH_SYNC.gistId) ghSyncPushKeepalive();
  } else if (document.visibilityState === 'visible') {
    syncFromServerOnFocus();
  }
});

// ---------------- Data Helpers ----------------

function getQuestionById(id) {
  return STATE.questionMap.get(id);
}

function getPoolForLang(yearsScope = 'all', excludeAnnulled = false) {
  const minYear = yearsScope === 'last5' ? 2022 : yearsScope === 'last10' ? 2017 : 2016;
  return STATE.allQuestions.filter(q => {
    if (q.ano < minYear) return false;
    if (q.lingua && q.lingua !== STATE.user.lang) return false;
    if (excludeAnnulled && q.anulada) return false;
    return true;
  });
}

function computeTopicFrequency() {
  const pool = getPoolForLang('all', false);
  const counts = {};
  for (const q of pool) {
    counts[q.assunto] = (counts[q.assunto] || 0) + 1;
  }
  STATE.topicFrequency = counts;
}

// ---------------- Adaptive Study Plan Generator ----------------

function getRampPhaseLabel(count, targetPerDay, dayIndex) {
  const weekNum = Math.floor(dayIndex / 7) + 1;
  const ratio = count / Math.max(1, targetPerDay);
  if (ratio >= 0.98) return `Sem. ${weekNum} · 🏆 Nível ENEM (${count}/dia)`;
  if (ratio >= 0.78) return `Sem. ${weekNum} · 🔥 Alta Resistência`;
  if (ratio >= 0.55) return `Sem. ${weekNum} · ⚡ Meio Simulado`;
  if (ratio >= 0.35) return `Sem. ${weekNum} · 📈 Ritmo`;
  return `Sem. ${weekNum} · 🌱 Adaptação`;
}

function computeProgressiveDaySizes(total, startPerDay = 22, targetPerDay = 90, rampStyle = 'fit_pool_weekly', weeklyStep = 10) {
  const start = Math.max(5, Math.min(120, parseInt(startPerDay, 10) || 22));
  const target = Math.max(start, Math.min(150, parseInt(targetPerDay, 10) || 90));
  const step = Math.max(1, Math.min(40, parseInt(weeklyStep, 10) || 10));
  if (total <= 0) return [];
  if (total <= start) return [total];

  if (rampStyle === 'custom_weekly_step') {
    const sizes = [];
    let rem = total;
    let dayIdx = 0;
    while (rem > 0) {
      const week = Math.floor(dayIdx / 7);
      const load = Math.min(target, start + week * step);
      if (rem <= load) {
        if (sizes.length > 0 && rem < Math.floor(load * 0.4) && sizes[sizes.length - 1] + rem <= target + 10) {
          sizes[sizes.length - 1] += rem;
        } else {
          sizes.push(rem);
        }
        rem = 0;
      } else {
        sizes.push(load);
        rem -= load;
      }
      dayIdx++;
    }
    return sizes;
  }

  // Fit 100% of current pool while smoothly ramping from `start` up to `target`
  const avg = (start + target) / 2;
  let numDays = Math.max(7, Math.round(total / avg));
  if (rampStyle === 'fit_pool_weekly') {
    const numWeeks = Math.max(2, Math.round(numDays / 7));
    numDays = numWeeks * 7;
    const sizes = [];
    for (let w = 0; w < numWeeks; w++) {
      const wLoad = numWeeks === 1
        ? target
        : Math.round(start + ((target - start) * w) / (numWeeks - 1));
      for (let d = 0; d < 7; d++) sizes.push(wLoad);
    }
    let diff = total - sizes.reduce((a, b) => a + b, 0);
    // Distribute small remainder smoothly across interior ramp days while keeping non-decreasing & ending at target
    let guard = 0;
    while (diff !== 0 && guard < 2000) {
      guard++;
      if (diff > 0) {
        // Add +1 to the last day of each week below target (working backwards from penultimate week)
        let placed = false;
        for (let i = sizes.length - 2; i >= 1 && diff > 0; i--) {
          if (sizes[i] < sizes[i + 1] && sizes[i] < target) {
            sizes[i]++;
            diff--;
            placed = true;
          }
        }
        if (!placed) {
          for (let i = sizes.length - 1; i >= 0 && diff > 0; i--) {
            sizes[i]++;
            diff--;
          }
        }
      } else {
        // Subtract 1 from first day of a step above start
        let removed = false;
        for (let i = 1; i < sizes.length - 1 && diff < 0; i++) {
          if (sizes[i] > sizes[i - 1] && sizes[i] > start) {
            sizes[i]--;
            diff++;
            removed = true;
          }
        }
        if (!removed) {
          for (let i = sizes.length - 1; i >= 0 && diff < 0; i--) {
            if (sizes[i] > 1) { sizes[i]--; diff++; }
          }
        }
      }
    }
    return sizes;
  }

  // 'fit_pool_daily': smooth day-by-day linear ramp from start to target
  const sizes = [];
  for (let d = 0; d < numDays; d++) {
    const v = numDays === 1 ? target : Math.round(start + ((target - start) * d) / (numDays - 1));
    sizes.push(v);
  }
  let diff = total - sizes.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (diff !== 0 && guard < 2000) {
    guard++;
    if (diff > 0) {
      let placed = false;
      for (let i = sizes.length - 2; i >= 1 && diff > 0; i--) {
        if (sizes[i] < sizes[i + 1] && sizes[i] < target) {
          sizes[i]++;
          diff--;
          placed = true;
        }
      }
      if (!placed) {
        for (let i = sizes.length - 1; i >= 0 && diff > 0; i--) { sizes[i]++; diff--; }
      }
    } else {
      let removed = false;
      for (let i = 1; i < sizes.length - 1 && diff < 0; i++) {
        if (sizes[i] > sizes[i - 1] && sizes[i] > start) {
          sizes[i]--;
          diff++;
          removed = true;
        }
      }
      if (!removed) {
        for (let i = sizes.length - 1; i >= 0 && diff < 0; i--) {
          if (sizes[i] > 1) { sizes[i]--; diff++; }
        }
      }
    }
  }
  return sizes;
}

function buildStudyPlan(config = STATE.user.planConfig) {
  const mode = config.mode === 'fixed' ? 'fixed' : 'progressive';
  const days = Math.max(7, Math.min(730, parseInt(config.days, 10) || 90));
  const pool = getPoolForLang(config.yearsScope, config.excludeAnnulled);
  const freq = {};
  for (const q of pool) freq[q.assunto] = (freq[q.assunto] || 0) + 1;

  let ordered = [];

  if (config.strategy === 'difficulty_asc') {
    ordered = [...pool].sort((a, b) =>
      (DIFF_ORDER[a.dificuldade] - DIFF_ORDER[b.dificuldade]) ||
      (freq[b.assunto] - freq[a.assunto]) ||
      (b.ano - a.ano)
    );
  } else if (config.strategy === 'topic_blocks') {
    ordered = [...pool].sort((a, b) =>
      (freq[b.assunto] - freq[a.assunto]) ||
      a.assunto.localeCompare(b.assunto) ||
      (DIFF_ORDER[a.dificuldade] - DIFF_ORDER[b.dificuldade]) ||
      (b.ano - a.ano)
    );
  } else if (config.strategy === 'recent_first') {
    ordered = [...pool].sort((a, b) =>
      (b.ano - a.ano) ||
      (a.numero - b.numero)
    );
  } else {
    // 'medicina_tri': Interleave CN, MT, CH, LC every day, prioritizing high-incidence topics
    // and progressing Fácil -> Médio -> Difícil inside each topic!
    const areaOrder = ['CN', 'MT', 'CH', 'LC'];
    const queues = {};
    for (const a of areaOrder) {
      queues[a] = pool
        .filter(q => q.area === a)
        .sort((x, y) =>
          (freq[y.assunto] - freq[x.assunto]) ||
          x.assunto.localeCompare(y.assunto) ||
          (DIFF_ORDER[x.dificuldade] - DIFF_ORDER[y.dificuldade]) ||
          (y.ano - x.ano)
        );
    }
    // Round-robin interleave so every study day gets a balanced Medicina mix across all 4 areas
    let remaining = true;
    while (remaining) {
      remaining = false;
      for (const a of areaOrder) {
        if (queues[a].length > 0) {
          ordered.push(queues[a].shift());
          remaining = true;
        }
      }
    }
  }

  const planDays = [];
  const total = ordered.length;
  let cursor = 0;

  if (mode === 'progressive') {
    const targetPerDay = Math.max(20, Math.min(150, parseInt(config.targetPerDay, 10) || 90));
    const sizes = computeProgressiveDaySizes(
      total,
      config.startPerDay ?? 22,
      targetPerDay,
      config.rampStyle || 'fit_pool_weekly',
      config.weeklyStep ?? 10
    );
    for (let d = 0; d < sizes.length; d++) {
      const count = sizes[d];
      const slice = ordered.slice(cursor, cursor + count);
      cursor += count;
      if (slice.length > 0) {
        planDays.push({
          dayNumber: d + 1,
          questionIds: slice.map(q => q.id),
          phaseLabel: getRampPhaseLabel(slice.length, targetPerDay, d)
        });
      }
    }
  } else {
    // Classic fixed-days equal distribution
    const base = Math.floor(total / days);
    const extra = total % days;
    for (let d = 0; d < days; d++) {
      const count = base + (d < extra ? 1 : 0);
      const slice = ordered.slice(cursor, cursor + count);
      cursor += count;
      if (slice.length > 0) {
        planDays.push({
          dayNumber: d + 1,
          questionIds: slice.map(q => q.id),
          phaseLabel: null
        });
      }
    }
  }

  return planDays;
}

function getCurrentPlanDayIndex() {
  if (!STATE.planDays.length) return 0;
  for (let i = 0; i < STATE.planDays.length; i++) {
    const day = STATE.planDays[i];
    const done = day.questionIds.filter(id => STATE.user.answers[id]).length;
    if (done < day.questionIds.length) return i;
  }
  return STATE.planDays.length - 1;
}

// ---------------- Navigation ----------------

function switchView(viewName) {
  if (viewName !== 'solver' && STATE.timer.running) {
    pauseQuestionTimer();
  }
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add('active');
  const navBtn = document.querySelector(`.nav-tab[data-view="${viewName}"]`);
  if (navBtn) navBtn.classList.add('active');

  if (viewName === 'dashboard') renderDashboard();
  if (viewName === 'planner') renderPlanner();
  if (viewName === 'summaries') renderSummariesView();
  if (viewName === 'reviews') renderReviewsView();
  if (viewName === 'topics') renderTopicsAnalytics();
  if (viewName === 'performance') renderPerformance();
  if (viewName === 'essays') renderEssays();
  if (viewName === 'solver') renderCurrentQuestion();
  if (viewName === 'simulados') renderSimuladosView();
}

// ---------------- Dashboard ----------------

function formatDayMonthBR(isoDate = todayStr()) {
  const [, m, d] = String(isoDate).split('-');
  return `${d}/${m}`;
}

function getTodayGoalInfo() {
  const curIdx = getCurrentPlanDayIndex();
  const nextDay = STATE.planDays[curIdx] || { dayNumber: 1, questionIds: [] };
  const prevDay = curIdx > 0 ? STATE.planDays[curIdx - 1] : null;
  const log = getTodayLog();
  const todayAnswered = log.answered || 0;
  const todayCorrect = log.correct || 0;

  // Target for today's calendar date: if user already hit at least the previous completed day's load today, use that as today's goal; otherwise nextDay's load
  const nextTarget = nextDay.questionIds.length || (STATE.user.planConfig.startPerDay || 22);
  const prevTarget = prevDay?.questionIds.length || nextTarget;
  const completedDaysCount = STATE.planDays.filter(d => d.questionIds.length > 0 && d.questionIds.every(id => STATE.user.answers[id])).length;
  const allPlanDone = STATE.planDays.length > 0 && completedDaysCount >= STATE.planDays.length;

  const todayTarget = (curIdx > 0 && todayAnswered >= prevTarget) ? prevTarget : nextTarget;
  const goalMet = allPlanDone || (todayTarget > 0 && todayAnswered >= todayTarget);
  const extraToday = goalMet ? Math.max(0, todayAnswered - todayTarget) : 0;
  const displayPct = todayTarget ? Math.min(100, Math.round((todayAnswered / todayTarget) * 100)) : 0;

  return {
    dateBR: formatDayMonthBR(todayStr()),
    curIdx,
    nextDay,
    prevDay,
    todayAnswered,
    todayCorrect,
    todayTarget,
    goalMet,
    extraToday,
    displayPct,
    completedDaysCount,
    allPlanDone
  };
}

function startBonusExtraSession(count = 10) {
  const info = getTodayGoalInfo();
  const nextDaySet = new Set(info.nextDay?.questionIds || []);
  const pool = getPoolForLang(STATE.user.planConfig.yearsScope, STATE.user.planConfig.excludeAnnulled);

  // Pick unanswered questions from OUTSIDE tomorrow's nextDay first, prioritizing weaker topics!
  const topicErrRate = {};
  for (const q of pool) {
    const a = STATE.user.answers[q.id];
    if (!a || q.anulada) continue;
    if (!topicErrRate[q.assunto]) topicErrRate[q.assunto] = { w: 0, t: 0 };
    topicErrRate[q.assunto].t++;
    if (!a.correct) topicErrRate[q.assunto].w++;
  }

  const unansweredOutside = pool.filter(q => !STATE.user.answers[q.id] && !nextDaySet.has(q.id));
  const candidates = unansweredOutside.length >= count
    ? unansweredOutside
    : pool.filter(q => !STATE.user.answers[q.id]);

  if (!candidates.length) {
    showToast('🎉 Acervo zerado!', 'Você já respondeu todas as questões do plano! Que tal revisar seus erros ou fazer um Simulado?', 'success');
    return;
  }

  candidates.sort((a, b) => {
    const ra = topicErrRate[a.assunto] ? (topicErrRate[a.assunto].w / topicErrRate[a.assunto].t) : 0.25;
    const rb = topicErrRate[b.assunto] ? (topicErrRate[b.assunto].w / topicErrRate[b.assunto].t) : 0.25;
    return (rb - ra) || ((STATE.topicFrequency[b.assunto] || 0) - (STATE.topicFrequency[a.assunto] || 0)) || (b.ano - a.ano);
  });

  const picked = candidates.slice(0, count).map(q => q.id);
  STATE.session = {
    label: `⚡ Treino Extra de ${info.dateBR} (+${picked.length} Bônus)`,
    questionIds: picked,
    index: 0,
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop',
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: null
  };
  switchView('solver');
  showToast('⚡ Treino Extra iniciado!', `+${picked.length} questões bônus para hoje (${info.dateBR}) sem mexer no Dia ${info.nextDay.dayNumber} de amanhã!`, 'info');
}

function renderDashboard() {
  const pool = getPoolForLang(STATE.user.planConfig.yearsScope, STATE.user.planConfig.excludeAnnulled);
  const allLangPool = getPoolForLang('all', false);
  const info = getTodayGoalInfo();
  const curIdx = info.curIdx;
  const todayPlan = info.nextDay;
  const todayTotal = info.todayTarget;

  let totalAnswered = 0, totalCorrect = 0, totalWrong = 0;
  for (const q of allLangPool) {
    const ans = STATE.user.answers[q.id];
    if (ans && !q.anulada) {
      totalAnswered++;
      if (ans.correct) totalCorrect++;
      else totalWrong++;
    }
  }

  const accPct = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : null;
  const covPct = pool.length ? Math.round((pool.filter(q => STATE.user.answers[q.id]).length / pool.length) * 100) : 0;

  const cfg = STATE.user.planConfig;
  const isProg = cfg.mode !== 'fixed';
  const startQ = STATE.planDays[0]?.questionIds.length || cfg.startPerDay || 22;
  const peakQ = STATE.planDays[STATE.planDays.length - 1]?.questionIds.length || cfg.targetPerDay || 90;

  const heroBanner = document.querySelector('.hero-banner');
  const heroKicker = document.getElementById('hero-kicker');
  const startBtn = document.getElementById('btn-start-today');
  const advBtn = document.getElementById('btn-advance-next-day');
  const todayBar = document.getElementById('stat-today-bar');

  if (heroBanner) heroBanner.classList.toggle('goal-met', info.goalMet);

  if (info.goalMet) {
    if (heroKicker) heroKicker.textContent = `✅ META DE HOJE (${info.dateBR}) CUMPRIDA · RUMO À MEDICINA`;
    document.getElementById('hero-greeting').textContent = info.extraToday > 0
      ? `🎉 Meta do dia ${info.dateBR} cumprida! (+${info.extraToday} extras hoje)`
      : `🎉 Meta do dia ${info.dateBR} cumprida!`;
    document.getElementById('hero-subtitle').textContent = info.allPlanDone
      ? `Parabéns! Você fechou 100% do plano atual (${info.todayAnswered} questões feitas hoje). Hora de treinar Simulados Oficiais ou revisar erros!`
      : `Você já resolveu ${info.todayAnswered} questões hoje (${info.dateBR})! O Dia ${todayPlan.dayNumber} (${todayPlan.questionIds.length} questões) fica reservado para amanhã — se quiser continuar estudando hoje sem misturar com amanhã, faça um Treino Extra abaixo:`;
    startBtn.textContent = `⚡ Fazer +10 Questões Extras Hoje (${info.dateBR})`;
    if (advBtn) {
      advBtn.classList.toggle('hidden', info.allPlanDone);
      advBtn.textContent = `⏩ Adiantar Dia ${todayPlan.dayNumber} agora`;
    }
    document.getElementById('stat-today-label').textContent = `Meta de Hoje (${info.dateBR})`;
    document.getElementById('stat-today-progress').textContent = `${info.todayAnswered} / ${todayTotal} ${info.extraToday > 0 ? '🔥' : '✅'}`;
    document.getElementById('stat-today-sub').textContent = info.extraToday > 0 ? `+${info.extraToday} extras hoje` : 'Meta cumprida!';
    if (todayBar) { todayBar.style.width = '100%'; todayBar.classList.add('is-done'); }
    document.getElementById('stat-plan-day').textContent = `${info.completedDaysCount} dias feitos`;
    document.getElementById('stat-plan-days-total').textContent = info.allPlanDone
      ? `100% do plano (${STATE.planDays.length}d)`
      : `Amanhã: Dia ${todayPlan.dayNumber} de ${STATE.planDays.length}`;
  } else {
    if (heroKicker) heroKicker.textContent = `MISSÃO DE HOJE (${info.dateBR}) · RUMO À MEDICINA`;
    document.getElementById('hero-greeting').textContent =
      `Missão de Hoje (${info.dateBR}) — Dia ${todayPlan.dayNumber}: ${todayTotal} questões`;
    document.getElementById('hero-subtitle').textContent = isProg
      ? `Rampa de Resistência (${startQ} → ${peakQ} questões/dia em ${STATE.planDays.length} dias) · Hoje: ${todayTotal} questões · Idioma: ${STATE.user.lang === 'ingles' ? 'Inglês' : 'Espanhol'}.`
      : `Plano de ${STATE.planDays.length} dias (${todayTotal} questões/dia) · Língua Estrangeira: ${STATE.user.lang === 'ingles' ? 'Inglês' : 'Espanhol'} · Cobertura 100% dos assuntos do ENEM.`;
    startBtn.textContent = info.todayAnswered > 0 ? `▶ Continuar Missão de Hoje (${info.todayAnswered}/${todayTotal})` : '▶ Começar Missão de Hoje';
    if (advBtn) advBtn.classList.add('hidden');
    document.getElementById('stat-today-label').textContent = `Meta de Hoje (${info.dateBR})`;
    document.getElementById('stat-today-progress').textContent = `${info.todayAnswered} / ${todayTotal}`;
    document.getElementById('stat-today-sub').textContent = `Faltam ${Math.max(0, todayTotal - info.todayAnswered)} hoje`;
    if (todayBar) { todayBar.style.width = `${info.displayPct}%`; todayBar.classList.remove('is-done'); }
    document.getElementById('stat-plan-day').textContent = `Dia ${todayPlan.dayNumber}`;
    document.getElementById('stat-plan-days-total').textContent = `de ${STATE.planDays.length} dias`;
  }

  document.getElementById('hero-wrong-count').textContent = totalWrong;
  document.getElementById('stat-overall-acc').textContent = accPct === null ? '—' : `${accPct}%`;
  document.getElementById('stat-overall-counts').textContent = `${totalCorrect} acertos · ${totalWrong} erros`;
  document.getElementById('stat-coverage').textContent = `${covPct}%`;
  document.getElementById('stat-coverage-sub').textContent = `${pool.filter(q => STATE.user.answers[q.id]).length} / ${pool.length} questões`;

  // Progressive Resistance Banner on Dashboard
  const rampBanner = document.getElementById('dashboard-ramp-banner');
  if (rampBanner) {
    if (isProg && STATE.planDays.length > 0) {
      const targetPeak = cfg.targetPerDay || 90;
      const activeDayObj = info.goalMet && info.prevDay ? info.prevDay : todayPlan;
      const activeLoad = Math.max(activeDayObj.questionIds.length, info.todayAnswered);
      const resistPct = Math.min(100, Math.round((activeLoad / targetPeak) * 100));
      let nextJump = null;
      for (let i = curIdx; i < STATE.planDays.length; i++) {
        if (STATE.planDays[i].questionIds.length > activeDayObj.questionIds.length) {
          nextJump = { day: STATE.planDays[i].dayNumber, count: STATE.planDays[i].questionIds.length };
          break;
        }
      }
      rampBanner.classList.remove('hidden');
      rampBanner.innerHTML = `
        <div style="flex:1;min-width:240px">
          <div class="flex-row gap-8" style="flex-wrap:wrap">
            <span class="badge badge-facil">📈 Treino de Resistência ENEM (${startQ} → ${targetPeak} q/dia)</span>
            ${activeDayObj.phaseLabel ? `<span class="day-phase-tag">${activeDayObj.phaseLabel}</span>` : ''}
          </div>
          <p class="muted mt-6" style="font-size:0.84rem">
            ${info.goalMet
              ? `Hoje (${info.dateBR}) você já fez <strong>${info.todayAnswered} questões</strong> (${resistPct}% do volume de 1 dia real do ENEM).`
              : `Meta do <strong>Dia ${todayPlan.dayNumber}</strong>: <strong>${todayTotal} questões</strong> (${resistPct}% do volume de 1 dia real do ENEM).`}
            ${nextJump
              ? ` Próximo aumento de carga no <strong>Dia ${nextJump.day} (${nextJump.count} questões/dia)</strong>.`
              : ` 🏆 Você atingiu a carga máxima de <strong>${activeDayObj.questionIds.length} questões/dia</strong> — pronto para novas provas e simulados completos!`}
          </p>
        </div>
        <div style="min-width:210px">
          <div class="flex-row" style="justify-content:space-between;font-size:0.78rem;font-weight:700;margin-bottom:4px">
            <span>Resistência atual</span>
            <span>${activeLoad} / ${targetPeak} q/dia</span>
          </div>
          <div class="bar-track"><div class="bar-fill success" style="width:${resistPct}%"></div></div>
          <div class="mt-6" style="text-align:right">
            <button type="button" class="link-btn" data-goto="planner" onclick="switchView('planner')">Ajustar rampa de resistência →</button>
          </div>
        </div>
      `;
    } else {
      rampBanner.classList.add('hidden');
    }
  }

  // Update SRS Badge & Dashboard Quick Banner
  updateNavReviewBadge();
  updateGamifyTopbar();
  renderDashboardHabitWidgets();
  const dueTopics = getDueSrsTopics();
  const enrolledCount = Object.keys(STATE.user.srs.items).length;
  const srsBanner = document.getElementById('dashboard-srs-banner');
  if (dueTopics.length > 0) {
    const previewNames = dueTopics.slice(0, 3).map(d => d.assunto).join(' · ') + (dueTopics.length > 3 ? ` +${dueTopics.length - 3}` : '');
    srsBanner.className = 'srs-dashboard-banner card mb-20';
    srsBanner.innerHTML = `
      <div>
        <strong>🔁 Você tem ${dueTopics.length} ${dueTopics.length === 1 ? 'revisão programada' : 'revisões programadas'} para hoje!</strong>
        <div class="muted mt-10">${previewNames}</div>
      </div>
      <div class="flex-row gap-8">
        <button class="btn btn-sm btn-primary" onclick="switchView('reviews')">Abrir Fila de Revisões →</button>
      </div>
    `;
  } else if (enrolledCount > 0) {
    const nextUp = getAllSrsEntries().filter(e => e.daysDiff > 0).sort((a, b) => a.daysDiff - b.daysDiff)[0];
    srsBanner.className = 'srs-dashboard-banner all-good card mb-20';
    srsBanner.innerHTML = `
      <div>
        <strong>✅ Todas as revisões periódicas de hoje estão em dia!</strong>
        <div class="muted">${enrolledCount} assuntos ativos no seu ciclo de repetição espaçada${nextUp ? ` · Próxima revisão: <strong>${nextUp.assunto}</strong> em ${nextUp.daysDiff} dia(s) (${formatDateBR(nextUp.item.nextReview)})` : ''}.</div>
      </div>
      <div class="flex-row gap-8">
        <button class="btn btn-sm btn-secondary" onclick="switchView('summaries')">📚 Estudar Novo Resumo</button>
        <button class="btn btn-sm btn-secondary" onclick="switchView('reviews')">Ver Cronograma</button>
      </div>
    `;
  } else {
    srsBanner.className = 'srs-dashboard-banner all-good card mb-20';
    srsBanner.innerHTML = `
      <div>
        <strong>📚 Novo: Resumos de Alto Rendimento + Revisões Periódicas (1d → 7d → 15d → 30d → 60d → 90d)</strong>
        <div class="muted">Leia os resumos das matérias ou resolva questões para ativar automaticamente seu ciclo contra a Curva do Esquecimento!</div>
      </div>
      <div class="flex-row gap-8">
        <button class="btn btn-sm btn-primary" onclick="switchView('summaries')">📚 Abrir Resumos</button>
        <button class="btn btn-sm btn-secondary" onclick="switchView('reviews')">🔁 Configurar Revisões</button>
      </div>
    `;
  }

  // Area Cards
  const areaWrap = document.getElementById('dashboard-area-cards');
  areaWrap.innerHTML = ['CN', 'MT', 'CH', 'LC'].map(code => {
    const qs = allLangPool.filter(q => q.area === code && !q.anulada);
    let hits = 0, errs = 0;
    for (const q of qs) {
      const a = STATE.user.answers[q.id];
      if (a) a.correct ? hits++ : errs++;
    }
    const done = hits + errs;
    const acc = done ? Math.round((hits / done) * 100) : null;
    const meta = AREA_META[code];
    return `
      <div class="area-card area-${code}">
        <div class="area-card-top">
          <div>
            <span class="badge badge-${code}">${code}</span>
            <div class="area-card-name mt-10">${meta.name}</div>
            <div class="muted">${meta.weightNote}</div>
          </div>
          <div class="area-card-acc" style="color:${meta.color}">${acc === null ? '—' : acc + '%'}</div>
        </div>
        <div>
          <div class="hbar-head">
            <span class="muted">${done} / ${qs.length} respondidas</span>
            <span class="muted">✅ ${hits} · ❌ ${errs}</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${acc || 0}%; background:${meta.color}"></div>
          </div>
        </div>
        <button class="btn btn-sm btn-secondary" onclick="startFilteredSession({ area: '${code}' }, 'Treino de ${meta.name}')">
          Treinar ${code} →
        </button>
      </div>
    `;
  }).join('');

  // TRI Difficulty Panel
  const triEl = document.getElementById('dashboard-tri-panel');
  const diffStats = ['Fácil', 'Médio', 'Difícil'].map(d => {
    const qs = allLangPool.filter(q => q.dificuldade === d && !q.anulada);
    let hits = 0, errs = 0;
    for (const q of qs) {
      const a = STATE.user.answers[q.id];
      if (a) a.correct ? hits++ : errs++;
    }
    const done = hits + errs;
    const acc = done ? Math.round((hits / done) * 100) : null;
    return { d, total: qs.length, done, hits, errs, acc };
  });

  const easyStat = diffStats[0];
  let triMsg = `<div class="tri-alert">💡 <strong>Dica TRI Medicina:</strong> Comece respondendo sua missão diária para ativar o diagnóstico TRI de coerência pedagógica.</div>`;
  if (easyStat.done >= 5) {
    if (easyStat.acc < 85) {
      triMsg = `<div class="tri-alert">⚠️ <strong>Alerta TRI:</strong> Seu acerto em questões <strong>Fáceis</strong> está em <strong>${easyStat.acc}%</strong> (meta Medicina: ≥ 85%). Errar fáceis derruba muito a nota na TRI!</div>`;
    } else {
      triMsg = `<div class="tri-alert good">✅ <strong>Base TRI sólida!</strong> Excelente acerto de <strong>${easyStat.acc}%</strong> nas questões Fáceis — padrão competitivo para Medicina!</div>`;
    }
  }

  triEl.innerHTML = diffStats.map(s => {
    const cls = s.d === 'Fácil' ? 'success' : s.d === 'Médio' ? 'warning' : 'danger';
    return `
      <div class="hbar-row">
        <div class="hbar-head">
          <span class="hbar-title">${s.d} <span class="muted">(${s.total} no acervo)</span></span>
          <span class="hbar-val">${s.acc === null ? 'Sem respostas' : `${s.acc}% (${s.hits}/${s.done})`}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${cls}" style="width:${s.acc || 0}%"></div></div>
      </div>
    `;
  }).join('') + triMsg;

  // Top 8 Topics
  const topTopicsEl = document.getElementById('dashboard-top-topics');
  const topicList = Object.entries(STATE.topicFrequency)
    .map(([assunto, count]) => {
      const sample = allLangPool.find(q => q.assunto === assunto);
      return { assunto, count, area: sample?.area || 'CN', disciplina: sample?.disciplina || '' };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const maxC = topicList[0]?.count || 1;

  topTopicsEl.innerHTML = topicList.map(t => `
    <div class="hbar-row" style="cursor:pointer" onclick="startFilteredSession({ assunto: '${escapeAttr(t.assunto)}' }, '${escapeAttr(t.assunto)}')">
      <div class="hbar-head">
        <span class="hbar-title"><span class="badge badge-${t.area}">${t.area}</span> ${t.assunto}</span>
        <span class="hbar-val">${t.count} questões</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round((t.count / maxC) * 100)}%; background:${AREA_META[t.area].color}"></div></div>
    </div>
  `).join('');

  // Weak Spots & Urgent Revisions (Powered by Accuracy × Response Time Diagnostics)
  const weakEl = document.getElementById('dashboard-weak-spots');
  const diagList = computeTopicDiagnostics(allLangPool)
    .filter(t => t.done > 0 && (t.urgency >= 35 || t.errs > 0 || t.slowCorrect > 0))
    .sort((a, b) => (b.urgency - a.urgency) || (b.incidence - a.incidence))
    .slice(0, 6);

  if (!diagList.length) {
    weakEl.innerHTML = `<p class="muted">Nenhum ponto de atenção detectado ainda. Use o botão <strong>▶ Iniciar Questão</strong> para cronometrar suas resoluções — o app cruzará automaticamente seu <strong>acerto × tempo</strong> para apontar exatamente o que você precisa revisar!</p>`;
  } else {
    weakEl.innerHTML = `<div class="days-grid">` + diagList.map(w => `
      <div class="wrong-item">
        <div class="wrong-item-info">
          <div class="flex-row gap-8">
            <span class="badge badge-${w.area}">${w.area} · ${w.disciplina}</span>
            <span class="urgency-pill urgency-${w.urgencyTier}">${w.diagnosisLabel}</span>
          </div>
          <strong>${w.assunto}</strong>
          <span class="muted">Acerto: <strong>${w.acc}%</strong> (${w.hits}/${w.done}) · Tempo médio: <strong>${w.avgTimeSec !== null ? formatDurationText(w.avgTimeSec) : '—'}</strong> · Urgência: <strong>${w.urgency}/100</strong></span>
          <span class="muted" style="font-size:0.78rem">${w.diagnosisDetail}</span>
        </div>
        <div class="flex-row gap-8">
          <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(w.assunto)}')">📚 Resumo</button>
          <button class="btn btn-xs btn-primary" onclick="startReviewMiniSession('${escapeAttr(w.assunto)}', 5)">Revisar (5q)</button>
        </div>
      </div>
    `).join('') + `</div>`;
  }
}

// ---------------- Planner View ----------------

function getSelectedPlanModeUI() {
  return document.getElementById('btn-plan-mode-fixed')?.classList.contains('btn-primary') ? 'fixed' : 'progressive';
}

function setPlanModeUI(mode) {
  const isProg = mode !== 'fixed';
  const btnProg = document.getElementById('btn-plan-mode-progressive');
  const btnFix = document.getElementById('btn-plan-mode-fixed');
  const boxProg = document.getElementById('plan-progressive-box');
  const boxFix = document.getElementById('plan-fixed-box');
  if (btnProg && btnFix) {
    btnProg.classList.toggle('btn-primary', isProg);
    btnProg.classList.toggle('btn-secondary', !isProg);
    btnFix.classList.toggle('btn-primary', !isProg);
    btnFix.classList.toggle('btn-secondary', isProg);
  }
  if (boxProg) boxProg.classList.toggle('hidden', !isProg);
  if (boxFix) boxFix.classList.toggle('hidden', isProg);
}

function formatEstTimeShort(qCount) {
  const mins = qCount * 3;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return hrs > 0 ? `${hrs}h${String(rem).padStart(2, '0')}` : `${rem}m`;
}

function updatePlanPreview() {
  const mode = getSelectedPlanModeUI();
  const yearsScope = document.getElementById('plan-years-scope').value;
  const excludeAnnulled = document.getElementById('plan-exclude-annulled').checked;
  const pool = getPoolForLang(yearsScope, excludeAnnulled);
  const uniqueTopics = new Set(pool.map(q => q.assunto)).size;
  const totalTopicsAll = new Set(getPoolForLang('all', false).map(q => q.assunto)).size;
  const chartWrap = document.getElementById('plan-ramp-chart-wrap');

  document.getElementById('preview-topics-count').textContent = `${uniqueTopics} / ${totalTopicsAll} (${Math.round((uniqueTopics / Math.max(1, totalTopicsAll)) * 100)}%)`;

  if (mode === 'progressive') {
    const startPerDay = Math.max(5, Math.min(85, parseInt(document.getElementById('plan-start-per-day').value, 10) || 22));
    const targetPerDay = Math.max(startPerDay, Math.min(120, parseInt(document.getElementById('plan-target-per-day').value, 10) || 90));
    const rampStyle = document.getElementById('plan-ramp-style').value;
    const weeklyStep = Math.max(2, Math.min(30, parseInt(document.getElementById('plan-weekly-step').value, 10) || 10));

    document.getElementById('plan-weekly-step-row').classList.toggle('hidden', rampStyle !== 'custom_weekly_step');
    document.querySelectorAll('.ramp-step-chip').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.step, 10) === weeklyStep);
    });

    const sizes = computeProgressiveDaySizes(pool.length, startPerDay, targetPerDay, rampStyle, weeklyStep);
    const firstQ = sizes[0] || startPerDay;
    const lastQ = sizes[sizes.length - 1] || targetPerDay;
    const maxQ = sizes.length ? Math.max(...sizes) : targetPerDay;

    document.getElementById('preview-total-q').textContent = `${pool.length.toLocaleString('pt-BR')} q · ${sizes.length} dias`;
    document.getElementById('preview-per-day-label').textContent = 'Evolução Diária (Rampa)';
    document.getElementById('preview-per-day').textContent = `${firstQ} → ${maxQ} questões/dia`;
    document.getElementById('preview-time-day').textContent = `~${formatEstTimeShort(firstQ)} → ${formatEstTimeShort(maxQ)}`;

    const futureNote = document.getElementById('plan-future-note');
    if (futureNote) {
      if (maxQ < targetPerDay) {
        const weeksToTarget = Math.ceil((targetPerDay - startPerDay) / weeklyStep) + 1;
        futureNote.innerHTML = `🐢 <strong>Subida gradual (+${weeklyStep}/sem):</strong> com as ${pool.length.toLocaleString('pt-BR')} questões atuais você evolui de <strong>${firstQ} até ${maxQ} q/dia</strong> em ${sizes.length} dias. Quando adicionar mais provas no futuro, a rampa continua subindo até bater <strong>${targetPerDay} questões/dia</strong> (na Semana ${weeksToTarget})!`;
      } else {
        futureNote.innerHTML = `🚀 <strong>Meta de ${targetPerDay} q/dia alcançada no banco atual!</strong> Você vai de <strong>${firstQ} → ${maxQ} questões/dia</strong> em <strong>${sizes.length} dias (${Math.ceil(sizes.length / 7)} semanas)</strong>. Cada nova prova completa (+180 q) que você adicionar no futuro vira +${Math.max(1, Math.round(180 / targetPerDay))} dias no ritmo máximo de ${targetPerDay}/dia!`;
      }
    }

    // Weekly resistance curve bar chart
    if (chartWrap && sizes.length) {
      const weeks = [];
      for (let i = 0; i < sizes.length; i += 7) {
        const chunk = sizes.slice(i, i + 7);
        const avgW = Math.round(chunk.reduce((a, b) => a + b, 0) / chunk.length);
        weeks.push({ num: Math.floor(i / 7) + 1, avg: avgW, days: chunk.length });
      }
      const scaleMax = Math.max(targetPerDay, maxQ, 1);
      chartWrap.classList.remove('hidden');
      chartWrap.innerHTML = `
        <div class="flex-row" style="justify-content:space-between;font-size:0.78rem;font-weight:700">
          <span>📊 Curva de Resistência por Semana (questões/dia)</span>
          <span style="color:var(--success)">Alvo ENEM: ${targetPerDay}/dia</span>
        </div>
        <div class="ramp-chart-bars">
          ${weeks.map(w => {
            const h = Math.max(12, Math.round((w.avg / scaleMax) * 100));
            const isPeak = w.avg >= targetPerDay * 0.95;
            return `
              <div class="ramp-bar-col" title="Semana ${w.num} (${w.days} dias): ~${w.avg} questões/dia">
                <div class="ramp-bar-val">${w.avg}</div>
                <div class="ramp-bar ${isPeak ? 'is-peak' : ''}" style="height:${h}%"></div>
                <div class="ramp-bar-lbl">S${w.num}</div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }
  } else {
    const days = Math.max(7, Math.min(730, parseInt(document.getElementById('plan-days-num').value, 10) || 90));
    const perDay = Math.ceil(pool.length / days);
    document.getElementById('plan-days-display').textContent = `${days} dias`;
    document.getElementById('preview-total-q').textContent = `${pool.length.toLocaleString('pt-BR')} q · ${days} dias`;
    document.getElementById('preview-per-day-label').textContent = 'Meta Diária Fixa';
    document.getElementById('preview-per-day').textContent = `${perDay} questões/dia`;
    document.getElementById('preview-time-day').textContent = `~${formatEstTimeShort(perDay)}`;
    if (chartWrap) chartWrap.classList.add('hidden');

    document.querySelectorAll('.plan-days-chip').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.days, 10) === days);
    });
  }
}

function renderPlanner() {
  const cfg = STATE.user.planConfig;
  setPlanModeUI(cfg.mode === 'fixed' ? 'fixed' : 'progressive');
  document.getElementById('plan-start-per-day').value = cfg.startPerDay ?? 22;
  document.getElementById('plan-target-per-day').value = cfg.targetPerDay ?? 90;
  document.getElementById('plan-ramp-style').value = cfg.rampStyle || 'fit_pool_weekly';
  document.getElementById('plan-weekly-step').value = cfg.weeklyStep ?? 10;
  document.getElementById('plan-days-range').value = Math.min(365, Math.max(15, cfg.days || 90));
  document.getElementById('plan-days-num').value = cfg.days || 90;
  document.getElementById('plan-years-scope').value = cfg.yearsScope;
  document.getElementById('plan-strategy').value = cfg.strategy;
  document.getElementById('plan-exclude-annulled').checked = cfg.excludeAnnulled;
  updatePlanPreview();

  const info = getTodayGoalInfo();
  const curIdx = info.curIdx;
  const filterStatus = document.getElementById('planner-filter-status').value;
  const completedDays = info.completedDaysCount;

  const todayBanner = document.getElementById('planner-today-banner');
  if (todayBanner) {
    if (info.goalMet) {
      todayBanner.classList.remove('hidden');
      todayBanner.innerHTML = `
        <div>
          <span class="badge badge-facil">✅ Meta do dia ${info.dateBR} cumprida (${info.todayAnswered} questões feitas hoje)!</span>
          <p class="muted mt-6" style="font-size:0.84rem">
            ${info.allPlanDone
              ? 'Você concluiu 100% do plano atual!'
              : `O <strong>Dia ${info.nextDay.dayNumber}</strong> fica reservado para <strong>amanhã</strong>. Quer treinar mais ainda hoje (${info.dateBR}) sem mexer no Dia ${info.nextDay.dayNumber}?`}
          </p>
        </div>
        <div class="flex-row gap-8" style="flex-wrap:wrap">
          <button type="button" class="btn btn-sm btn-primary" onclick="startBonusExtraSession(10)">⚡ +10 Questões Extras Hoje</button>
          ${!info.allPlanDone ? `<button type="button" class="btn btn-sm btn-secondary" onclick="openPlanDay(${curIdx})">⏩ Adiantar Dia ${info.nextDay.dayNumber}</button>` : ''}
        </div>
      `;
    } else {
      todayBanner.classList.add('hidden');
    }
  }

  document.getElementById('planner-summary-badge').textContent =
    `${completedDays} de ${STATE.planDays.length} dias concluídos`;

  const grid = document.getElementById('planner-days-grid');
  const html = [];

  for (let i = 0; i < STATE.planDays.length; i++) {
    const day = STATE.planDays[i];
    const done = day.questionIds.filter(id => STATE.user.answers[id]).length;
    const total = day.questionIds.length;
    const isComplete = done >= total && total > 0;
    const isNextPending = i === curIdx && !isComplete;
    const isTodayActive = isNextPending && !info.goalMet;

    if (filterStatus === 'pending' && isComplete) continue;
    if (filterStatus === 'done' && !isComplete) continue;

    const areaCounts = { CN: 0, MT: 0, CH: 0, LC: 0 };
    const topicsSet = new Set();
    for (const id of day.questionIds) {
      const q = getQuestionById(id);
      if (q) {
        areaCounts[q.area]++;
        topicsSet.add(q.assunto);
      }
    }
    const topicsPreview = [...topicsSet].slice(0, 3).join(', ') + (topicsSet.size > 3 ? ` +${topicsSet.size - 3}` : '');
    const pct = total ? Math.round((done / total) * 100) : 0;

    html.push(`
      <div class="day-card ${isTodayActive ? 'today' : ''} ${isComplete ? 'completed' : ''}" id="plan-day-card-${day.dayNumber}">
        <div class="day-card-head">
          <span class="day-num">Dia ${day.dayNumber} ${isTodayActive ? '⭐ Hoje' : (isNextPending && info.goalMet ? '📅 Amanhã' : '')}</span>
          <span class="badge ${isComplete ? 'badge-facil' : isTodayActive ? 'badge-primary' : 'badge-info'}">
            ${isComplete ? `✅ ${total}/${total}` : `${done}/${total} (${pct}%)`}
          </span>
        </div>
        ${day.phaseLabel ? `<div style="margin-bottom:4px"><span class="day-phase-tag">${day.phaseLabel}</span></div>` : ''}
        <div class="day-areas-row">
          ${Object.entries(areaCounts).filter(([, c]) => c > 0).map(([a, c]) => `<span class="badge badge-${a}">${a}: ${c}</span>`).join('')}
        </div>
        <div class="day-topics-list">${topicsPreview}</div>
        <div class="bar-track"><div class="bar-fill ${isComplete ? 'success' : 'primary'}" style="width:${pct}%"></div></div>
        <button class="btn btn-sm ${isTodayActive ? 'btn-primary' : 'btn-secondary'}" onclick="openPlanDay(${i})">
          ${isComplete ? 'Revisar Dia ' + day.dayNumber : (isNextPending && info.goalMet) ? 'Adiantar Dia ' + day.dayNumber : done > 0 ? 'Continuar Dia ' + day.dayNumber : 'Resolver Dia ' + day.dayNumber} →
        </button>
      </div>
    `);
  }

  grid.innerHTML = html.length ? html.join('') : `<p class="muted">Nenhum dia encontrado neste filtro.</p>`;
}

function openPlanDay(dayIndex) {
  const day = STATE.planDays[dayIndex];
  if (!day) return;
  // Jump to first unanswered in that day if any
  let startIdx = day.questionIds.findIndex(id => !STATE.user.answers[id]);
  if (startIdx < 0) startIdx = 0;

  STATE.session = {
    label: `Missão do Dia ${day.dayNumber}`,
    questionIds: [...day.questionIds],
    index: startIdx,
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop',
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: null
  };
  switchView('solver');
}

// ---------------- Solver & Official PDF Renderer ----------------

function startFilteredSession(overrides = {}, label = 'Treino Personalizado') {
  // Sync filter UI with overrides
  document.getElementById('flt-area').value = overrides.area || 'all';
  populateFilterDisciplines();
  document.getElementById('flt-disciplina').value = overrides.disciplina || 'all';
  populateFilterTopics();
  document.getElementById('flt-assunto').value = overrides.assunto || 'all';
  document.getElementById('flt-dificuldade').value = overrides.dificuldade || 'all';
  document.getElementById('flt-ano').value = overrides.ano || 'all';
  document.getElementById('flt-status').value = overrides.status || 'all';
  document.getElementById('flt-search').value = overrides.search || '';
  if (overrides.sort) document.getElementById('flt-sort').value = overrides.sort;

  applyFiltersAndStart(label);
}

function getFilteredQuestions() {
  const area = document.getElementById('flt-area').value;
  const disc = document.getElementById('flt-disciplina').value;
  const assunto = document.getElementById('flt-assunto').value;
  const diff = document.getElementById('flt-dificuldade').value;
  const ano = document.getElementById('flt-ano').value;
  const status = document.getElementById('flt-status').value;
  const search = document.getElementById('flt-search').value.trim().toLowerCase();
  const sort = document.getElementById('flt-sort').value;

  let list = getPoolForLang('all', false).filter(q => {
    if (area !== 'all' && q.area !== area) return false;
    if (disc !== 'all' && q.disciplina !== disc) return false;
    if (assunto !== 'all' && q.assunto !== assunto) return false;
    if (diff !== 'all' && q.dificuldade !== diff) return false;
    if (ano !== 'all' && String(q.ano) !== ano) return false;

    const ans = STATE.user.answers[q.id];
    if (status === 'unanswered' && ans) return false;
    if (status === 'wrong' && (!ans || ans.correct || q.anulada)) return false;
    if (status === 'correct' && (!ans || !ans.correct)) return false;
    if (status === 'bookmarked' && !STATE.user.bookmarks[q.id]) return false;
    const note = STATE.user.notes[q.id];
    if (status === 'has_doubt' && (!note || !note.text?.trim() || note.resolved)) return false;
    if (status === 'has_note' && (!note || !note.text?.trim())) return false;
    if (status === 'annulled' && !q.anulada) return false;

    if (search) {
      const hay = `${q.titulo} ${q.assunto} ${q.disciplina} ${q.explicacao} ${q.ano} q${q.numero}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (sort === 'difficulty_asc') {
    list.sort((a, b) => (DIFF_ORDER[a.dificuldade] - DIFF_ORDER[b.dificuldade]) || (b.ano - a.ano) || (a.numero - b.numero));
  } else if (sort === 'difficulty_desc') {
    list.sort((a, b) => (DIFF_ORDER[b.dificuldade] - DIFF_ORDER[a.dificuldade]) || (b.ano - a.ano) || (a.numero - b.numero));
  } else if (sort === 'year_desc') {
    list.sort((a, b) => (b.ano - a.ano) || (a.numero - b.numero));
  } else if (sort === 'year_asc') {
    list.sort((a, b) => (a.ano - b.ano) || (a.numero - b.numero));
  } else if (sort === 'topic_freq') {
    list.sort((a, b) => ((STATE.topicFrequency[b.assunto] || 0) - (STATE.topicFrequency[a.assunto] || 0)) || (DIFF_ORDER[a.dificuldade] - DIFF_ORDER[b.dificuldade]));
  }
  return list;
}

function applyFiltersAndStart(customLabel = null) {
  const list = getFilteredQuestions();
  document.getElementById('flt-result-count').textContent = `${list.length} questões encontradas`;
  if (!list.length) {
    alert('Nenhuma questão encontrada com esses filtros. Tente ampliar a seleção.');
    return;
  }
  STATE.session = {
    label: customLabel || `Banco Filtrado (${list.length}q)`,
    questionIds: list.map(q => q.id),
    index: 0,
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop',
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: null
  };
  document.getElementById('solver-filter-panel').classList.add('hidden');
  switchView('solver');
}

function renderCurrentQuestion() {
  if (!STATE.session.questionIds.length) {
    openPlanDay(getCurrentPlanDayIndex());
    return;
  }
  const qId = STATE.session.questionIds[STATE.session.index];
  const q = getQuestionById(qId);
  if (!q) return;

  const ans = STATE.user.answers[q.id] || null;
  const isNewQuestion = STATE.session.lastRenderedQId !== q.id;
  STATE.session.lastRenderedQId = q.id;
  STATE.session.selectedOpt = ans ? ans.chosen : null;

  // Explanation starts HIDDEN by default when opening a question (unless autoReveal is ON and already answered)
  if (isNewQuestion) {
    STATE.session.expVisible = Boolean(STATE.user.autoReveal && ans);
    resetTimerForQuestion(q, ans);
  } else {
    updateTimerUI(q, ans);
  }
  if (STATE.session.pdfMode === 'base' && !q.texto_base_page) {
    STATE.session.pdfMode = 'crop';
  }

  // Toolbar
  document.getElementById('solver-session-badge').textContent = STATE.session.label;
  document.getElementById('solver-counter').textContent =
    `Questão ${STATE.session.index + 1} de ${STATE.session.questionIds.length}`;
  document.getElementById('btn-prev-q').disabled = STATE.session.index <= 0;
  document.getElementById('btn-next-q').disabled = STATE.session.index >= STATE.session.questionIds.length - 1;
  updateSolverComboBadge();

  // Review Completion Bar (when inside a Spaced Repetition mini-session)
  renderSolverReviewBar();

  // Progress Strip (render up to 60 around current index for crisp performance)
  const strip = document.getElementById('solver-progress-strip');
  const total = STATE.session.questionIds.length;
  const winStart = Math.max(0, STATE.session.index - 25);
  const winEnd = Math.min(total, winStart + 50);
  const dots = [];
  for (let i = winStart; i < winEnd; i++) {
    const id = STATE.session.questionIds[i];
    const item = getQuestionById(id);
    const a = STATE.user.answers[id];
    let cls = 'q-dot';
    if (i === STATE.session.index) cls += ' current';
    if (item?.anulada) cls += ' annulled';
    else if (a) cls += a.correct ? ' correct' : ' wrong';
    const nItem = STATE.user.notes[id];
    if (nItem && nItem.text?.trim() && !nItem.resolved) cls += ' has-doubt';
    dots.push(`<button class="${cls}" onclick="jumpToSessionIndex(${i})" title="ENEM ${item?.ano} Q${item?.numero}${nItem?.text?.trim() ? ' · 📝 Dúvida anotada' : ''}">${i + 1}</button>`);
  }
  strip.innerHTML = dots.join('');

  // Metadata badges
  const blind = STATE.user.blindMode && !ans;
  const diffCls = q.dificuldade === 'Fácil' ? 'badge-facil' : q.dificuldade === 'Médio' ? 'badge-medio' : 'badge-dificil';
  const langTag = q.lingua ? ` (${q.lingua === 'ingles' ? 'Inglês' : 'Espanhol'})` : '';
  document.getElementById('q-meta-badges').innerHTML = `
    <span class="badge badge-primary">ENEM ${q.ano} · Q${q.numero}${langTag}</span>
    <span class="badge badge-${q.area}">${q.area} · ${q.disciplina}</span>
    ${blind ? '<span class="badge badge-info">Modo Simulado</span>' : `
      <span class="badge ${diffCls}">${q.dificuldade}</span>
      <span class="badge badge-info">${q.assunto}</span>
    `}
    ${q.anulada ? '<span class="badge badge-anulada">⚠️ Anulada pelo INEP</span>' : ''}
  `;

  document.getElementById('q-title-strip').innerHTML = blind
    ? `<span>${q.caderno} · Página ${q.page}</span><span>Responda para liberar assunto e dificuldade</span>`
    : `<span>${q.titulo}</span><span class="muted">${q.caderno} · Pág. ${q.page}</span>`;

  // Bookmark & PDF tools
  const bmBtn = document.getElementById('btn-bookmark-q');
  const isBm = Boolean(STATE.user.bookmarks[q.id]);
  bmBtn.classList.toggle('active', isBm);
  bmBtn.textContent = isBm ? '🔖 Salva' : '🔖 Salvar';

  const baseBtn = document.getElementById('btn-pdf-base');
  if (q.texto_base_page) {
    baseBtn.classList.remove('hidden');
    baseBtn.textContent = `📖 Texto-Base (Pág. ${q.texto_base_page})`;
    baseBtn.classList.toggle('active', STATE.session.pdfMode === 'base');
  } else {
    baseBtn.classList.add('hidden');
  }

  document.getElementById('btn-pdf-crop').classList.toggle('active', STATE.session.pdfMode === 'crop');
  document.getElementById('btn-pdf-full').classList.toggle('active', STATE.session.pdfMode === 'full');
  document.getElementById('btn-open-pdf-tab').href = `./pdfs/${encodeURIComponent(q.arquivo_pdf)}#page=${q.page}`;

  // Answer Options UI
  renderAnswerBar(q, ans);

  // Right-side Explanation Panel & Doubt/Notes Scratchpad
  renderExplanationPanel(q);
  renderQuestionNoteBox(q);

  // Render PDF Canvas
  renderQuestionPdf(q);
}

function renderAnswerBar(q, ans) {
  const btns = document.querySelectorAll('#answer-options .opt-btn');
  const confirmBtn = document.getElementById('btn-confirm-answer');
  const clearBtn = document.getElementById('btn-clear-answer');
  const feedback = document.getElementById('answer-feedback');

  btns.forEach(btn => {
    const opt = btn.dataset.opt;
    btn.className = 'opt-btn';
    btn.disabled = q.anulada || Boolean(ans);

    if (ans) {
      if (opt === q.gabarito) btn.classList.add('correct');
      if (opt === ans.chosen && opt !== q.gabarito) btn.classList.add('wrong');
    } else if (STATE.session.selectedOpt === opt) {
      btn.classList.add('selected');
    }
  });

  if (q.anulada) {
    confirmBtn.classList.add('hidden');
    clearBtn.classList.add('hidden');
    feedback.className = 'answer-feedback annulled';
    feedback.textContent = '⚠️ Esta questão foi oficialmente anulada pelo INEP. Você pode habilitar a explicação ao lado para entender o motivo e o raciocínio do problema.';
  } else if (ans) {
    confirmBtn.classList.add('hidden');
    clearBtn.classList.remove('hidden');
    const diag = classifyAnswerPerformance(q, ans);
    const timePart = ans.timeSec != null ? ` em ${formatDurationText(ans.timeSec)}` : '';
    feedback.className = `answer-feedback ${ans.correct ? 'correct' : 'wrong'}`;
    if (ans.correct) {
      feedback.textContent = `✅ Correto${timePart}! Você marcou ${ans.chosen} (Gabarito: ${q.gabarito}) · ${diag.feedbackNote}`;
    } else {
      feedback.textContent = `❌ Errou${timePart} (marcou ${ans.chosen}, gabarito ${q.gabarito}) · ${diag.feedbackNote}`;
    }
  } else {
    confirmBtn.classList.remove('hidden');
    confirmBtn.disabled = !STATE.session.selectedOpt;
    clearBtn.classList.add('hidden');
    feedback.className = 'answer-feedback hidden';
  }

  renderStudySuggestionBox(q, ans);
}

// ---------------- Post-Answer Study Suggestion Engine ----------------

function normalizeMatchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function materialPdfUrl(pasta, arquivo, page = null) {
  const base = `./materiais/${encodeURIComponent(pasta)}/${encodeURIComponent(arquivo)}`;
  return page && page > 1 ? `${base}#page=${page}` : base;
}

function getMedListForDiscipline(disciplina) {
  const lists = STATE.materiais?.questoes_sugeridas_med || [];
  if (!lists.length || !disciplina) return null;
  const target = normalizeMatchText(disciplina);
  return lists.find(l => normalizeMatchText(l.disciplina) === target) || null;
}

function findBestStudyReferences(q) {
  const s = STATE.resumos?.[q.assunto] || null;
  const medList = getMedListForDiscipline(q.disciplina);
  const rawText = `${q.titulo || ''} ${q.explicacao || ''} ${q.assunto || ''}`;
  const hay = normalizeMatchText(rawText);
  const hayTokens = new Set(hay.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4));

  const scoreKeywords = (keywords, title, body) => {
    let score = 0;
    for (const kw of (keywords || [])) {
      const nkw = normalizeMatchText(kw).trim();
      if (!nkw || nkw.length < 2) continue;
      if (hay.includes(nkw)) {
        score += nkw.includes(' ') ? 8 : (nkw.length >= 6 ? 5 : 3);
      }
    }
    const titleWords = normalizeMatchText(title || '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4);
    for (const tw of titleWords) {
      if (hayTokens.has(tw)) score += 2;
    }
    if (body) {
      const bodyNorm = normalizeMatchText(body);
      let overlap = 0;
      for (const tok of hayTokens) {
        if (tok.length >= 5 && bodyNorm.includes(tok)) overlap++;
      }
      score += Math.min(overlap, 5);
    }
    return score;
  };

  // Match directly against the REAL PDF-analyzed Resumos Aprofundados chapters & sections
  let topDeepMatches = [];
  if (STATE.deepChaptersList && STATE.deepChaptersList.length) {
    const discNorm = normalizeMatchText(q.disciplina);
    const sameDisc = STATE.deepChaptersList.filter(c => normalizeMatchText(c.disciplina) === discNorm);
    const scoredCaps = sameDisc.map(cap => {
      const topicBonus = cap.assunto_enem === q.assunto ? 10 : 0;
      const capScore = topicBonus + scoreKeywords(cap.palavras_chave, cap.titulo, cap.visao_geral);
      let bestSec = null;
      let bestSecScore = -1;
      for (const sec of (cap.secoes || [])) {
        const sc = scoreKeywords(sec.palavras_chave, sec.titulo, `${sec.resumo || ''} ${(sec.pontos_chave || []).join(' ')}`);
        if (sc > bestSecScore) {
          bestSecScore = sc;
          bestSec = sec;
        }
      }
      return { cap, sec: bestSec, totalScore: capScore + Math.max(0, bestSecScore), secScore: bestSecScore };
    }).sort((a, b) => (b.totalScore - a.totalScore) || (a.cap.ordem - b.cap.ordem));

    topDeepMatches = scoredCaps.filter(x => x.totalScore > 0).slice(0, 2);
    if (!topDeepMatches.length && scoredCaps.length) topDeepMatches = scoredCaps.slice(0, 1);
  }

  // Fallback PDFs if discipline has no chapter PDFs (e.g., Espanhol -> Lista MED)
  let topPdfs = [];
  if (topDeepMatches.length) {
    topPdfs = topDeepMatches.map(m => ({
      cap: {
        titulo: `Cap. ${m.cap.ordem} — ${m.cap.titulo}`,
        pasta: m.cap.pasta,
        arquivo: m.cap.arquivo,
        pagina: m.sec?.pagina || 1,
        secTitulo: m.sec?.titulo || ''
      }
    }));
  } else if (s && Array.isArray(s.capitulos_pdf) && s.capitulos_pdf.length) {
    topPdfs = s.capitulos_pdf.slice(0, 1).map(cap => ({ cap }));
  }

  return { summary: s, topDeepMatches, topPdfs, medList };
}

function renderStudySuggestionBox(q, ans) {
  const box = document.getElementById('q-study-suggestion');
  if (!box) return;

  if (!ans && !q.anulada) {
    box.className = 'study-suggestion hidden';
    box.innerHTML = '';
    return;
  }

  const refs = findBestStudyReferences(q);
  if (!refs.summary && !refs.topDeepMatches.length && !refs.topPdfs.length && !refs.medList) {
    box.className = 'study-suggestion hidden';
    box.innerHTML = '';
    return;
  }

  let variantClass = 'is-correct';
  let heading = '📚 Sugestão de Estudo — Onde aprofundar ou revisar este conteúdo:';
  if (q.anulada) {
    variantClass = '';
    heading = '📚 Onde estudar este assunto no seu material:';
  } else if (!ans.correct) {
    variantClass = 'is-wrong';
    heading = '🎯 Sugestão de Estudo — Revise exatamente aqui para corrigir essa lacuna:';
  } else {
    const diag = classifyAnswerPerformance(q, ans);
    if (diag.code === 'slow_correct') {
      variantClass = 'is-slow';
      heading = '⚡ Sugestão de Estudo — Revise este conteúdo para ganhar mais velocidade:';
    }
  }

  const cards = [];

  // 1. Primary: Resumo Aprofundado (baseado no PDF do cursinho)
  if (refs.topDeepMatches.length) {
    const m = refs.topDeepMatches[0];
    const secLabel = m.sec ? `${m.sec.titulo} (pág. ${m.sec.pagina || 1})` : `Capítulo completo`;
    cards.push(`
      <button type="button" class="study-sug-item is-deep" onclick="openDeepChapterModal('${escapeAttr(m.cap.id)}', '${escapeAttr(m.sec?.id || '')}')">
        <span class="study-sug-kicker">📘 Resumo Aprofundado (do seu PDF)</span>
        <span class="study-sug-main">Cap. ${m.cap.ordem} — ${escapeHtml(m.cap.titulo)}</span>
        <span class="study-sug-sub">Ir direto na seção: <strong>${escapeHtml(secLabel)}</strong></span>
      </button>
    `);
  }

  // 2. Concise Summary (Resumo Rápido ENEM)
  if (refs.summary) {
    cards.push(`
      <button type="button" class="study-sug-item" onclick="openSummaryModal('${escapeAttr(q.assunto)}')">
        <span class="study-sug-kicker">📖 Resumo Rápido (Síntese ENEM)</span>
        <span class="study-sug-main">${escapeHtml(q.assunto)}</span>
        <span class="study-sug-sub">Conceitos-chave, fórmulas e pegadinhas de ${escapeHtml(q.disciplina)}</span>
      </button>
    `);
  }

  // 3. Direct PDF link (opening straight to exact page!)
  if (refs.topPdfs.length) {
    const cap = refs.topPdfs[0].cap;
    const url = materialPdfUrl(cap.pasta, cap.arquivo, cap.pagina || null);
    const pgLabel = cap.pagina && cap.pagina > 1 ? ` · pág. ${cap.pagina}` : '';
    cards.push(`
      <a class="study-sug-item is-pdf" href="${url}" target="_blank" rel="noopener">
        <span class="study-sug-kicker">📄 Apostila Original (PDF${pgLabel})</span>
        <span class="study-sug-main">${escapeHtml(cap.titulo || cap.arquivo)}</span>
        <span class="study-sug-sub">Abrir ${escapeHtml(cap.arquivo)}${pgLabel} ↗</span>
      </a>
    `);
  }

  // 4. MED Suggested Questions List
  if (refs.medList) {
    const medUrl = materialPdfUrl(refs.medList.pasta, refs.medList.arquivo);
    cards.push(`
      <a class="study-sug-item is-med" href="${medUrl}" target="_blank" rel="noopener">
        <span class="study-sug-kicker">🩺 Questões Sugeridas MED</span>
        <span class="study-sug-main">Lista MED de ${escapeHtml(refs.medList.disciplina)}</span>
        <span class="study-sug-sub">Cadernos selecionados pelos professores ↗</span>
      </a>
    `);
  }

  const firstDeep = refs.topDeepMatches[0];
  box.className = `study-suggestion ${variantClass}`;
  box.innerHTML = `
    <div class="study-sug-head">
      <div class="study-sug-title">${heading}</div>
      <div class="flex-row gap-8">
        ${firstDeep ? `<button type="button" class="btn btn-xs btn-primary" onclick="openDeepChapterInTab('${escapeAttr(firstDeep.cap.id)}', '${escapeAttr(firstDeep.sec?.id || '')}')">Abrir Resumo Aprofundado →</button>` : ''}
        ${refs.summary ? `<button type="button" class="btn btn-xs btn-secondary" onclick="openSummaryInTab('${escapeAttr(q.assunto)}')">Abrir Resumo Rápido →</button>` : ''}
      </div>
    </div>
    <div class="study-sug-grid">${cards.join('')}</div>
  `;
}

function cleanAltExplanationPrefix(txt) {
  if (!txt) return '';
  const stripped = String(txt).replace(/^(?:alternativa\s+[A-E]\s*[:—–-]?\s*)?(?:correta|incorreta|anulada)\s*[:—–-]\s*/i, '').trim();
  if (!stripped) return String(txt).trim();
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function renderAlternativesAnalysisHtml(q, userChosenOpt) {
  const altMap = STATE.altExps && q ? STATE.altExps[q.id] : null;
  if (!altMap || typeof altMap !== 'object') return '';

  const letters = ['A', 'B', 'C', 'D', 'E'];
  const correctLetter = q.anulada ? null : q.gabarito;
  const chosen = userChosenOpt && letters.includes(userChosenOpt) ? userChosenOpt : null;
  const isWrongPick = Boolean(chosen && !q.anulada && chosen !== correctLetter);

  let html = '';
  if (isWrongPick && altMap[chosen]) {
    html += `
      <div class="exp-alt-wrong-callout">
        <div class="exp-alt-wrong-title">❌ Por que a alternativa ${chosen} (que você marcou) está incorreta:</div>
        <div class="exp-alt-wrong-body">${escapeHtml(cleanAltExplanationPrefix(altMap[chosen]))}</div>
      </div>
    `;
  }

  const rowsHtml = letters.map(letter => {
    const txt = altMap[letter];
    if (!txt) return '';
    let itemCls = 'is-distractor';
    let statusLabel = '✕ Incorreta';
    if (q.anulada) {
      itemCls = 'is-annulled';
      statusLabel = chosen === letter ? '⚠️ Anulada (Sua marcação)' : '⚠️ Questão Anulada';
    } else if (letter === correctLetter) {
      itemCls = 'is-correct';
      statusLabel = chosen === letter ? '✅ Correta · Sua resposta' : '✅ Correta (Gabarito)';
    } else if (letter === chosen) {
      itemCls = 'is-user-wrong';
      statusLabel = '❌ Sua resposta · Incorreta';
    }
    return `
      <div class="exp-alt-item ${itemCls}">
        <span class="exp-alt-letter">${letter}</span>
        <div class="exp-alt-content">
          <div class="exp-alt-status">${statusLabel}</div>
          <div class="exp-alt-desc">${escapeHtml(cleanAltExplanationPrefix(txt))}</div>
        </div>
      </div>
    `;
  }).join('');

  if (!rowsHtml) return '';

  html += `
    <div class="exp-label">Análise de Cada Alternativa (A–E)</div>
    <div class="exp-alt-list">${rowsHtml}</div>
  `;
  return html;
}

function renderExplanationPanel(q) {
  const hiddenEl = document.getElementById('exp-hidden-state');
  const visEl = document.getElementById('exp-visible-state');
  const toggleBtn = document.getElementById('btn-toggle-explanation');

  if (!STATE.session.expVisible) {
    hiddenEl.classList.remove('hidden');
    visEl.classList.add('hidden');
    toggleBtn.textContent = '👁️ Mostrar Resolução';
    toggleBtn.classList.remove('btn-secondary');
    toggleBtn.classList.add('btn-primary');
    return;
  }

  hiddenEl.classList.add('hidden');
  visEl.classList.remove('hidden');
  toggleBtn.textContent = '🙈 Ocultar Resolução';
  toggleBtn.classList.remove('btn-primary');
  toggleBtn.classList.add('btn-secondary');

  const gabBox = document.getElementById('exp-gabarito-box');
  if (q.anulada) {
    gabBox.className = 'exp-gabarito-box annulled';
    gabBox.textContent = '⚠️ Questão Anulada Oficialmente pelo INEP';
  } else {
    gabBox.className = 'exp-gabarito-box';
    gabBox.textContent = `✅ Gabarito Oficial: Alternativa ${q.gabarito}`;
  }

  document.getElementById('exp-titulo').textContent = q.titulo;
  document.getElementById('exp-text').textContent = q.explicacao;

  const altBox = document.getElementById('exp-alternatives-box');
  if (altBox) {
    const chosenOpt = STATE.user.answers[q.id]?.chosen || null;
    const altHtml = renderAlternativesAnalysisHtml(q, chosenOpt);
    if (altHtml) {
      altBox.innerHTML = altHtml;
      altBox.classList.remove('hidden');
    } else {
      altBox.innerHTML = '';
      altBox.classList.add('hidden');
    }
  }

  const diffCls = q.dificuldade === 'Fácil' ? 'badge-facil' : q.dificuldade === 'Médio' ? 'badge-medio' : 'badge-dificil';
  const freq = STATE.topicFrequency[q.assunto] || 0;
  document.getElementById('exp-meta-footer').innerHTML = `
    <span class="badge badge-${q.area}">${q.area} · ${q.disciplina}</span>
    <span class="badge badge-info">${q.assunto}</span>
    <span class="badge ${diffCls}">TRI: ${q.dificuldade}</span>
    <span class="badge badge-primary">Caiu ${freq}x em 2016–2026</span>
  `;

  const expSugEl = document.getElementById('exp-study-suggestion');
  if (expSugEl) {
    const refs = findBestStudyReferences(q);
    const miniLinks = [];
    if (refs.topDeepMatches.length) {
      const m = refs.topDeepMatches[0];
      const secPart = m.sec ? ` → ${m.sec.titulo} (p.${m.sec.pagina || 1})` : '';
      miniLinks.push(`
        <button type="button" class="exp-sug-link" onclick="openDeepChapterModal('${escapeAttr(m.cap.id)}', '${escapeAttr(m.sec?.id || '')}')">
          <span>📘 Resumo Aprofundado (PDF): <strong>Cap. ${m.cap.ordem} ${escapeHtml(m.cap.titulo)}</strong>${escapeHtml(secPart)}</span>
          <span>→</span>
        </button>
      `);
    }
    if (refs.topPdfs.length) {
      const cap = refs.topPdfs[0].cap;
      const pgPart = cap.pagina && cap.pagina > 1 ? ` (pág. ${cap.pagina})` : '';
      miniLinks.push(`
        <a class="exp-sug-link" href="${materialPdfUrl(cap.pasta, cap.arquivo, cap.pagina || null)}" target="_blank" rel="noopener">
          <span>📄 Apostila PDF: <strong>${escapeHtml(cap.titulo || cap.arquivo)}${pgPart}</strong></span>
          <span>↗</span>
        </a>
      `);
    }
    if (refs.medList) {
      miniLinks.push(`
        <a class="exp-sug-link" href="${materialPdfUrl(refs.medList.pasta, refs.medList.arquivo)}" target="_blank" rel="noopener">
          <span>🩺 Caderno de Questões MED — <strong>${escapeHtml(refs.medList.disciplina)}</strong></span>
          <span>↗</span>
        </a>
      `);
    }
    expSugEl.innerHTML = miniLinks.length ? `
      <div class="exp-sug-mini">
        <div class="exp-sug-mini-title">🎯 Onde estudar este tema</div>
        <div class="exp-sug-mini-links">${miniLinks.join('')}</div>
      </div>
    ` : '';
  }
}

const PDF_PROMISE_CACHE = new Map();
const PDF_PAGE_CACHE = new Map(); // key -> { offscreen, viewport, textContent }
const PDF_PAGE_CACHE_MAX = 8;

async function getPdfDoc(filename) {
  if (STATE.pdfCache.has(filename)) return STATE.pdfCache.get(filename);
  if (PDF_PROMISE_CACHE.has(filename)) return PDF_PROMISE_CACHE.get(filename);
  const url = `./pdfs/${encodeURIComponent(filename)}`;
  const p = window.pdfjsLib.getDocument({
    url,
    disableAutoFetch: true,
    disableStream: false,
    rangeChunkSize: 65536
  }).promise.then(doc => {
    STATE.pdfCache.set(filename, doc);
    PDF_PROMISE_CACHE.delete(filename);
    return doc;
  }).catch(err => {
    PDF_PROMISE_CACHE.delete(filename);
    throw err;
  });
  PDF_PROMISE_CACHE.set(filename, p);
  return p;
}

async function getRenderedPdfPage(doc, filename, pageNum, scale) {
  const key = `${filename}|${pageNum}|${scale.toFixed(2)}`;
  if (PDF_PAGE_CACHE.has(key)) {
    const hit = PDF_PAGE_CACHE.get(key);
    // Refresh LRU order
    PDF_PAGE_CACHE.delete(key);
    PDF_PAGE_CACHE.set(key, hit);
    return hit;
  }
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const offscreen = document.createElement('canvas');
  offscreen.width = Math.floor(viewport.width);
  offscreen.height = Math.floor(viewport.height);
  const [textContent] = await Promise.all([
    page.getTextContent().catch(() => ({ items: [] })),
    page.render({ canvasContext: offscreen.getContext('2d'), viewport }).promise
  ]);
  const entry = { offscreen, viewport, textContent };
  PDF_PAGE_CACHE.set(key, entry);
  if (PDF_PAGE_CACHE.size > PDF_PAGE_CACHE_MAX) {
    const oldestKey = PDF_PAGE_CACHE.keys().next().value;
    PDF_PAGE_CACHE.delete(oldestKey);
  }
  return entry;
}

function prefetchQuestionsInBackground(questionList, baseScale) {
  if (typeof window.pdfjsLib === 'undefined' || !Array.isArray(questionList) || !questionList.length) return;
  const run = async () => {
    for (const q of questionList) {
      if (!q || !q.arquivo_pdf || !q.page) continue;
      try {
        const doc = await getPdfDoc(q.arquivo_pdf);
        await getRenderedPdfPage(doc, q.arquivo_pdf, q.page, baseScale);
      } catch (e) {}
    }
  };
  setTimeout(run, 180);
}

function hasDarkInkInRect(canvas, sx, sy, sw, sh) {
  const x0 = Math.max(0, Math.floor(sx));
  const y0 = Math.max(0, Math.floor(sy));
  const w = Math.min(canvas.width - x0, Math.floor(sw));
  const h = Math.min(canvas.height - y0, Math.floor(sh));
  if (w < 8 || h < 8) return false;
  try {
    const data = canvas.getContext('2d').getImageData(x0, y0, w, h).data;
    let darkCount = 0;
    const step = 7;
    for (let y = 0; y < h; y += step) {
      const rowOff = y * w * 4;
      for (let x = 0; x < w; x += step) {
        const idx = rowOff + x * 4;
        if (data[idx] < 215 || data[idx + 1] < 215 || data[idx + 2] < 215) {
          darkCount++;
          if (darkCount >= 18) return true;
        }
      }
    }
  } catch (e) {}
  return false;
}

function trimSliceBottomWhitespace(canvas, sx, sy, sw, sh, minH = 120) {
  const x0 = Math.max(0, Math.floor(sx));
  const y0 = Math.max(0, Math.floor(sy));
  const w = Math.min(canvas.width - x0, Math.floor(sw));
  const h = Math.min(canvas.height - y0, Math.floor(sh));
  if (w < 10 || h <= minH) return h;
  try {
    const data = canvas.getContext('2d').getImageData(x0, y0, w, h).data;
    for (let y = h - 1; y >= minH; y -= 4) {
      const rowOff = y * w * 4;
      for (let x = 8; x < w - 8; x += 6) {
        const idx = rowOff + x * 4;
        if (data[idx] < 225 || data[idx + 1] < 225 || data[idx + 2] < 225) {
          return Math.min(h, y + 22);
        }
      }
    }
  } catch (e) {}
  return h;
}

function isNonQuestionCoverOrBanner(lines) {
  if (!lines || !lines.length) return true;
  const joined = lines.map(l => l.compact).join(' ');
  if (/PROPOSTADEREDA|INSTRU[CÇ][OÕ]ESPARAAREDA|FOLHADERASCUNHO|CART[AÃ]ORESPOSTA/.test(joined)) return true;
  // Filter out pure ENEM section header lines; check if any real question/alternative content remains
  const substantive = lines.filter(l => {
    const c = l.compact;
    if (c.length < 3) return false;
    if (/^(LINGUAGENS|CI[EÊ]NCIAS|MATEM[AÁ]TICA|QUEST[OÕ]ESDE|OP[CÇ][AÃ]O|INGL[EÊ]S|ESPANHOL|ENEM20\d\d|CADERNO|AZUL|AMARELO|BRANCO|ROSA|P[AÁ]GINA)/.test(c)) return false;
    return true;
  });
  return substantive.length === 0;
}

function extractPageQuestionHeaders(textContent, viewport, zoom) {
  const midX = viewport.width * 0.5;
  const rawItems = (textContent.items || []).map(it => {
    const tx = window.pdfjsLib.Util.transform(viewport.transform, it.transform);
    return { str: (it.str || '').trim(), x: tx[4], y: tx[5] };
  }).filter(it => it.str.length > 0);

  const buildSide = (items) => {
    const lines = [];
    for (const it of items) {
      let line = lines.find(l => Math.abs(l.y - it.y) < 9 * zoom);
      if (!line) { line = { y: it.y, parts: [] }; lines.push(line); }
      line.parts.push(it);
    }
    lines.sort((a, b) => a.y - b.y);
    const lineObjs = lines.map(l => {
      l.parts.sort((a, b) => a.x - b.x);
      const compact = l.parts.map(p => p.str).join(' ').replace(/\s+/g, '').toUpperCase();
      return { y: l.y, compact, minX: l.parts[0].x, maxX: l.parts[l.parts.length - 1].x };
    });

    const headers = [];
    const seen = new Set();
    const sameLineRe = /QUEST[AÃ]O0*(\d{1,3})\b/;
    const onlyQRe = /QUEST[AÃ]O$/;
    const onlyNumRe = /^0*(\d{1,3})\b/;

    for (let i = 0; i < lineObjs.length; i++) {
      const lt = lineObjs[i];
      let num = null;
      const m = lt.compact.match(sameLineRe);
      if (m) {
        num = parseInt(m[1], 10);
      } else if (onlyQRe.test(lt.compact) && i + 1 < lineObjs.length) {
        const nxt = lineObjs[i + 1];
        if (nxt.y - lt.y <= 32 * zoom) {
          const m2 = nxt.compact.match(onlyNumRe);
          if (m2) num = parseInt(m2[1], 10);
        }
      }
      if (num !== null && num >= 1 && num <= 180 && !seen.has(num)) {
        seen.add(num);
        headers.push({ num, y: lt.y });
      }
    }
    return { lines: lineObjs, headers };
  };

  const leftSide = buildSide(rawItems.filter(it => it.x < midX - 8));
  const rightSide = buildSide(rawItems.filter(it => it.x >= midX - 24));
  return { leftSide, rightSide, midX };
}

function drawCalculationScratchpad(ctx, width, startY, padHeight) {
  ctx.save();
  ctx.fillStyle = '#fcfcfd';
  ctx.fillRect(0, startY, width, padHeight);

  // Top divider bar
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, startY, width, 2);

  // Subtle notebook grid
  const step = 28;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = step; x < width; x += step) {
    ctx.moveTo(x, startY + 34);
    ctx.lineTo(x, startY + padHeight);
  }
  for (let y = startY + 34 + step; y < startY + padHeight; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Header label
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 14px Inter, Segoe UI, sans-serif';
  ctx.fillText('📐 Espaço para Cálculos & Rascunho (use a caneta do tablet aqui ou em cima da questão)', 14, startY + 22);
  ctx.restore();
}

async function renderSmartQuestionCrop(doc, filename, pageNum, baseScale, q, zoom, targetCanvas, cropEnabled, extraPadHeight = 0) {
  let activePageNum = pageNum;
  let pageData = await getRenderedPdfPage(doc, filename, activePageNum, baseScale);

  // Off-by-1 page auto-recovery if question header is on adjacent page
  if (cropEnabled) {
    const probe = extractPageQuestionHeaders(pageData.textContent, pageData.viewport, zoom);
    const foundHere = probe.leftSide.headers.some(h => h.num === q.numero) || probe.rightSide.headers.some(h => h.num === q.numero);
    if (!foundHere) {
      for (const delta of [1, -1]) {
        const cand = activePageNum + delta;
        if (cand >= 1 && cand <= doc.numPages) {
          try {
            const pCand = await getRenderedPdfPage(doc, filename, cand, baseScale);
            const pr = extractPageQuestionHeaders(pCand.textContent, pCand.viewport, zoom);
            if (pr.leftSide.headers.some(h => h.num === q.numero) || pr.rightSide.headers.some(h => h.num === q.numero)) {
              activePageNum = cand;
              pageData = pCand;
              break;
            }
          } catch (e) {}
        }
      }
    }
  }

  const { offscreen, viewport, textContent } = pageData;
  const W = offscreen.width;
  const H = offscreen.height;
  const headerCut = Math.floor(H * 0.062);
  const footerCut = Math.floor(H * 0.958);
  const leftX = Math.floor(W * 0.022);
  const leftW = Math.floor(W * 0.495);
  const rightX = Math.floor(W * 0.483);
  const rightW = Math.floor(W * 0.495);
  const fullW = Math.floor(W * 0.956);

  // Each slice carries its own source canvas (`src`) so cross-page slices stitch cleanly!
  let slices = [{ src: offscreen, sx: 0, sy: 0, sw: W, sh: H, label: null }];

  if (cropEnabled) {
    let matched = false;
    let isLastQuestionOnPage = false;

    try {
      const { leftSide, rightSide } = extractPageQuestionHeaders(textContent, viewport, zoom);
      const lIdx = leftSide.headers.findIndex(h => h.num === q.numero);
      const rIdx = rightSide.headers.findIndex(h => h.num === q.numero);

      if (rIdx !== -1) {
        const sy = Math.max(headerCut, Math.floor(rightSide.headers[rIdx].y - 34 * zoom));
        const nextR = rightSide.headers[rIdx + 1];
        const rawYEnd = nextR ? Math.min(footerCut, Math.floor(nextR.y - 20 * zoom)) : footerCut;
        if (rawYEnd - sy >= 110) {
          const trimmedH = trimSliceBottomWhitespace(offscreen, rightX, sy, rightW, rawYEnd - sy, 110);
          slices = [{ src: offscreen, sx: rightX, sy, sw: rightW, sh: trimmedH, label: null }];
          matched = true;
          isLastQuestionOnPage = !nextR;
        }
      } else if (lIdx !== -1) {
        const sy = Math.max(headerCut, Math.floor(leftSide.headers[lIdx].y - 34 * zoom));
        const nextL = leftSide.headers[lIdx + 1];
        const leftYEnd = nextL ? Math.min(footerCut, Math.floor(nextL.y - 20 * zoom)) : footerCut;
        const firstR = rightSide.headers[0] || null;
        const hasRightOverlap = rightSide.headers.some(rh => rh.y >= sy - 35 * zoom && rh.y <= leftYEnd - 25 * zoom);

        if (!nextL) {
          const rightTopLimit = firstR ? Math.floor(firstR.y - 20 * zoom) : footerCut;
          const rightTopLines = rightSide.lines.filter(l => l.y >= headerCut + 10 && l.y <= rightTopLimit - 10);
          const rightStartsLow = !firstR || firstR.y > headerCut + 105 * zoom;
          const rightTopHasInk = rightTopLimit - headerCut >= 70 && hasDarkInkInRect(offscreen, rightX + 18, headerCut + 8, rightW - 30, rightTopLimit - headerCut - 14);
          const rightBandHasWideInk = !firstR && hasDarkInkInRect(offscreen, rightX + 24, sy + 12, rightW - 36, leftYEnd - sy - 20);

          if (rightStartsLow && (rightTopLines.length > 0 || rightTopHasInk) && (firstR || (rightTopLines.length > 0 && rightTopLines[0].y < sy - 25 * zoom))) {
            // TRUE WRAP-AROUND: left bottom -> right top
            const leftH = trimSliceBottomWhitespace(offscreen, leftX, sy, leftW, Math.max(120, leftYEnd - sy), 110);
            const rightH = trimSliceBottomWhitespace(offscreen, rightX, headerCut, rightW, Math.max(90, rightTopLimit - headerCut), 80);
            slices = [
              { src: offscreen, sx: leftX, sy, sw: leftW, sh: leftH, label: null },
              { src: offscreen, sx: rightX, sy: headerCut, sw: rightW, sh: rightH, label: '↳ continuação da questão (coluna direita)' }
            ];
            matched = true;
            isLastQuestionOnPage = !firstR;
          } else if (!firstR && (rightTopLines.length > 0 || rightBandHasWideInk)) {
            // Wide diagram/table spanning both columns at same height
            const fullH = trimSliceBottomWhitespace(offscreen, leftX, sy, fullW, Math.max(140, footerCut - sy), 120);
            slices = [{ src: offscreen, sx: leftX, sy, sw: fullW, sh: fullH, label: null }];
            matched = true;
            isLastQuestionOnPage = true;
          } else {
            const leftH = trimSliceBottomWhitespace(offscreen, leftX, sy, leftW, Math.max(120, leftYEnd - sy), 110);
            slices = [{ src: offscreen, sx: leftX, sy, sw: leftW, sh: leftH, label: null }];
            matched = true;
            isLastQuestionOnPage = !firstR;
          }
        } else {
          // Another question exists below in left column — check if THIS question has a wide figure spanning right (pixel scan!)
          const rightHasAnyBelow = rightSide.headers.length > 0;
          const rightBandHasInk = !hasRightOverlap && !rightHasAnyBelow &&
            hasDarkInkInRect(offscreen, rightX + 24, sy + 12, rightW - 36, leftYEnd - sy - 20);
          if (rightBandHasInk) {
            const fullH = trimSliceBottomWhitespace(offscreen, leftX, sy, fullW, Math.max(140, leftYEnd - sy), 120);
            slices = [{ src: offscreen, sx: leftX, sy, sw: fullW, sh: fullH, label: null }];
          } else {
            const leftH = trimSliceBottomWhitespace(offscreen, leftX, sy, leftW, Math.max(120, leftYEnd - sy), 110);
            slices = [{ src: offscreen, sx: leftX, sy, sw: leftW, sh: leftH, label: null }];
          }
          matched = true;
          isLastQuestionOnPage = false;
        }
      }

      // CROSS-PAGE CONTINUATION DETECTION (Page P -> Page P + 1)!
      // If this is the last question on Page P, check if Page P+1 starts with its continuation before the next QUESTÃO!
      if (matched && isLastQuestionOnPage && activePageNum + 1 <= doc.numPages) {
        try {
          const nextPageData = await getRenderedPdfPage(doc, filename, activePageNum + 1, baseScale);
          const nextHdrs = extractPageQuestionHeaders(nextPageData.textContent, nextPageData.viewport, zoom);
          const nW = nextPageData.offscreen.width;
          const nH = nextPageData.offscreen.height;
          const nHead = Math.floor(nH * 0.062);
          const nFoot = Math.floor(nH * 0.958);
          const nLeftX = Math.floor(nW * 0.022);
          const nLeftW = Math.floor(nW * 0.495);

          const firstNextL = nextHdrs.leftSide.headers[0] || null;
          const nextLeftLimit = firstNextL ? Math.floor(firstNextL.y - 20 * zoom) : nFoot;
          const nextLeftStartsLow = !firstNextL || firstNextL.y > nHead + 92 * zoom;

          if (nextLeftStartsLow && nextLeftLimit - nHead >= 75) {
            const topLines = nextHdrs.leftSide.lines.filter(l => l.y >= nHead + 8 && l.y <= nextLeftLimit - 10);
            const isCover = isNonQuestionCoverOrBanner(topLines);
            const hasTopInk = hasDarkInkInRect(nextPageData.offscreen, nLeftX + 16, nHead + 10, nLeftW - 30, nextLeftLimit - nHead - 18);

            if (!isCover && (topLines.length > 0 || hasTopInk)) {
              const contH = trimSliceBottomWhitespace(nextPageData.offscreen, nLeftX, nHead, nLeftW, nextLeftLimit - nHead, 70);
              slices.push({
                src: nextPageData.offscreen,
                sx: nLeftX,
                sy: nHead,
                sw: nLeftW,
                sh: contH,
                label: `↳ continuação na Página ${activePageNum + 1}`
              });
            }
          }
        } catch (nextErr) {}
      }
    } catch (cropErr) {}

    if (!matched) {
      if (q.col === 'left') slices = [{ src: offscreen, sx: leftX, sy: headerCut, sw: leftW, sh: footerCut - headerCut, label: null }];
      else if (q.col === 'right') slices = [{ src: offscreen, sx: rightX, sy: headerCut, sw: rightW, sh: footerCut - headerCut, label: null }];
      else slices = [{ src: offscreen, sx: leftX, sy: headerCut, sw: fullW, sh: footerCut - headerCut, label: null }];
    }
  }

  const sepHeight = 28;
  const outW = Math.max(...slices.map(s => s.sw));
  const contentH = slices.reduce((acc, s, idx) => acc + s.sh + (idx > 0 ? sepHeight : 0), 0);
  const totalH = contentH + (extraPadHeight > 0 ? extraPadHeight : 0);

  targetCanvas.width = outW;
  targetCanvas.height = totalH;
  const ctx = targetCanvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, totalH);

  let curY = 0;
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    if (i > 0) {
      ctx.save();
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(0, curY, outW, sepHeight);
      ctx.strokeStyle = '#94a3b8';
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(10, curY + 1);
      ctx.lineTo(outW - 10, curY + 1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 13px Inter, Segoe UI, sans-serif';
      ctx.fillText(s.label || '↳ continuação da questão', 14, curY + 19);
      ctx.restore();
      curY += sepHeight;
    }
    ctx.drawImage(s.src, s.sx, s.sy, s.sw, s.sh, 0, curY, s.sw, s.sh);
    curY += s.sh;
  }

  if (extraPadHeight > 0) {
    drawCalculationScratchpad(ctx, outW, contentH, extraPadHeight);
  }
}

async function renderQuestionPdf(q) {
  const token = ++STATE.renderToken;
  const statusEl = document.getElementById('pdf-status-msg');
  const canvas = document.getElementById('pdf-canvas');
  const inkCanvas = document.getElementById('pdf-ink-canvas');
  const canvasWrap = document.getElementById('pdf-canvas-wrap');
  const fallbackFrame = document.getElementById('pdf-fallback-frame');

  const pageNum = STATE.session.pdfMode === 'base' && q.texto_base_page ? q.texto_base_page : q.page;
  const pdfUrl = `./pdfs/${encodeURIComponent(q.arquivo_pdf)}#page=${pageNum}`;

  if (typeof window.pdfjsLib === 'undefined') {
    statusEl.classList.add('hidden');
    canvasWrap.classList.add('hidden');
    fallbackFrame.classList.remove('hidden');
    fallbackFrame.src = pdfUrl;
    return;
  }

  // Immediately hide/clear previous question so old question NEVER stays frozen while loading next!
  fallbackFrame.classList.add('hidden');
  canvasWrap.classList.add('hidden');
  if (inkCanvas) inkCanvas.getContext('2d').clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  statusEl.classList.remove('hidden');
  statusEl.textContent = `⏳ Carregando ENEM ${q.ano} · Questão ${q.numero} (Pág. ${pageNum})...`;

  try {
    const baseScale = 1.85 * STATE.session.zoom;
    const doc = await getPdfDoc(q.arquivo_pdf);
    if (token !== STATE.renderToken) return;

    const extraPad = INK_STATE.solver.scratchpad ? Math.round(520 * STATE.session.zoom) : 0;
    await renderSmartQuestionCrop(
      doc, q.arquivo_pdf, pageNum, baseScale, q, STATE.session.zoom, canvas,
      STATE.session.pdfMode === 'crop', extraPad
    );
    if (token !== STATE.renderToken) return;

    statusEl.classList.add('hidden');
    canvasWrap.classList.remove('hidden');
    document.getElementById('pdf-viewer-box').scrollTop = 0;
    syncInkOverlay('solver', q.id);

    // Background prefetch next 2 questions so clicking "Próxima ▶" is instant!
    const upcoming = [];
    for (let offset = 1; offset <= 2; offset++) {
      const nextId = STATE.session.questionIds[STATE.session.index + offset];
      if (nextId) {
        const nextQ = getQuestionById(nextId);
        if (nextQ) upcoming.push(nextQ);
      }
    }
    prefetchQuestionsInBackground(upcoming, baseScale);
  } catch (err) {
    console.warn('PDF.js render failed, falling back to iframe:', err);
    statusEl.classList.add('hidden');
    canvasWrap.classList.add('hidden');
    fallbackFrame.classList.remove('hidden');
    fallbackFrame.src = pdfUrl;
  }
}

function jumpToSessionIndex(idx) {
  if (noteDebounceTimer) saveCurrentQuestionNote(true);
  STATE.session.index = idx;
  renderCurrentQuestion();
}

// ---------------- Topics Analytics View ----------------

function renderTopicsAnalytics() {
  const period = document.getElementById('topics-period').value;
  const area = document.getElementById('topics-area').value;
  const disc = document.getElementById('topics-disciplina').value;

  let pool = getPoolForLang(period, false);
  if (area !== 'all') pool = pool.filter(q => q.area === area);
  if (disc !== 'all') pool = pool.filter(q => q.disciplina === disc);

  const years = [...new Set(pool.map(q => q.ano))].sort((a, b) => a - b);
  const topicMap = {};
  const discMap = {};
  const diffMap = { 'Fácil': 0, 'Médio': 0, 'Difícil': 0 };

  for (const q of pool) {
    diffMap[q.dificuldade] = (diffMap[q.dificuldade] || 0) + 1;
    discMap[q.disciplina] = (discMap[q.disciplina] || { count: 0, area: q.area });
    discMap[q.disciplina].count++;

    if (!topicMap[q.assunto]) {
      topicMap[q.assunto] = {
        assunto: q.assunto, area: q.area, disciplina: q.disciplina,
        count: 0, facil: 0, medio: 0, dificil: 0,
        hits: 0, errs: 0, byYear: {}
      };
    }
    const t = topicMap[q.assunto];
    t.count++;
    if (q.dificuldade === 'Fácil') t.facil++;
    else if (q.dificuldade === 'Médio') t.medio++;
    else t.dificil++;
    t.byYear[q.ano] = (t.byYear[q.ano] || 0) + 1;

    const a = STATE.user.answers[q.id];
    if (a && !q.anulada) a.correct ? t.hits++ : t.errs++;
  }

  const topics = Object.values(topicMap).sort((a, b) => b.count - a.count);
  const top1 = topics[0];

  // KPI strip
  document.getElementById('topics-kpi-strip').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Questões Analisadas</div><div class="kpi-val">${pool.length.toLocaleString('pt-BR')}</div></div>
    <div class="kpi-card"><div class="kpi-label">Edições Cobertas</div><div class="kpi-val">${years.length} anos</div></div>
    <div class="kpi-card"><div class="kpi-label">Assuntos Distintos</div><div class="kpi-val">${topics.length}</div></div>
    <div class="kpi-card"><div class="kpi-label">Assunto #1 do Filtro</div><div class="kpi-val" style="font-size:1.02rem;line-height:1.3">${top1 ? `${top1.assunto} (${top1.count}q)` : '—'}</div></div>
  `;

  // Discipline Chart
  const discList = Object.entries(discMap).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.count - a.count);
  const maxD = discList[0]?.count || 1;
  document.getElementById('topics-disciplina-chart').innerHTML = discList.map(d => `
    <div class="hbar-row" style="cursor:pointer" onclick="startFilteredSession({ disciplina: '${escapeAttr(d.name)}' }, 'Treino: ${escapeAttr(d.name)}')">
      <div class="hbar-head">
        <span class="hbar-title"><span class="badge badge-${d.area}">${d.area}</span> ${d.name}</span>
        <span class="hbar-val">${d.count} (${Math.round((d.count / Math.max(1, pool.length)) * 100)}%)</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round((d.count / maxD) * 100)}%; background:${AREA_META[d.area].color}"></div></div>
    </div>
  `).join('');

  // Difficulty Chart
  document.getElementById('topics-difficulty-chart').innerHTML = ['Fácil', 'Médio', 'Difícil'].map(d => {
    const c = diffMap[d] || 0;
    const pct = pool.length ? Math.round((c / pool.length) * 100) : 0;
    const cls = d === 'Fácil' ? 'success' : d === 'Médio' ? 'warning' : 'danger';
    return `
      <div class="hbar-row" style="cursor:pointer" onclick="startFilteredSession({ area: '${area}', disciplina: '${escapeAttr(disc)}', dificuldade: '${d}' }, 'Questões ${d}')">
        <div class="hbar-head">
          <span class="hbar-title">${d}</span>
          <span class="hbar-val">${c} questões (${pct}%)</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('') + `<p class="muted mt-12">Clique em qualquer barra de disciplina ou dificuldade para abrir um treino focado imediatamente.</p>`;

  // Ranking Table
  const tbody = document.querySelector('#topics-ranking-table tbody');
  tbody.innerHTML = topics.map((t, idx) => {
    const pct = pool.length ? ((t.count / pool.length) * 100).toFixed(1) : '0.0';
    const done = t.hits + t.errs;
    const userAcc = done ? `${Math.round((t.hits / done) * 100)}% (${t.hits}/${done})` : '—';
    return `
      <tr>
        <td><strong>#${idx + 1}</strong></td>
        <td><span class="badge badge-${t.area}">${t.area}</span></td>
        <td>${t.disciplina}</td>
        <td><strong>${t.assunto}</strong></td>
        <td><strong>${t.count}</strong></td>
        <td>${pct}%</td>
        <td>
          <div class="diff-pill-group">
            <span class="badge badge-facil">${t.facil}F</span>
            <span class="badge badge-medio">${t.medio}M</span>
            <span class="badge badge-dificil">${t.dificil}D</span>
          </div>
        </td>
        <td>${userAcc}</td>
        <td>
          <div class="flex-row gap-8">
            <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(t.assunto)}')" title="Ler resumo de alto rendimento">📚 Resumo</button>
            <button class="btn btn-xs btn-primary" onclick="startFilteredSession({ assunto: '${escapeAttr(t.assunto)}' }, '${escapeAttr(t.assunto)}')">Treinar →</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Yearly Heatmap (Top 25)
  const heatWrap = document.getElementById('topics-heatmap-wrap');
  const top25 = topics.slice(0, 25);
  let hHtml = `<table class="data-table"><thead><tr><th>Assunto</th>${years.map(y => `<th style="text-align:center">${y}</th>`).join('')}<th style="text-align:center">Total</th></tr></thead><tbody>`;
  for (const t of top25) {
    hHtml += `<tr><td><span class="badge badge-${t.area}">${t.area}</span> <strong>${t.assunto}</strong></td>`;
    for (const y of years) {
      const v = t.byYear[y] || 0;
      const alpha = v === 0 ? 0 : Math.min(0.85, 0.14 + v * 0.14);
      const bg = v === 0 ? 'transparent' : `rgba(13, 148, 136, ${alpha})`;
      const fg = v >= 4 ? '#fff' : 'inherit';
      hHtml += `<td class="heat-cell" style="background:${bg};color:${fg}">${v || '·'}</td>`;
    }
    hHtml += `<td style="text-align:center"><strong>${t.count}</strong></td></tr>`;
  }
  hHtml += `</tbody></table>`;
  heatWrap.innerHTML = hHtml;
}

// ---------------- Performance View ----------------

function renderPerformance() {
  const pool = getPoolForLang('all', false).filter(q => !q.anulada);
  const areaFilter = document.getElementById('perf-area-filter').value;

  let hits = 0, errs = 0;
  const wrongQs = [];

  for (const q of pool) {
    const a = STATE.user.answers[q.id];
    if (!a) continue;
    if (a.correct) hits++;
    else { errs++; wrongQs.push(q); }
  }
  const done = hits + errs;
  const acc = done ? Math.round((hits / done) * 100) : null;

  document.getElementById('perf-kpi-strip').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Total Respondidas</div><div class="kpi-val">${done}</div></div>
    <div class="kpi-card"><div class="kpi-label">Acertos</div><div class="kpi-val" style="color:var(--success)">${hits}</div></div>
    <div class="kpi-card"><div class="kpi-label">Erros</div><div class="kpi-val" style="color:var(--danger)">${errs}</div></div>
    <div class="kpi-card"><div class="kpi-label">Taxa de Acerto Geral</div><div class="kpi-val" style="color:var(--primary)">${acc === null ? '—' : acc + '%'}</div></div>
  `;

  // Per Area Bars
  document.getElementById('perf-area-bars').innerHTML = ['CN', 'MT', 'CH', 'LC'].map(code => {
    const qs = pool.filter(q => q.area === code);
    let h = 0, e = 0;
    for (const q of qs) {
      const a = STATE.user.answers[q.id];
      if (a) a.correct ? h++ : e++;
    }
    const d = h + e;
    const p = d ? Math.round((h / d) * 100) : 0;
    return `
      <div class="hbar-row">
        <div class="hbar-head">
          <span class="hbar-title"><span class="badge badge-${code}">${code}</span> ${AREA_META[code].name}</span>
          <span class="hbar-val">${d ? `${p}% · ✅ ${h} | ❌ ${e}` : 'Sem respostas'}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${p}%; background:${AREA_META[code].color}"></div></div>
      </div>
    `;
  }).join('');

  // Per Difficulty Bars
  document.getElementById('perf-diff-bars').innerHTML = ['Fácil', 'Médio', 'Difícil'].map(diff => {
    const qs = pool.filter(q => q.dificuldade === diff);
    let h = 0, e = 0;
    for (const q of qs) {
      const a = STATE.user.answers[q.id];
      if (a) a.correct ? h++ : e++;
    }
    const d = h + e;
    const p = d ? Math.round((h / d) * 100) : 0;
    const cls = diff === 'Fácil' ? 'success' : diff === 'Médio' ? 'warning' : 'danger';
    return `
      <div class="hbar-row">
        <div class="hbar-head">
          <span class="hbar-title">${diff}</span>
          <span class="hbar-val">${d ? `${p}% · ✅ ${h} | ❌ ${e}` : 'Sem respostas'}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${cls}" style="width:${p}%"></div></div>
      </div>
    `;
  }).join('');

  // Time & Mastery 4-Quadrant Diagnostic Panel
  renderPerformanceTimePanel(pool);

  // Topics Performance Table (with Time + Diagnostic + Urgency)
  const sortMode = document.getElementById('perf-sort-mode').value;
  let rows = computeTopicDiagnostics(pool);
  if (areaFilter !== 'all') rows = rows.filter(r => r.area === areaFilter);

  rows.sort((a, b) => {
    if (a.done > 0 && b.done === 0) return -1;
    if (b.done > 0 && a.done === 0) return 1;
    if (a.done === 0 && b.done === 0) return b.total - a.total;
    if (sortMode === 'slowest') return ((b.avgTimeSec ?? -1) - (a.avgTimeSec ?? -1)) || (b.urgency - a.urgency);
    if (sortMode === 'acc_asc') return (a.acc - b.acc) || (b.urgency - a.urgency);
    return (b.urgency - a.urgency) || (b.incidence - a.incidence);
  });

  document.querySelector('#perf-topics-table tbody').innerHTML = rows.map(r => {
    const p = r.acc;
    const color = p === null ? 'var(--text-muted)' : p >= 75 ? 'var(--success)' : p >= 50 ? 'var(--warning)' : 'var(--danger)';
    const timeCell = r.avgTimeSec !== null
      ? `<strong>${formatDurationText(r.avgTimeSec)}</strong><div class="muted" style="font-size:0.72rem">${r.timedCount} cron.</div>`
      : '<span class="muted">—</span>';
    const diagCell = r.done > 0
      ? `<span class="urgency-pill urgency-${r.urgencyTier}">${r.diagnosisLabel}</span><div class="muted" style="font-size:0.74rem;margin-top:2px">${r.diagnosisDetail}</div>`
      : '<span class="muted">Sem respostas</span>';
    const urgCell = r.done > 0
      ? `<strong style="color:${r.urgency >= 70 ? 'var(--danger)' : r.urgency >= 45 ? 'var(--warning)' : 'var(--success)'}">${r.urgency}/100</strong>`
      : '—';
    return `
      <tr>
        <td><span class="badge badge-${r.area}">${r.area}</span></td>
        <td><strong>${r.assunto}</strong><div class="muted" style="font-size:0.74rem">${r.disciplina} · ${r.incidence}q no ENEM</div></td>
        <td>${r.done} / ${r.total}</td>
        <td><span style="color:var(--success);font-weight:700">✅ ${r.hits}</span> · <span style="color:var(--danger);font-weight:700">❌ ${r.errs}</span></td>
        <td style="color:${color};font-weight:800">${p === null ? '—' : p + '%'}</td>
        <td>${timeCell}</td>
        <td>${diagCell}</td>
        <td>${urgCell}</td>
        <td>
          <div class="flex-row gap-8">
            <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(r.assunto)}')" title="Abrir Resumo">📚</button>
            <button class="btn btn-xs btn-primary" onclick="startReviewMiniSession('${escapeAttr(r.assunto)}', 5)">Revisar</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Notes / Doubts Notebook
  renderNotesNotebook();

  // Wrong Notebook
  document.getElementById('wrong-notebook-count').textContent = wrongQs.length;
  const wrongWrap = document.getElementById('wrong-notebook-list');
  if (!wrongQs.length) {
    wrongWrap.innerHTML = `<p class="muted">Seu Caderno de Erros está vazio! Todas as questões que você errar serão listadas aqui para revisão estratégica.</p>`;
  } else {
    wrongWrap.innerHTML = wrongQs.map(q => {
      const a = STATE.user.answers[q.id];
      const diag = classifyAnswerPerformance(q, a);
      const diffCls = q.dificuldade === 'Fácil' ? 'badge-facil' : q.dificuldade === 'Médio' ? 'badge-medio' : 'badge-dificil';
      return `
        <div class="wrong-item">
          <div class="wrong-item-info">
            <div class="flex-row gap-8">
              <span class="badge badge-primary">ENEM ${q.ano} · Q${q.numero}</span>
              <span class="badge badge-${q.area}">${q.area} · ${q.disciplina}</span>
              <span class="badge ${diffCls}">${q.dificuldade}</span>
              ${a.timeSec != null ? `<span class="badge ${diag.badgeCls}">⏱️ ${formatDurationText(a.timeSec)} · ${diag.shortLabel}</span>` : ''}
              <span class="muted">Marcou: <strong>${a.chosen}</strong> · Gabarito: <strong>${q.gabarito}</strong></span>
            </div>
            <strong>${q.titulo}</strong>
            <span class="muted">${q.assunto}</span>
          </div>
          <button class="btn btn-xs btn-primary" onclick="openSingleQuestion('${q.id}', 'Caderno de Erros')">Refazer / Ver Explicação →</button>
        </div>
      `;
    }).join('');
  }
}

function openSingleQuestion(qId, label = 'Revisão') {
  const wrongIds = getPoolForLang('all', false)
    .filter(q => STATE.user.answers[q.id] && !STATE.user.answers[q.id].correct && !q.anulada)
    .map(q => q.id);
  const list = wrongIds.includes(qId) ? wrongIds : [qId];
  STATE.session = {
    label,
    questionIds: list,
    index: Math.max(0, list.indexOf(qId)),
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop',
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: null
  };
  switchView('solver');
}

// ---------------- Essays View ----------------

function renderEssays() {
  const cursinhoWrap = document.getElementById('essays-cursinho-wrap');
  const redPdfs = STATE.materiais?.redacao || [];
  if (cursinhoWrap) {
    if (redPdfs.length) {
      cursinhoWrap.classList.remove('hidden');
      cursinhoWrap.innerHTML = `
        <div class="card-header">
          <h3>📘 Apostilas de Redação do seu Cursinho (${redPdfs.length} PDFs)</h3>
          <span class="muted">Estude a estrutura nota 1000 passo a passo antes de treinar os temas oficiais abaixo</span>
        </div>
        <div class="lib-pdf-grid">
          ${redPdfs.map(p => {
            const deepCap = STATE.deepByFileMap?.get(`${p.pasta}/${p.arquivo}`);
            return `
            <div class="lib-pdf-item">
              <a href="${materialPdfUrl(p.pasta, p.arquivo)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;flex:1;min-width:0">
                <div class="lib-pdf-name">${p.ordem ? `${p.ordem}. ` : ''}${escapeHtml(p.titulo)}</div>
                <div class="lib-pdf-meta">${escapeHtml(p.arquivo)} · ${p.tamanho_mb} MB</div>
              </a>
              <div class="lib-pdf-actions">
                ${deepCap ? `<button type="button" class="btn btn-xs btn-secondary" onclick="openDeepChapterModal('${escapeAttr(deepCap.id)}')">📘 Resumo</button>` : ''}
                <a class="badge badge-primary" href="${materialPdfUrl(p.pasta, p.arquivo)}" target="_blank" rel="noopener" style="text-decoration:none">PDF ↗</a>
              </div>
            </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      cursinhoWrap.classList.add('hidden');
    }
  }

  const grid = document.getElementById('essays-grid');
  grid.innerHTML = STATE.redacoes.map(r => `
    <div class="essay-card">
      <div>
        <div class="essay-year">ENEM ${r.ano} · Dia ${r.dia} · Página ${r.page}</div>
        <div class="essay-theme mt-10">“${r.tema}”</div>
      </div>
      <div class="flex-row gap-8">
        <a class="btn btn-sm btn-primary" href="./pdfs/${encodeURIComponent(r.arquivo_pdf)}#page=${r.page}" target="_blank">📄 Abrir Proposta Oficial no PDF</a>
      </div>
    </div>
  `).join('');
}

// ---------------- Filter Dropdown Helpers ----------------

function populateFilterDisciplines() {
  const area = document.getElementById('flt-area').value;
  const sel = document.getElementById('flt-disciplina');
  const discs = [];
  for (const [aCode, aObj] of Object.entries(STATE.taxonomia)) {
    if (area !== 'all' && area !== aCode) continue;
    for (const d of Object.keys(aObj.disciplinas)) {
      if ((d === 'Inglês' && STATE.user.lang !== 'ingles') || (d === 'Espanhol' && STATE.user.lang !== 'espanhol')) continue;
      discs.push(d);
    }
  }
  sel.innerHTML = `<option value="all">Todas as Disciplinas</option>` + discs.map(d => `<option value="${d}">${d}</option>`).join('');
  populateFilterTopics();
}

function populateFilterTopics() {
  const area = document.getElementById('flt-area').value;
  const disc = document.getElementById('flt-disciplina').value;
  const sel = document.getElementById('flt-assunto');
  const topics = [];
  for (const [aCode, aObj] of Object.entries(STATE.taxonomia)) {
    if (area !== 'all' && area !== aCode) continue;
    for (const [dName, tList] of Object.entries(aObj.disciplinas)) {
      if (disc !== 'all' && disc !== dName) continue;
      if ((dName === 'Inglês' && STATE.user.lang !== 'ingles') || (dName === 'Espanhol' && STATE.user.lang !== 'espanhol')) continue;
      topics.push(...tList);
    }
  }
  sel.innerHTML = `<option value="all">Todos os Assuntos</option>` + topics.map(t => `<option value="${t}">${t}</option>`).join('');
}

function populateTopicsViewDisciplines() {
  const area = document.getElementById('topics-area').value;
  const sel = document.getElementById('topics-disciplina');
  const discs = [];
  for (const [aCode, aObj] of Object.entries(STATE.taxonomia)) {
    if (area !== 'all' && area !== aCode) continue;
    for (const d of Object.keys(aObj.disciplinas)) {
      if ((d === 'Inglês' && STATE.user.lang !== 'ingles') || (d === 'Espanhol' && STATE.user.lang !== 'espanhol')) continue;
      discs.push(d);
    }
  }
  sel.innerHTML = `<option value="all">Todas as Disciplinas</option>` + discs.map(d => `<option value="${d}">${d}</option>`).join('');
}

function populateSummaryDisciplines() {
  const area = document.getElementById('sum-area-filter').value;
  const sel = document.getElementById('sum-disc-filter');
  if (!sel || !STATE.taxonomia) return;
  const prevVal = sel.value;
  const discs = [];
  for (const [aCode, aObj] of Object.entries(STATE.taxonomia)) {
    if (area !== 'all' && area !== aCode) continue;
    for (const d of Object.keys(aObj.disciplinas)) {
      if ((d === 'Inglês' && STATE.user.lang !== 'ingles') || (d === 'Espanhol' && STATE.user.lang !== 'espanhol')) continue;
      discs.push(d);
    }
  }
  if (area === 'all' || area === 'RED') {
    discs.push('Redação');
  }
  sel.innerHTML = `<option value="all">Todas as Disciplinas</option>` + discs.map(d => `<option value="${d}">${d}</option>`).join('');
  if (discs.includes(prevVal)) sel.value = prevVal;
}

function escapeAttr(str) {
  return String(str).replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------- Per-Question Doubts & Notes ----------------

let noteDebounceTimer = null;

function countPendingDoubts() {
  const poolIds = new Set(getPoolForLang('all', false).map(q => q.id));
  let cnt = 0;
  for (const [qId, n] of Object.entries(STATE.user.notes || {})) {
    if (poolIds.has(qId) && n && n.text && n.text.trim() && !n.resolved) cnt++;
  }
  return cnt;
}

function renderQuestionNoteBox(q) {
  const input = document.getElementById('q-note-input');
  const chk = document.getElementById('chk-note-resolved');
  const badge = document.getElementById('q-note-badge');
  const clearBtn = document.getElementById('btn-clear-note');
  const statusEl = document.getElementById('q-note-save-status');
  const pendingEl = document.getElementById('q-notes-total-pending');
  if (!input || !q) return;

  const note = STATE.user.notes[q.id] || null;
  const hasText = Boolean(note && note.text && note.text.trim());

  if (input.dataset.qId !== q.id || document.activeElement !== input) {
    input.value = note?.text || '';
    input.dataset.qId = q.id;
  }
  chk.checked = Boolean(note?.resolved);
  chk.disabled = !hasText;
  clearBtn.classList.toggle('hidden', !hasText);
  statusEl.textContent = hasText ? '💾 Salvo automaticamente' : '';
  pendingEl.textContent = countPendingDoubts();

  if (!hasText) {
    badge.className = 'badge hidden';
  } else if (note.resolved) {
    badge.className = 'badge badge-facil';
    badge.textContent = '✅ Tirada';
  } else {
    badge.className = 'badge badge-medio';
    badge.textContent = '🟡 Pendente';
  }
}

function saveCurrentQuestionNote(immediate = false) {
  const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
  if (!q) return;
  const input = document.getElementById('q-note-input');
  const chk = document.getElementById('chk-note-resolved');
  const statusEl = document.getElementById('q-note-save-status');
  const text = input.value;

  const commit = () => {
    if (!text.trim()) {
      delete STATE.user.notes[q.id];
      chk.checked = false;
    } else {
      STATE.user.notes[q.id] = {
        text,
        resolved: Boolean(chk.checked),
        updatedAt: Date.now()
      };
    }
    saveProgress();
    renderQuestionNoteBox(q);
    // Refresh dot badge on strip without re-rendering PDF
    const curDot = document.querySelector('#solver-progress-strip .q-dot.current');
    if (curDot) {
      const n = STATE.user.notes[q.id];
      curDot.classList.toggle('has-doubt', Boolean(n && n.text.trim() && !n.resolved));
    }
  };

  clearTimeout(noteDebounceTimer);
  if (immediate) {
    commit();
  } else {
    statusEl.textContent = 'Digitando...';
    noteDebounceTimer = setTimeout(commit, 350);
  }
}

function toggleNoteResolvedById(qId) {
  const n = STATE.user.notes[qId];
  if (!n) return;
  n.resolved = !n.resolved;
  n.updatedAt = Date.now();
  saveProgress();
  renderNotesNotebook();
}

function deleteNoteById(qId) {
  if (!confirm('Apagar esta anotação de dúvida?')) return;
  delete STATE.user.notes[qId];
  saveProgress();
  renderNotesNotebook();
}

function openQuestionWithDoubt(qId) {
  const pool = getPoolForLang('all', false);
  const doubtIds = pool
    .filter(q => {
      const n = STATE.user.notes[q.id];
      return n && n.text && n.text.trim();
    })
    .map(q => q.id);
  const list = doubtIds.includes(qId) ? doubtIds : [qId];
  STATE.session = {
    label: '📝 Caderno de Dúvidas',
    questionIds: list,
    index: Math.max(0, list.indexOf(qId)),
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop',
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: null
  };
  switchView('solver');
}

function renderNotesNotebook() {
  const filter = document.getElementById('notes-notebook-filter')?.value || 'pending';
  const countEl = document.getElementById('notes-notebook-count');
  const wrap = document.getElementById('notes-notebook-list');
  if (!wrap) return;

  const pool = getPoolForLang('all', false);
  const allNoted = [];
  let pendingTotal = 0;

  for (const q of pool) {
    const n = STATE.user.notes[q.id];
    if (!n || !n.text || !n.text.trim()) continue;
    if (!n.resolved) pendingTotal++;
    allNoted.push({ q, note: n });
  }

  countEl.textContent = pendingTotal;
  const filtered = allNoted
    .filter(item => {
      if (filter === 'pending') return !item.note.resolved;
      if (filter === 'resolved') return item.note.resolved;
      return true;
    })
    .sort((a, b) => (b.note.updatedAt || 0) - (a.note.updatedAt || 0));

  if (!filtered.length) {
    wrap.innerHTML = filter === 'pending' && allNoted.length > 0
      ? `<p class="muted">✅ Nenhuma dúvida pendente! Todas as ${allNoted.length} anotações já foram marcadas como tiradas.</p>`
      : `<p class="muted">Nenhuma dúvida anotada ainda. Ao resolver qualquer questão, use a caixa <strong>📝 Minhas Dúvidas &amp; Anotações</strong> ao lado da questão para registrar palavras desconhecidas ou dúvidas para tirar depois!</p>`;
    return;
  }

  wrap.innerHTML = filtered.map(({ q, note }) => `
    <div class="wrong-item">
      <div class="wrong-item-info" style="flex:1;min-width:260px;">
        <div class="flex-row gap-8">
          <span class="badge badge-primary">ENEM ${q.ano} · Q${q.numero}</span>
          <span class="badge badge-${q.area}">${q.area} · ${q.disciplina}</span>
          <span class="badge ${note.resolved ? 'badge-facil' : 'badge-medio'}">${note.resolved ? '✅ Dúvida Tirada' : '🟡 Dúvida Pendente'}</span>
          <span class="muted">${q.assunto}</span>
        </div>
        <div class="doubt-note-quote ${note.resolved ? 'resolved' : ''}">${escapeHtml(note.text.trim())}</div>
      </div>
      <div class="flex-row gap-8">
        <button class="btn btn-xs ${note.resolved ? 'btn-secondary' : 'btn-success'}" onclick="toggleNoteResolvedById('${q.id}')">
          ${note.resolved ? '↩ Reabrir' : '✅ Marcar Tirada'}
        </button>
        <button class="btn btn-xs btn-primary" onclick="openQuestionWithDoubt('${q.id}')">Abrir Questão →</button>
        <button class="btn btn-xs btn-ghost-danger" onclick="deleteNoteById('${q.id}')" title="Apagar dúvida">🗑️</button>
      </div>
    </div>
  `).join('');
}

// ---------------- Event Wiring ----------------

function bindEvents() {
  // Nav tabs
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.querySelectorAll('[data-goto]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.goto));
  });

  // Language switcher
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      STATE.user.lang = btn.dataset.lang;
      document.querySelectorAll('.lang-btn').forEach(b => b.classList.toggle('active', b.dataset.lang === STATE.user.lang));
      computeTopicFrequency();
      STATE.planDays = buildStudyPlan();
      populateFilterDisciplines();
      populateTopicsViewDisciplines();
      populateSummaryDisciplines();
      saveProgress();
      const activeView = document.querySelector('.view.active')?.id.replace('view-', '') || 'dashboard';
      switchView(activeView);
    });
  });

  // Theme toggle
  const themeBtn = document.getElementById('theme-toggle');
  themeBtn.addEventListener('click', () => {
    STATE.user.theme = STATE.user.theme === 'dark' ? 'light' : 'dark';
    document.body.classList.toggle('dark', STATE.user.theme === 'dark');
    themeBtn.textContent = STATE.user.theme === 'dark' ? '☀️' : '🌙';
    saveProgress();
  });

  // Sound toggle & Gamification Modals
  const soundBtn = document.getElementById('sound-toggle');
  soundBtn.addEventListener('click', () => {
    STATE.user.gamification.soundEnabled = !STATE.user.gamification.soundEnabled;
    soundBtn.textContent = STATE.user.gamification.soundEnabled ? '🔊' : '🔇';
    if (STATE.user.gamification.soundEnabled) playSound('correct');
    saveProgress();
  });
  document.getElementById('btn-streak-pill').addEventListener('click', openAchievementsModal);
  document.getElementById('btn-xp-pill').addEventListener('click', openAchievementsModal);
  document.getElementById('btn-open-achievements-dash').addEventListener('click', openAchievementsModal);
  document.getElementById('btn-close-achievements-modal').addEventListener('click', closeAchievementsModal);
  document.getElementById('achievements-modal').addEventListener('click', e => {
    if (e.target.id === 'achievements-modal') closeAchievementsModal();
  });

  // GitHub Cloud Sync modal
  document.getElementById('btn-gh-sync').addEventListener('click', openGitHubSyncModal);
  document.getElementById('btn-close-gh-sync').addEventListener('click', closeGitHubSyncModal);
  document.getElementById('github-sync-modal').addEventListener('click', e => {
    if (e.target.id === 'github-sync-modal') closeGitHubSyncModal();
  });

  // Tablet Stylus / Pen Annotation Engine
  initInkEngine();

  // Simulados events
  bindSimuladosEvents();

  // Dashboard CTAs
  document.getElementById('btn-start-today').addEventListener('click', () => {
    const info = getTodayGoalInfo();
    if (info.goalMet) {
      startBonusExtraSession(10);
    } else {
      openPlanDay(info.curIdx);
    }
  });
  document.getElementById('btn-advance-next-day').addEventListener('click', () => {
    openPlanDay(getCurrentPlanDayIndex());
  });
  document.getElementById('btn-review-wrong-hero').addEventListener('click', () => {
    startFilteredSession({ status: 'wrong' }, '🔥 Caderno de Erros');
  });

  // Planner controls
  document.getElementById('btn-plan-mode-progressive').addEventListener('click', () => {
    setPlanModeUI('progressive');
    updatePlanPreview();
  });
  document.getElementById('btn-plan-mode-fixed').addEventListener('click', () => {
    setPlanModeUI('fixed');
    updatePlanPreview();
  });
  document.getElementById('plan-start-per-day').addEventListener('input', updatePlanPreview);
  document.getElementById('plan-target-per-day').addEventListener('input', updatePlanPreview);
  document.getElementById('plan-ramp-style').addEventListener('change', updatePlanPreview);
  document.getElementById('plan-weekly-step').addEventListener('input', updatePlanPreview);
  document.querySelectorAll('.ramp-step-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('plan-weekly-step').value = btn.dataset.step;
      updatePlanPreview();
    });
  });

  const rangeEl = document.getElementById('plan-days-range');
  const numEl = document.getElementById('plan-days-num');
  const dateEl = document.getElementById('plan-target-date');

  rangeEl.addEventListener('input', () => { numEl.value = rangeEl.value; updatePlanPreview(); });
  numEl.addEventListener('input', () => { rangeEl.value = Math.min(365, Math.max(15, parseInt(numEl.value, 10) || 90)); updatePlanPreview(); });
  dateEl.addEventListener('change', () => {
    if (!dateEl.value) return;
    const diffMs = new Date(dateEl.value + 'T23:59:59') - new Date();
    const days = Math.max(7, Math.ceil(diffMs / 86400000));
    numEl.value = days;
    rangeEl.value = Math.min(365, Math.max(15, days));
    updatePlanPreview();
  });
  document.querySelectorAll('.plan-days-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      numEl.value = btn.dataset.days;
      rangeEl.value = Math.min(365, Math.max(15, parseInt(btn.dataset.days, 10)));
      updatePlanPreview();
    });
  });
  document.getElementById('plan-years-scope').addEventListener('change', updatePlanPreview);
  document.getElementById('plan-exclude-annulled').addEventListener('change', updatePlanPreview);
  document.getElementById('planner-filter-status').addEventListener('change', renderPlanner);
  document.getElementById('btn-jump-current-day').addEventListener('click', () => {
    const idx = getCurrentPlanDayIndex();
    const card = document.getElementById(`plan-day-card-${idx + 1}`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  document.getElementById('btn-save-plan').addEventListener('click', () => {
    const mode = getSelectedPlanModeUI();
    const startVal = Math.max(5, Math.min(85, parseInt(document.getElementById('plan-start-per-day').value, 10) || 22));
    const targetVal = Math.max(startVal, Math.min(120, parseInt(document.getElementById('plan-target-per-day').value, 10) || 90));
    STATE.user.planConfig = {
      ...STATE.user.planConfig,
      mode,
      days: Math.max(7, Math.min(730, parseInt(numEl.value, 10) || 90)),
      startPerDay: startVal,
      targetPerDay: targetVal,
      rampStyle: document.getElementById('plan-ramp-style').value,
      weeklyStep: Math.max(2, Math.min(30, parseInt(document.getElementById('plan-weekly-step').value, 10) || 10)),
      yearsScope: document.getElementById('plan-years-scope').value,
      strategy: document.getElementById('plan-strategy').value,
      excludeAnnulled: document.getElementById('plan-exclude-annulled').checked
    };
    STATE.planDays = buildStudyPlan();
    saveProgress(true);
    renderPlanner();
    const cur = getCurrentPlanDayIndex();
    const firstQ = STATE.planDays[0]?.questionIds.length || 0;
    const peakQ = STATE.planDays[STATE.planDays.length - 1]?.questionIds.length || 0;
    if (mode === 'progressive') {
      showToast('📈 Rampa de Resistência aplicada!', `${firstQ} → ${peakQ} questões/dia em ${STATE.planDays.length} dias. Seu próximo dia é o Dia ${cur + 1}!`, 'success');
    } else {
      showToast('📅 Plano fixo aplicado!', `${STATE.planDays.length} dias · ~${firstQ} questões/dia. Próximo: Dia ${cur + 1}.`, 'success');
    }
  });

  // Solver navigation & toggles
  document.getElementById('btn-prev-q').addEventListener('click', () => {
    if (noteDebounceTimer) saveCurrentQuestionNote(true);
    if (STATE.session.index > 0) { STATE.session.index--; renderCurrentQuestion(); }
  });
  document.getElementById('btn-next-q').addEventListener('click', () => {
    if (noteDebounceTimer) saveCurrentQuestionNote(true);
    if (STATE.session.index < STATE.session.questionIds.length - 1) { STATE.session.index++; renderCurrentQuestion(); }
  });
  document.getElementById('btn-toggle-filters').addEventListener('click', () => {
    document.getElementById('solver-filter-panel').classList.toggle('hidden');
  });
  document.getElementById('flt-area').addEventListener('change', populateFilterDisciplines);
  document.getElementById('flt-disciplina').addEventListener('change', populateFilterTopics);
  document.getElementById('btn-apply-filters').addEventListener('click', () => applyFiltersAndStart());
  document.getElementById('btn-reset-filters').addEventListener('click', () => {
    document.getElementById('flt-area').value = 'all';
    populateFilterDisciplines();
    document.getElementById('flt-dificuldade').value = 'all';
    document.getElementById('flt-ano').value = 'all';
    document.getElementById('flt-status').value = 'all';
    document.getElementById('flt-search').value = '';
    document.getElementById('flt-result-count').textContent = '';
  });

  document.getElementById('chk-strict-timer').addEventListener('change', e => {
    STATE.user.strictTimer = e.target.checked;
    saveProgress();
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (q) updateTimerUI(q, STATE.user.answers[q.id] || null);
  });
  document.getElementById('btn-start-question').addEventListener('click', startQuestionTimer);
  document.getElementById('btn-start-question-big').addEventListener('click', startQuestionTimer);
  document.getElementById('btn-skip-timer-once').addEventListener('click', () => {
    STATE.timer.skippedOverlay = true;
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (q) updateTimerUI(q, STATE.user.answers[q.id] || null);
  });
  document.getElementById('btn-pause-timer').addEventListener('click', togglePauseTimer);
  document.getElementById('btn-reset-timer').addEventListener('click', resetCurrentTimer);

  document.getElementById('chk-blind-mode').addEventListener('change', e => {
    STATE.user.blindMode = e.target.checked;
    saveProgress();
    renderCurrentQuestion();
  });
  document.getElementById('chk-auto-reveal').addEventListener('change', e => {
    STATE.user.autoReveal = e.target.checked;
    saveProgress();
  });

  // PDF viewer tools
  document.getElementById('btn-pdf-crop').addEventListener('click', () => {
    STATE.session.pdfMode = 'crop';
    renderCurrentQuestion();
  });
  document.getElementById('btn-pdf-full').addEventListener('click', () => {
    STATE.session.pdfMode = 'full';
    renderCurrentQuestion();
  });
  document.getElementById('btn-pdf-base').addEventListener('click', () => {
    STATE.session.pdfMode = STATE.session.pdfMode === 'base' ? 'crop' : 'base';
    renderCurrentQuestion();
  });
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    STATE.session.zoom = Math.min(2.0, +(STATE.session.zoom + 0.15).toFixed(2));
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (q) renderQuestionPdf(q);
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    STATE.session.zoom = Math.max(0.7, +(STATE.session.zoom - 0.15).toFixed(2));
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (q) renderQuestionPdf(q);
  });
  document.getElementById('btn-bookmark-q').addEventListener('click', () => {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (!q) return;
    if (STATE.user.bookmarks[q.id]) delete STATE.user.bookmarks[q.id];
    else STATE.user.bookmarks[q.id] = true;
    saveProgress();
    renderCurrentQuestion();
  });

  // Answer Options
  document.querySelectorAll('#answer-options .opt-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
      if (!q || q.anulada || STATE.user.answers[q.id]) return;
      STATE.session.selectedOpt = btn.dataset.opt;
      renderAnswerBar(q, null);
    });
  });

  document.getElementById('btn-confirm-answer').addEventListener('click', () => {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (!q || q.anulada || !STATE.session.selectedOpt) return;
    const timeSec = stopTimerAndGetSeconds();
    const prev = STATE.user.answers[q.id];
    const isCorrect = STATE.session.selectedOpt === q.gabarito;
    const wasPreviouslyWrong = Boolean(prev && !prev.correct);
    STATE.user.answers[q.id] = {
      chosen: STATE.session.selectedOpt,
      correct: isCorrect,
      ts: Date.now(),
      attempts: (prev?.attempts || 0) + 1,
      timeSec: timeSec !== null ? timeSec : (prev?.timeSec ?? null)
    };
    if (STATE.user.autoReveal) STATE.session.expVisible = true;
    // Smart SRS integration: auto-enroll new topics & pull closer if wrong/slow!
    if (STATE.user.srs.autoEnroll && STATE.resumos[q.assunto]) {
      const existingSrs = STATE.user.srs.items[q.assunto];
      if (!existingSrs) {
        enrollTopicInSrs(q.assunto, true);
      } else if (!isCorrect) {
        // Error (slow or fast guess) -> ensure review is scheduled at most for tomorrow (+1d)
        const tomorrow = addDays(todayStr(), STATE.user.srs.intervals[0] || 1);
        if (existingSrs.nextReview > tomorrow) {
          existingSrs.nextReview = tomorrow;
          existingSrs.stage = 0;
        }
      }
    }
    // Gamification reward!
    rewardAnswerSubmission(q, STATE.user.answers[q.id], wasPreviouslyWrong);
    saveProgress();
    renderCurrentQuestion();
    updateNavReviewBadge();
  });

  document.getElementById('btn-clear-answer').addEventListener('click', () => {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (!q) return;
    const prev = STATE.user.answers[q.id];
    if (prev && !prev.correct) {
      STATE.user.gamification.previouslyWrongIds[q.id] = true;
    }
    delete STATE.user.answers[q.id];
    STATE.session.selectedOpt = null;
    STATE.session.expVisible = false;
    resetTimerForQuestion(q, null);
    saveProgress();
    renderCurrentQuestion();
  });

  // Toggle Explanation Panel (Hide / Show)
  const toggleExp = () => {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (!q) return;
    STATE.session.expVisible = !STATE.session.expVisible;
    renderExplanationPanel(q);
  };
  document.getElementById('btn-toggle-explanation').addEventListener('click', toggleExp);
  document.getElementById('btn-reveal-big').addEventListener('click', toggleExp);
  document.getElementById('btn-open-topic-summary').addEventListener('click', () => {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (q) openSummaryModal(q.assunto);
  });

  // Per-question Doubts & Notes listeners
  document.getElementById('q-note-input').addEventListener('input', () => saveCurrentQuestionNote(false));
  document.getElementById('q-note-input').addEventListener('blur', () => saveCurrentQuestionNote(true));
  document.getElementById('chk-note-resolved').addEventListener('change', () => saveCurrentQuestionNote(true));
  document.getElementById('btn-clear-note').addEventListener('click', () => {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (!q || !confirm('Apagar a dúvida anotada nesta questão?')) return;
    delete STATE.user.notes[q.id];
    document.getElementById('q-note-input').value = '';
    document.getElementById('chk-note-resolved').checked = false;
    saveProgress();
    renderQuestionNoteBox(q);
    const curDot = document.querySelector('#solver-progress-strip .q-dot.current');
    if (curDot) curDot.classList.remove('has-doubt');
  });
  document.getElementById('btn-view-all-notes').addEventListener('click', () => {
    saveCurrentQuestionNote(true);
    switchView('performance');
    setTimeout(() => {
      document.getElementById('notes-notebook-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  });

  // Summary Modal close
  document.getElementById('btn-close-summary-modal').addEventListener('click', closeSummaryModal);
  document.getElementById('summary-modal').addEventListener('click', e => {
    if (e.target.id === 'summary-modal') closeSummaryModal();
  });

  // Summaries View filters & mode switch
  document.getElementById('btn-sum-mode-resumos').addEventListener('click', () => setSummariesMode('resumos'));
  document.getElementById('btn-sum-mode-aprofundados').addEventListener('click', () => setSummariesMode('aprofundados'));
  document.getElementById('btn-sum-mode-biblioteca').addEventListener('click', () => setSummariesMode('biblioteca'));
  document.getElementById('sum-area-filter').addEventListener('change', () => {
    populateSummaryDisciplines();
    renderSummariesView();
  });
  document.getElementById('sum-disc-filter').addEventListener('change', renderSummariesView);
  document.getElementById('sum-sort').addEventListener('change', renderSummariesView);
  document.getElementById('sum-search').addEventListener('input', renderSummariesView);

  // SRS / Reviews View controls
  document.getElementById('btn-toggle-srs-settings').addEventListener('click', () => {
    document.getElementById('srs-settings-panel').classList.toggle('hidden');
  });
  document.querySelectorAll('.srs-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('srs-custom-intervals').value = btn.dataset.intervals.split(',').join(', ');
    });
  });
  document.getElementById('btn-save-srs-settings').addEventListener('click', () => {
    const raw = document.getElementById('srs-custom-intervals').value;
    const nums = raw.split(/[,;\s]+/).map(x => parseInt(x, 10)).filter(n => !isNaN(n) && n >= 1 && n <= 365);
    if (nums.length < 2) {
      alert('Informe pelo menos 2 intervalos válidos em dias (ex.: 1, 7, 15, 30, 60, 90).');
      return;
    }
    const uniqueSorted = [...new Set(nums)].sort((a, b) => a - b);
    STATE.user.srs.intervals = uniqueSorted;
    STATE.user.srs.autoEnroll = document.getElementById('chk-srs-auto-enroll').checked;
    saveProgress();
    renderReviewsView();
    alert(`Curva de revisões atualizada: ${uniqueSorted.map(d => d + 'd').join(' → ')}!`);
  });
  document.getElementById('chk-srs-auto-enroll').addEventListener('change', e => {
    STATE.user.srs.autoEnroll = e.target.checked;
    saveProgress();
  });
  document.getElementById('srs-table-filter').addEventListener('change', renderReviewsView);
  document.getElementById('srs-table-area').addEventListener('change', renderReviewsView);

  // Keyboard shortcuts in Solver + Escape closes modal
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!document.getElementById('github-sync-modal').classList.contains('hidden')) {
        closeGitHubSyncModal();
        return;
      }
      if (!document.getElementById('sim-review-q-modal').classList.contains('hidden')) {
        closeSimReviewQModal();
        return;
      }
      if (!document.getElementById('sim-alert-modal').classList.contains('hidden')) {
        closeSimAlertModal();
        return;
      }
      if (!document.getElementById('achievements-modal').classList.contains('hidden')) {
        closeAchievementsModal();
        return;
      }
      if (!document.getElementById('summary-modal').classList.contains('hidden')) {
        closeSummaryModal();
        return;
      }
    }
    if (!document.getElementById('github-sync-modal').classList.contains('hidden')) return;
    if (!document.getElementById('sim-review-q-modal').classList.contains('hidden')) return;
    if (!document.getElementById('sim-alert-modal').classList.contains('hidden')) return;
    if (!document.getElementById('summary-modal').classList.contains('hidden')) return;
    if (!document.getElementById('achievements-modal').classList.contains('hidden')) return;
    if (!document.getElementById('view-solver').classList.contains('active')) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    const k = e.key.toUpperCase();
    if (e.code === 'Space') {
      const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
      if (q && !q.anulada && !STATE.user.answers[q.id] && !STATE.timer.running && !STATE.timer.startedOnce) {
        e.preventDefault();
        startQuestionTimer();
      }
      return;
    }
    if (['A', 'B', 'C', 'D', 'E'].includes(k)) {
      const btn = document.querySelector(`#answer-options .opt-btn[data-opt="${k}"]`);
      if (btn && !btn.disabled) btn.click();
    } else if (e.key === 'Enter') {
      const cBtn = document.getElementById('btn-confirm-answer');
      if (!cBtn.classList.contains('hidden') && !cBtn.disabled) cBtn.click();
    } else if (k === 'R') {
      toggleExp();
    } else if (e.key === 'ArrowRight') {
      document.getElementById('btn-next-q').click();
    } else if (e.key === 'ArrowLeft') {
      document.getElementById('btn-prev-q').click();
    }
  });

  // Topics view filters
  document.getElementById('topics-period').addEventListener('change', renderTopicsAnalytics);
  document.getElementById('topics-area').addEventListener('change', () => {
    populateTopicsViewDisciplines();
    renderTopicsAnalytics();
  });
  document.getElementById('topics-disciplina').addEventListener('change', renderTopicsAnalytics);

  // Performance view controls
  document.getElementById('perf-area-filter').addEventListener('change', renderPerformance);
  document.getElementById('perf-sort-mode').addEventListener('change', renderPerformance);
  document.getElementById('notes-notebook-filter').addEventListener('change', renderNotesNotebook);
  document.getElementById('btn-practice-all-doubts').addEventListener('click', () => {
    startFilteredSession({ status: 'has_doubt' }, '📝 Dúvidas Pendentes');
  });
  document.getElementById('btn-practice-all-wrong').addEventListener('click', () => {
    startFilteredSession({ status: 'wrong' }, '🔥 Caderno de Erros');
  });
  document.getElementById('btn-export-progress').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(STATE.user, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `med_enem_pro_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });
  document.getElementById('input-import-progress').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      mergeUserState(parsed);
      STATE.planDays = buildStudyPlan();
      saveProgress();
      renderPerformance();
      alert('Backup importado com sucesso!');
    } catch {
      alert('Arquivo de backup inválido.');
    }
  });
  document.getElementById('btn-reset-progress').addEventListener('click', () => {
    if (!confirm('Tem certeza que deseja apagar todo o seu histórico de erros e acertos?')) return;
    STATE.user.answers = {};
    STATE.user.bookmarks = {};
    saveProgress(true);
    renderPerformance();
  });
}

// ---------------- Question Timer & 4-Quadrant Time × Mastery Diagnostics ----------------

function getTimeThresholds(q) {
  if (q?.dificuldade === 'Fácil') return { fastGuessSec: 30, targetSec: 120, slowSec: 180 };
  if (q?.dificuldade === 'Difícil') return { fastGuessSec: 45, targetSec: 240, slowSec: 300 };
  return { fastGuessSec: 40, targetSec: 180, slowSec: 240 };
}

function formatClock(totalSec) {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationText(totalSec) {
  if (totalSec === null || totalSec === undefined || isNaN(totalSec)) return '—';
  const s = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function getTimerElapsedSec() {
  const runningDelta = STATE.timer.running && STATE.timer.startedAtMs
    ? (Date.now() - STATE.timer.startedAtMs)
    : 0;
  return Math.floor((STATE.timer.accumulatedMs + runningDelta) / 1000);
}

function clearTimerInterval() {
  if (STATE.timer.intervalId) {
    clearInterval(STATE.timer.intervalId);
    STATE.timer.intervalId = null;
  }
}

function resetTimerForQuestion(q, ans) {
  clearTimerInterval();
  STATE.timer = {
    qId: q?.id || null,
    running: false,
    startedOnce: false,
    skippedOverlay: false,
    startedAtMs: null,
    accumulatedMs: 0,
    intervalId: null
  };
  updateTimerUI(q, ans);
}

function startQuestionTimer() {
  const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
  if (!q || q.anulada || STATE.user.answers[q.id]) return;
  if (STATE.timer.running) return;
  STATE.timer.qId = q.id;
  STATE.timer.startedOnce = true;
  STATE.timer.skippedOverlay = true;
  STATE.timer.running = true;
  STATE.timer.startedAtMs = Date.now();
  clearTimerInterval();
  STATE.timer.intervalId = setInterval(() => {
    const curQ = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (!curQ || curQ.id !== STATE.timer.qId) {
      clearTimerInterval();
      return;
    }
    updateTimerUI(curQ, STATE.user.answers[curQ.id] || null);
  }, 250);
  updateTimerUI(q, null);
}

function pauseQuestionTimer() {
  if (!STATE.timer.running) return;
  STATE.timer.accumulatedMs += Date.now() - (STATE.timer.startedAtMs || Date.now());
  STATE.timer.startedAtMs = null;
  STATE.timer.running = false;
  clearTimerInterval();
  const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
  if (q) updateTimerUI(q, STATE.user.answers[q.id] || null);
}

function togglePauseTimer() {
  if (STATE.timer.running) pauseQuestionTimer();
  else startQuestionTimer();
}

function resetCurrentTimer() {
  const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
  if (!q) return;
  const ans = STATE.user.answers[q.id] || null;
  clearTimerInterval();
  STATE.timer.running = false;
  STATE.timer.startedOnce = false;
  STATE.timer.startedAtMs = null;
  STATE.timer.accumulatedMs = 0;
  updateTimerUI(q, ans);
}

function stopTimerAndGetSeconds() {
  if (!STATE.timer.startedOnce) return null;
  const elapsed = getTimerElapsedSec();
  clearTimerInterval();
  STATE.timer.running = false;
  STATE.timer.startedAtMs = null;
  STATE.timer.accumulatedMs = elapsed * 1000;
  return Math.max(1, elapsed);
}

function updateTimerUI(q, ans) {
  const displayEl = document.getElementById('q-timer-display');
  const targetEl = document.getElementById('q-timer-target');
  const badgeEl = document.getElementById('q-timer-status-badge');
  const startBtn = document.getElementById('btn-start-question');
  const pauseBtn = document.getElementById('btn-pause-timer');
  const resetBtn = document.getElementById('btn-reset-timer');
  const overlayEl = document.getElementById('pdf-start-overlay');

  if (!q || !displayEl) return;
  const { targetSec, slowSec } = getTimeThresholds(q);
  targetEl.textContent = `Meta TRI (${q.dificuldade}): ${formatDurationText(targetSec)}`;

  if (q.anulada) {
    displayEl.textContent = '⏱️ —';
    displayEl.className = 'timer-pill';
    badgeEl.className = 'badge hidden';
    startBtn.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    resetBtn.classList.add('hidden');
    overlayEl.classList.add('hidden');
    return;
  }

  if (ans) {
    overlayEl.classList.add('hidden');
    startBtn.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    resetBtn.classList.add('hidden');
    if (ans.timeSec != null) {
      const diag = classifyAnswerPerformance(q, ans);
      displayEl.textContent = `⏱️ ${formatClock(ans.timeSec)}`;
      displayEl.className = `timer-pill ${diag.code === 'mastered' ? 'running' : diag.code === 'slow_correct' ? 'warn' : 'over'}`;
      badgeEl.className = `badge ${diag.badgeCls}`;
      badgeEl.textContent = diag.shortLabel;
    } else {
      displayEl.textContent = '⏱️ Sem tempo';
      displayEl.className = 'timer-pill';
      badgeEl.className = 'badge badge-info';
      badgeEl.textContent = 'Não cronometrada';
    }
    return;
  }

  // Unanswered question
  const sec = getTimerElapsedSec();
  displayEl.textContent = `⏱️ ${formatClock(sec)}`;
  if (!STATE.timer.startedOnce) {
    displayEl.className = 'timer-pill';
    badgeEl.className = 'badge hidden';
    startBtn.classList.remove('hidden');
    pauseBtn.classList.add('hidden');
    resetBtn.classList.add('hidden');
  } else if (STATE.timer.running) {
    const cls = sec > slowSec ? 'over' : sec > targetSec ? 'warn' : 'running';
    displayEl.className = `timer-pill ${cls}`;
    badgeEl.className = `badge ${sec > targetSec ? 'badge-medio' : 'badge-facil'}`;
    badgeEl.textContent = sec > targetSec ? 'Acima da meta' : 'Dentro da meta';
    startBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    pauseBtn.textContent = '⏸ Pausar';
    resetBtn.classList.remove('hidden');
  } else {
    displayEl.className = 'timer-pill paused';
    badgeEl.className = 'badge badge-info';
    badgeEl.textContent = 'Pausado';
    startBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    pauseBtn.textContent = '▶ Retomar';
    resetBtn.classList.remove('hidden');
  }

  // Start overlay veil when strictTimer is ON and user hasn't started or skipped yet
  const showOverlay = STATE.user.strictTimer && !STATE.timer.startedOnce && !STATE.timer.skippedOverlay;
  overlayEl.classList.toggle('hidden', !showOverlay);
  if (showOverlay) {
    document.getElementById('pdf-start-title').textContent = `ENEM ${q.ano} · Questão ${q.numero} (${q.area} — ${q.disciplina})`;
    document.getElementById('pdf-start-sub').textContent = STATE.user.blindMode
      ? `Modo Simulado ativo · Clique em Iniciar Questão para revelar o enunciado e iniciar o cronômetro.`
      : `Assunto: ${q.assunto} · Nível ${q.dificuldade} (meta: ${formatDurationText(targetSec)}). Clique abaixo para revelar e cronometrar.`;
  }
}

function classifyAnswerPerformance(q, ans) {
  if (!ans) return { code: 'none', shortLabel: '—', badgeCls: 'badge-info', feedbackNote: '' };
  if (ans.timeSec === null || ans.timeSec === undefined) {
    return ans.correct
      ? { code: 'untimed_correct', shortLabel: 'Acerto (sem tempo)', badgeCls: 'badge-facil', feedbackNote: 'Dica: clique em "▶ Iniciar Questão" na próxima para medir seu domínio real pelo tempo!' }
      : { code: 'untimed_wrong', shortLabel: 'Erro (sem tempo)', badgeCls: 'badge-dificil', feedbackNote: 'Habilite a resposta explicativa ao lado para revisar!' };
  }
  const { fastGuessSec, targetSec } = getTimeThresholds(q);
  if (ans.correct) {
    if (ans.timeSec <= targetSec) {
      return {
        code: 'mastered',
        shortLabel: '⚡ Domínio Rápido',
        badgeCls: 'badge-facil',
        feedbackNote: `⚡ Domínio sólido! Resolvida dentro da meta (${formatDurationText(targetSec)}).`
      };
    }
    return {
      code: 'slow_correct',
      shortLabel: '🐢 Acerto Lento',
      badgeCls: 'badge-medio',
      feedbackNote: `🐢 Acerto lento (acima da meta de ${formatDurationText(targetSec)}). Vale revisar este assunto para ganhar velocidade no ENEM!`
    };
  }
  if (ans.timeSec < fastGuessSec) {
    return {
      code: 'fast_guess',
      shortLabel: '🎲 Erro Rápido (Chute)',
      badgeCls: 'badge-dificil',
      feedbackNote: `🎲 Erro muito rápido (< ${fastGuessSec}s) — provável chute ou leitura apressada! Revise o resumo e refaça com calma.`
    };
  }
  return {
    code: 'slow_wrong',
    shortLabel: '🧱 Erro Lento (Lacuna)',
    badgeCls: 'badge-dificil',
    feedbackNote: `🧱 Erro demorado — indica que o conteúdo ainda não foi dominado. Prioridade máxima de revisão!`
  };
}

function computeTopicDiagnostics(pool) {
  const map = {};
  for (const q of pool) {
    if (q.anulada) continue;
    if (!map[q.assunto]) {
      map[q.assunto] = {
        assunto: q.assunto,
        area: q.area,
        disciplina: q.disciplina,
        incidence: STATE.topicFrequency[q.assunto] || 0,
        total: 0,
        hits: 0,
        errs: 0,
        timedCount: 0,
        timeSum: 0,
        correctTimedCount: 0,
        correctTimeSum: 0,
        wrongTimedCount: 0,
        wrongTimeSum: 0,
        mastered: 0,
        slowCorrect: 0,
        fastGuess: 0,
        slowWrong: 0,
        untimedCorrect: 0,
        untimedWrong: 0,
        urgencySum: 0
      };
    }
    const r = map[q.assunto];
    r.total++;
    const a = STATE.user.answers[q.id];
    if (!a) continue;

    if (a.correct) r.hits++;
    else r.errs++;

    const { targetSec } = getTimeThresholds(q);
    const diag = classifyAnswerPerformance(q, a);

    if (a.timeSec != null) {
      r.timedCount++;
      r.timeSum += a.timeSec;
      if (a.correct) { r.correctTimedCount++; r.correctTimeSum += a.timeSec; }
      else { r.wrongTimedCount++; r.wrongTimeSum += a.timeSec; }
    }

    if (diag.code === 'mastered') {
      r.mastered++;
      r.urgencySum += Math.max(4, Math.round((a.timeSec / targetSec) * 18));
    } else if (diag.code === 'slow_correct') {
      r.slowCorrect++;
      const overRatio = Math.min(1.5, Math.max(0, (a.timeSec - targetSec) / targetSec));
      r.urgencySum += Math.min(78, Math.round(48 + overRatio * 20));
    } else if (diag.code === 'fast_guess') {
      r.fastGuess++;
      r.urgencySum += 82;
    } else if (diag.code === 'slow_wrong') {
      r.slowWrong++;
      r.urgencySum += 100;
    } else if (diag.code === 'untimed_correct') {
      r.untimedCorrect++;
      r.urgencySum += 22;
    } else if (diag.code === 'untimed_wrong') {
      r.untimedWrong++;
      r.urgencySum += 85;
    }
  }

  return Object.values(map).map(r => {
    const done = r.hits + r.errs;
    const acc = done ? Math.round((r.hits / done) * 100) : null;
    const avgTimeSec = r.timedCount ? Math.round(r.timeSum / r.timedCount) : null;
    const avgCorrectSec = r.correctTimedCount ? Math.round(r.correctTimeSum / r.correctTimedCount) : null;
    const avgWrongSec = r.wrongTimedCount ? Math.round(r.wrongTimeSum / r.wrongTimedCount) : null;
    const urgency = done ? Math.min(100, Math.round(r.urgencySum / done)) : 0;

    let diagnosisLabel = 'Sem dados';
    let diagnosisDetail = '';
    let urgencyTier = 'low';

    if (done > 0) {
      if (r.slowWrong > 0 && r.slowWrong >= r.fastGuess && urgency >= 60) {
        diagnosisLabel = '🧱 Não Dominou';
        diagnosisDetail = `${r.slowWrong} erro(s) lento(s)${r.slowCorrect ? ` · ${r.slowCorrect} acerto(s) lento(s)` : ''} — revise o resumo!`;
        urgencyTier = 'critical';
      } else if (r.fastGuess > 0 && r.fastGuess >= r.slowWrong && urgency >= 55) {
        diagnosisLabel = '🎲 Prováveis Chutes';
        diagnosisDetail = `${r.fastGuess} erro(s) muito rápido(s) — leia com calma e reforce a base!`;
        urgencyTier = 'high';
      } else if (r.errs > 0 && urgency >= 60) {
        diagnosisLabel = '⚠️ Alto Índice de Erro';
        diagnosisDetail = `${r.errs} erro(s) em ${done} questão(ões) — prioridade de revisão`;
        urgencyTier = 'critical';
      } else if (r.slowCorrect > 0 && urgency >= 35) {
        diagnosisLabel = '🐢 Acerto Lento';
        diagnosisDetail = `${r.slowCorrect} acerto(s) acima do tempo ideal — revisar para ganhar agilidade`;
        urgencyTier = 'medium';
      } else if (urgency >= 35) {
        diagnosisLabel = '🟡 Reforço Moderado';
        diagnosisDetail = `Desempenho misto (${acc}%) — manter no ciclo de revisões`;
        urgencyTier = 'medium';
      } else {
        diagnosisLabel = '⚡ Dominado';
        diagnosisDetail = r.mastered > 0
          ? `${r.mastered} acerto(s) rápido(s) dentro da meta TRI!`
          : `Ótimo aproveitamento (${acc}%)`;
        urgencyTier = 'low';
      }
    }

    return {
      ...r,
      done,
      acc,
      avgTimeSec,
      avgCorrectSec,
      avgWrongSec,
      urgency,
      diagnosisLabel,
      diagnosisDetail,
      urgencyTier
    };
  });
}

function renderPerformanceTimePanel(pool) {
  let timedTotal = 0, timeSum = 0;
  let cTimed = 0, cSum = 0;
  let wTimed = 0, wSum = 0;
  let mastered = 0, slowCorrect = 0, fastGuess = 0, slowWrong = 0;

  for (const q of pool) {
    const a = STATE.user.answers[q.id];
    if (!a || a.timeSec == null) continue;
    timedTotal++;
    timeSum += a.timeSec;
    if (a.correct) { cTimed++; cSum += a.timeSec; }
    else { wTimed++; wSum += a.timeSec; }

    const diag = classifyAnswerPerformance(q, a);
    if (diag.code === 'mastered') mastered++;
    else if (diag.code === 'slow_correct') slowCorrect++;
    else if (diag.code === 'fast_guess') fastGuess++;
    else if (diag.code === 'slow_wrong') slowWrong++;
  }

  document.getElementById('perf-time-kpis').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Questões Cronometradas</div><div class="kpi-val">${timedTotal}</div></div>
    <div class="kpi-card"><div class="kpi-label">Tempo Médio Geral</div><div class="kpi-val" style="color:var(--primary)">${timedTotal ? formatDurationText(timeSum / timedTotal) : '—'}</div></div>
    <div class="kpi-card"><div class="kpi-label">Tempo Médio nos Acertos</div><div class="kpi-val" style="color:var(--success)">${cTimed ? formatDurationText(cSum / cTimed) : '—'}</div></div>
    <div class="kpi-card"><div class="kpi-label">Tempo Médio nos Erros</div><div class="kpi-val" style="color:var(--danger)">${wTimed ? formatDurationText(wSum / wTimed) : '—'}</div></div>
  `;

  const pct = n => timedTotal ? `${Math.round((n / timedTotal) * 100)}%` : '0%';
  document.getElementById('perf-quadrants').innerHTML = `
    <div class="quadrant-card q-mastered">
      <div class="quadrant-head"><span class="quadrant-title">⚡ Acerto Rápido</span><span class="badge badge-facil">${pct(mastered)}</span></div>
      <div class="quadrant-num" style="color:var(--success)">${mastered}</div>
      <div class="quadrant-desc"><strong>Assunto dominado:</strong> resolveu corretamente dentro da meta TRI. Menor urgência de revisão.</div>
    </div>
    <div class="quadrant-card q-slow-ok">
      <div class="quadrant-head"><span class="quadrant-title">🐢 Acerto Lento</span><span class="badge badge-medio">${pct(slowCorrect)}</span></div>
      <div class="quadrant-num" style="color:var(--warning)">${slowCorrect}</div>
      <div class="quadrant-desc"><strong>Precisa agilidade:</strong> acertou, mas demorou acima da meta. Revisar para não faltar tempo no ENEM.</div>
    </div>
    <div class="quadrant-card q-fast-err">
      <div class="quadrant-head"><span class="quadrant-title">🎲 Erro Rápido</span><span class="badge badge-dificil">${pct(fastGuess)}</span></div>
      <div class="quadrant-num" style="color:#ea580c">${fastGuess}</div>
      <div class="quadrant-desc"><strong>Provável chute / pressa:</strong> respondeu errado rápido demais. Revisar com atenção ao enunciado.</div>
    </div>
    <div class="quadrant-card q-slow-err">
      <div class="quadrant-head"><span class="quadrant-title">🧱 Erro Lento</span><span class="badge badge-dificil">${pct(slowWrong)}</span></div>
      <div class="quadrant-num" style="color:var(--danger)">${slowWrong}</div>
      <div class="quadrant-desc"><strong>Não dominou o assunto:</strong> investiu bastante tempo e errou. <strong>Prioridade máxima</strong> de revisão!</div>
    </div>
  `;

  // Average time per area bar chart (scale max = 300s = 5 min)
  document.getElementById('perf-time-area-bars').innerHTML = ['CN', 'MT', 'CH', 'LC'].map(code => {
    const qs = pool.filter(q => q.area === code);
    let cnt = 0, sum = 0;
    for (const q of qs) {
      const a = STATE.user.answers[q.id];
      if (a && a.timeSec != null) { cnt++; sum += a.timeSec; }
    }
    const avg = cnt ? Math.round(sum / cnt) : null;
    const widthPct = avg !== null ? Math.min(100, Math.round((avg / 300) * 100)) : 0;
    const barCls = avg === null ? 'primary' : avg <= 180 ? 'success' : avg <= 240 ? 'warning' : 'danger';
    return `
      <div class="hbar-row">
        <div class="hbar-head">
          <span class="hbar-title"><span class="badge badge-${code}">${code}</span> ${AREA_META[code].name}</span>
          <span class="hbar-val">${avg !== null ? `${formatDurationText(avg)}/questão (${cnt} cron.)` : 'Sem questões cronometradas'}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${barCls}" style="width:${widthPct}%"></div></div>
      </div>
    `;
  }).join('');
}

// ---------------- Spaced Repetition (SRS) & Study Summaries ----------------

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(dateStr, days) {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(fromDateStr, toDateStr) {
  const a = parseLocalDate(fromDateStr);
  const b = parseLocalDate(toDateStr);
  return Math.round((b - a) / 86400000);
}

function formatDateBR(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function getAvailableSummaryTopics() {
  const list = [];
  for (const [assunto, obj] of Object.entries(STATE.resumos || {})) {
    if (obj.disciplina === 'Inglês' && STATE.user.lang !== 'ingles') continue;
    if (obj.disciplina === 'Espanhol' && STATE.user.lang !== 'espanhol') continue;
    list.push({
      assunto,
      area: obj.area,
      disciplina: obj.disciplina,
      freq: STATE.topicFrequency[assunto] || 0,
      data: obj
    });
  }
  return list;
}

function getTopicStats(assunto) {
  const qs = getPoolForLang('all', false).filter(q => q.assunto === assunto && !q.anulada);
  let hits = 0, errs = 0;
  for (const q of qs) {
    const a = STATE.user.answers[q.id];
    if (a) a.correct ? hits++ : errs++;
  }
  const done = hits + errs;
  return { total: qs.length, done, hits, errs, acc: done ? Math.round((hits / done) * 100) : null };
}

function enrollTopicInSrs(assunto, silent = false) {
  const today = todayStr();
  const intervals = STATE.user.srs.intervals || [1, 7, 15, 30, 60, 90];
  const firstGap = intervals[0] || 1;
  const targetDate = addDays(today, firstGap);
  const existing = STATE.user.srs.items[assunto];
  const isFirstEnroll = !existing;

  if (existing && existing.nextReview === targetDate) {
    if (!silent) {
      showDopamineToast('📅', 'Já agendado para amanhã!', `${assunto} já está programado para ${formatDateBR(targetDate)}.`, 'info');
      refreshActiveSrsViews(assunto);
    }
    return;
  }

  STATE.user.srs.items[assunto] = {
    stage: 0,
    firstStudied: existing?.firstStudied || today,
    lastReviewed: today,
    nextReview: targetDate,
    reviewsDone: existing?.reviewsDone || 0,
    history: [...(existing?.history || []), { date: today, result: 'estudado', intervalDays: firstGap }]
  };
  saveProgress();
  updateNavReviewBadge();
  if (!silent) {
    if (isFirstEnroll) {
      rewardSummaryStudied(assunto);
    } else {
      showDopamineToast('📅', 'Revisão antecipada!', `${assunto} foi agendado para ${formatDateBR(targetDate)} (+${firstGap}d).`, 'info');
    }
    refreshActiveSrsViews(assunto);
  }
}

function completeTopicReview(assunto, quality) {
  const today = todayStr();
  const intervals = STATE.user.srs.intervals || [1, 7, 15, 30, 60, 90];
  const cur = STATE.user.srs.items[assunto] || {
    stage: 0,
    firstStudied: today,
    lastReviewed: today,
    nextReview: today,
    reviewsDone: 0,
    history: []
  };

  const alreadyReviewedToday = Array.isArray(cur.history) && cur.history.some(h => h.date === today && h.result !== 'estudado');

  let nextStage = cur.stage;
  if (quality === 'dificil') {
    nextStage = 0; // Reset to 1 day (immediate reinforcement)
  } else if (quality === 'medio') {
    nextStage = Math.max(0, Math.min(cur.stage, intervals.length - 1)); // Repeat current interval
  } else {
    // 'facil' -> Advance along the forgetting curve!
    nextStage = Math.min(cur.stage + 1, intervals.length - 1);
  }

  const gapDays = intervals[nextStage] || intervals[intervals.length - 1] || 30;
  const nextDate = addDays(today, gapDays);

  STATE.user.srs.items[assunto] = {
    stage: nextStage,
    firstStudied: cur.firstStudied || today,
    lastReviewed: today,
    nextReview: nextDate,
    reviewsDone: alreadyReviewedToday ? (cur.reviewsDone || 1) : (cur.reviewsDone || 0) + 1,
    history: [...(cur.history || []), { date: today, result: quality, intervalDays: gapDays }]
  };

  if (STATE.session.reviewTopic === assunto) {
    STATE.session.reviewTopic = null;
  }

  if (!alreadyReviewedToday) {
    rewardReviewCompleted(assunto, quality);
  } else {
    showDopamineToast('🔁', 'Revisão de hoje atualizada!', `${assunto} reagendado para ${formatDateBR(nextDate)} (+${gapDays}d).`, 'info');
  }
  saveProgress();
  updateNavReviewBadge();
  refreshActiveSrsViews(assunto);
}

function removeTopicFromSrs(assunto) {
  if (!confirm(`Remover "${assunto}" do ciclo de revisões periódicas?`)) return;
  delete STATE.user.srs.items[assunto];
  saveProgress();
  updateNavReviewBadge();
  refreshActiveSrsViews(assunto);
}

function refreshActiveSrsViews(assunto = null) {
  const activeView = document.querySelector('.view.active')?.id.replace('view-', '');
  if (activeView === 'reviews') renderReviewsView();
  if (activeView === 'summaries') renderSummariesView();
  if (activeView === 'dashboard') renderDashboard();
  if (activeView === 'solver') renderSolverReviewBar();
  if (assunto && !document.getElementById('summary-modal').classList.contains('hidden')) {
    document.getElementById('summary-modal-body').innerHTML = renderSummaryHtml(assunto, true);
  }
}

function getAllSrsEntries() {
  const today = todayStr();
  const avail = new Map(getAvailableSummaryTopics().map(t => [t.assunto, t]));
  const entries = [];
  for (const [assunto, item] of Object.entries(STATE.user.srs.items || {})) {
    const meta = avail.get(assunto);
    if (!meta) continue;
    const daysDiff = daysBetween(today, item.nextReview);
    entries.push({ assunto, area: meta.area, disciplina: meta.disciplina, freq: meta.freq, item, daysDiff });
  }
  return entries;
}

function getDueSrsTopics() {
  return getAllSrsEntries()
    .filter(e => e.daysDiff <= 0)
    .sort((a, b) => (a.daysDiff - b.daysDiff) || (b.freq - a.freq));
}

function updateNavReviewBadge() {
  const dueCount = getDueSrsTopics().length;
  const badge = document.getElementById('nav-due-badge');
  if (badge) {
    badge.textContent = dueCount;
    badge.classList.toggle('hidden', dueCount === 0);
  }
  const heroCount = document.getElementById('hero-reviews-count');
  if (heroCount) heroCount.textContent = dueCount;
}

function startReviewMiniSession(assunto, count = 5) {
  const pool = getPoolForLang('all', true).filter(q => q.assunto === assunto);
  if (!pool.length) {
    alert('Nenhuma questão disponível para este assunto.');
    return;
  }
  // Priority: 1) previously wrong, 2) unanswered (Fácil->Difícil), 3) oldest answered
  const wrong = pool.filter(q => STATE.user.answers[q.id] && !STATE.user.answers[q.id].correct);
  const unanswered = pool
    .filter(q => !STATE.user.answers[q.id])
    .sort((a, b) => (DIFF_ORDER[a.dificuldade] - DIFF_ORDER[b.dificuldade]) || (b.ano - a.ano));
  const answeredCorrect = pool
    .filter(q => STATE.user.answers[q.id] && STATE.user.answers[q.id].correct)
    .sort((a, b) => (STATE.user.answers[a.id].ts || 0) - (STATE.user.answers[b.id].ts || 0));

  const picked = [...wrong, ...unanswered, ...answeredCorrect].slice(0, count);
  closeSummaryModal();
  STATE.session = {
    label: `🔁 Revisão: ${assunto}`,
    questionIds: picked.map(q => q.id),
    index: 0,
    selectedOpt: null,
    expVisible: false,
    pdfMode: 'crop',
    zoom: 1.0,
    lastRenderedQId: null,
    reviewTopic: assunto
  };
  switchView('solver');
}

function renderSolverReviewBar() {
  const bar = document.getElementById('solver-review-bar');
  const assunto = STATE.session.reviewTopic;
  if (!assunto) {
    bar.classList.add('hidden');
    return;
  }
  const intervals = STATE.user.srs.intervals || [1, 7, 15, 30, 60, 90];
  const cur = STATE.user.srs.items[assunto];
  const curStage = cur ? cur.stage : 0;
  const nextStage = Math.min(curStage + 1, intervals.length - 1);
  const sameGap = intervals[curStage] || 1;
  const nextGap = intervals[nextStage] || 30;
  const doneInSession = STATE.session.questionIds.filter(id => STATE.user.answers[id]).length;
  const hitsInSession = STATE.session.questionIds.filter(id => STATE.user.answers[id]?.correct).length;
  let slowInSession = 0, errInSession = 0;
  for (const id of STATE.session.questionIds) {
    const qItem = getQuestionById(id);
    const aItem = STATE.user.answers[id];
    if (!qItem || !aItem) continue;
    const dg = classifyAnswerPerformance(qItem, aItem);
    if (!aItem.correct) errInSession++;
    if (dg.code === 'slow_correct') slowInSession++;
  }
  let autoHint = '';
  if (doneInSession > 0) {
    const sessionAcc = Math.round((hitsInSession / doneInSession) * 100);
    if (sessionAcc < 60) autoHint = ' · 💡 Sugestão pelos resultados: <strong>❌ Esqueci (+1d)</strong>';
    else if (sessionAcc < 80 || slowInSession >= Math.ceil(doneInSession / 2)) autoHint = ` · 💡 Sugestão pelos tempos: <strong>⚠️ Esforço (+${sameGap}d)</strong>`;
    else autoHint = ` · 💡 Sugestão pelos tempos: <strong>✅ Dominei (+${nextGap}d)</strong>`;
  }

  bar.classList.remove('hidden');
  bar.innerHTML = `
    <div>
      <strong>🔁 Mini-Treino de Revisão Espaçada: ${assunto}</strong>
      <div class="muted">${doneInSession}/${STATE.session.questionIds.length} respondidas nesta sessão (${hitsInSession} acertos)${autoHint}</div>
    </div>
    <div class="srs-rate-group">
      <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(assunto)}')">📖 Ver Resumo</button>
      <button class="btn btn-xs btn-danger" onclick="completeTopicReview('${escapeAttr(assunto)}','dificil'); switchView('reviews');">❌ Esqueci (+${intervals[0]}d)</button>
      <button class="btn btn-xs btn-warning" onclick="completeTopicReview('${escapeAttr(assunto)}','medio'); switchView('reviews');">⚠️ Esforço (+${sameGap}d)</button>
      <button class="btn btn-xs btn-success" onclick="completeTopicReview('${escapeAttr(assunto)}','facil'); switchView('reviews');">✅ Dominei (+${nextGap}d)</button>
    </div>
  `;
}

// ---------------- Summaries Reader & Modal ----------------

function renderSummaryHtml(assunto, inModal = false) {
  const s = STATE.resumos[assunto];
  if (!s) return `<p class="muted">Resumo não encontrado para "${assunto}".</p>`;

  const freq = STATE.topicFrequency[assunto] || 0;
  const stats = getTopicStats(assunto);
  const srsItem = STATE.user.srs.items[assunto];
  const intervals = STATE.user.srs.intervals || [1, 7, 15, 30, 60, 90];
  const today = todayStr();
  const medList = getMedListForDiscipline(s.disciplina);
  const relatedDeepCaps = (STATE.deepChaptersList || []).filter(c => c.assunto_enem === assunto);

  let srsBlock = '';
  if (!srsItem) {
    srsBlock = `
      <button class="btn btn-sm btn-primary" onclick="enrollTopicInSrs('${escapeAttr(assunto)}')">
        ✅ Marcar como Estudado Hoje (Revisar em ${intervals[0]}d)
      </button>
    `;
  } else {
    const diff = daysBetween(today, srsItem.nextReview);
    const curStage = Math.min(srsItem.stage, intervals.length - 1);
    const nextStage = Math.min(curStage + 1, intervals.length - 1);
    const statusLabel = diff < 0
      ? `🔴 Revisão atrasada há ${Math.abs(diff)}d`
      : diff === 0
        ? `🟡 Revisão vence HOJE!`
        : `🟢 Próxima revisão em ${diff}d (${formatDateBR(srsItem.nextReview)})`;
    srsBlock = `
      <span class="badge ${diff <= 0 ? 'badge-dificil' : 'badge-facil'}">${statusLabel} · R${curStage + 1} (${intervals[curStage]}d)</span>
      ${diff <= 0 ? `
        <button class="btn btn-xs btn-danger" onclick="completeTopicReview('${escapeAttr(assunto)}','dificil')">❌ Esqueci (+${intervals[0]}d)</button>
        <button class="btn btn-xs btn-warning" onclick="completeTopicReview('${escapeAttr(assunto)}','medio')">⚠️ Esforço (+${intervals[curStage]}d)</button>
        <button class="btn btn-xs btn-success" onclick="completeTopicReview('${escapeAttr(assunto)}','facil')">✅ Dominei (+${intervals[nextStage]}d)</button>
      ` : ''}
    `;
  }

  return `
    <div class="sum-header">
      <div>
        <div class="flex-row gap-8">
          <span class="badge badge-${s.area}">${s.area} · ${s.disciplina}</span>
          <span class="badge badge-primary">Caiu ${freq}x no ENEM (2016–2026)</span>
          <span class="badge badge-info">${stats.acc === null ? `0/${stats.total} respondidas` : `Seu acerto: ${stats.acc}% (${stats.hits}/${stats.done})`}</span>
        </div>
        <h3>${assunto}</h3>
      </div>
      <div class="sum-actions">
        ${srsBlock}
        <button class="btn btn-sm btn-secondary" onclick="startReviewMiniSession('${escapeAttr(assunto)}', 5)">✏️ Mini-Treino (5q)</button>
        <button class="btn btn-sm btn-secondary" onclick="closeSummaryModal(); startFilteredSession({ assunto: '${escapeAttr(assunto)}' }, '${escapeAttr(assunto)}')">Todas as ${stats.total}q →</button>
      </div>
    </div>

    <div class="sum-central-box">
      <strong>🎯 Síntese Central:</strong> ${s.resumo_central}
    </div>

    <div class="sum-block">
      <div class="sum-block-title">🧠 Conceitos-Chave Essenciais</div>
      <div class="concept-grid">
        ${(s.conceitos_chave || []).map(c => `
          <div class="concept-card">
            <strong>${c.termo}</strong>
            ${c.explicacao}
          </div>
        `).join('')}
      </div>
    </div>

    <div class="sum-block">
      <div class="sum-block-title">📐 Fórmulas, Esquemas e Regras de Ouro</div>
      <div class="formula-list">
        ${(s.formulas_ou_esquemas || []).map(f => `<div class="formula-item">${f}</div>`).join('')}
      </div>
    </div>

    <div class="sum-block">
      <div class="sum-block-title">📝 Como Esse Assunto Cai no ENEM</div>
      <div class="concept-card">${s.como_cai_no_enem}</div>
    </div>

    <div class="sum-block">
      <div class="sum-block-title">⚠️ Pegadinhas Clássicas (Proteja sua nota TRI!)</div>
      <ul class="trap-list">
        ${(s.pegadinhas_classicas || []).map(p => `<li>• ${p}</li>`).join('')}
      </ul>
    </div>

    <div class="med-tip-box">
      <strong>🩺 Dica Estratégica Medicina:</strong> ${s.dica_medicina}
    </div>

    ${(relatedDeepCaps.length || medList) ? `
      <div class="sum-pdfs-box mt-20">
        <div class="sum-block-title" style="margin-bottom:4px">📘 Quer se aprofundar? Resumos Aprofundados feitos a partir dos seus PDFs</div>
        <div class="muted" style="font-size:0.78rem">Abra o resumo aprofundado baseado na sua apostila ou acesse o caderno de questões MED:</div>
        <div class="sum-pdfs-grid">
          ${relatedDeepCaps.map(c => `
            <button type="button" class="pdf-chip-link" onclick="${inModal ? `openDeepChapterModal('${escapeAttr(c.id)}')` : `openDeepChapterInTab('${escapeAttr(c.id)}')`}">
              📘 Cap. ${c.ordem} — ${escapeHtml(c.titulo)} →
            </button>
          `).join('')}
          ${medList ? `
            <a class="pdf-chip-link is-med" href="${materialPdfUrl(medList.pasta, medList.arquivo)}" target="_blank" rel="noopener">
              🩺 Questões Sugeridas MED — ${escapeHtml(medList.disciplina)} ↗
            </a>
          ` : ''}
        </div>
      </div>
    ` : ''}
  `;
}

function renderDeepChapterHtml(capId, inModal = false, highlightSecId = null) {
  const c = STATE.deepChapterMap?.get(capId);
  if (!c) return `<p class="muted">Resumo aprofundado não encontrado.</p>`;

  const medList = getMedListForDiscipline(c.disciplina);
  const containerId = inModal ? 'summary-modal-body' : 'deep-reader';
  const hasQuickSummary = Boolean(c.assunto_enem && STATE.resumos?.[c.assunto_enem]);
  const secs = Array.isArray(c.secoes) ? c.secoes : [];

  return `
    <div class="sum-header">
      <div>
        <div class="flex-row gap-8">
          <span class="badge badge-${c.area}">${c.area} · ${escapeHtml(c.disciplina)}</span>
          <span class="badge badge-primary">Cap. ${c.ordem}</span>
          ${c.total_paginas ? `<span class="badge badge-info">${c.total_paginas} págs no PDF</span>` : ''}
          ${c.professor ? `<span class="muted" style="font-size:0.78rem">👩‍🏫 ${escapeHtml(c.professor)}</span>` : ''}
        </div>
        <h3>${escapeHtml(c.titulo)}</h3>
        <div class="muted" style="font-size:0.8rem;margin-top:4px">
          Baseado diretamente no seu PDF: <strong>${escapeHtml(c.arquivo)}</strong>
          ${c.assunto_enem ? ` · Assunto ENEM: <strong>${escapeHtml(c.assunto_enem)}</strong>` : ''}
        </div>
      </div>
      <div class="sum-actions">
        <a class="btn btn-sm btn-primary" href="${materialPdfUrl(c.pasta, c.arquivo)}" target="_blank" rel="noopener">📄 Abrir PDF Original ↗</a>
        ${hasQuickSummary ? `<button type="button" class="btn btn-sm btn-secondary" onclick="${inModal ? `openSummaryModal('${escapeAttr(c.assunto_enem)}')` : `openSummaryInTab('${escapeAttr(c.assunto_enem)}')`}">📖 Ver Resumo Rápido</button>` : ''}
        ${medList ? `<a class="btn btn-sm btn-secondary" href="${materialPdfUrl(medList.pasta, medList.arquivo)}" target="_blank" rel="noopener">🩺 Lista MED ↗</a>` : ''}
      </div>
    </div>

    ${c.visao_geral ? `
      <div class="sum-central-box">
        <strong>🎯 Visão Geral do Capítulo (conforme sua apostila):</strong> ${escapeHtml(c.visao_geral)}
      </div>
    ` : ''}

    ${secs.length ? `
      <div class="sum-toc">
        <div class="sum-toc-label">📑 Índice Real do seu PDF (${secs.length} seções — clique para saltar direto):</div>
        ${secs.map((sec, idx) => {
          const sid = sec.id || `sec-${idx}`;
          const pgTag = sec.pagina ? ` · p.${sec.pagina}` : '';
          return `<button type="button" class="sum-toc-pill" onclick="scrollToSummarySection('${containerId}', '${escapeAttr(sid)}')">${escapeHtml(sec.titulo)}${pgTag}</button>`;
        }).join('')}
      </div>
    ` : ''}

    ${secs.length ? `
      <div class="sum-block">
        <div class="sum-block-title">📘 Resumo Aprofundado por Seção do PDF</div>
        ${secs.map((sec, idx) => {
          const sid = sec.id || `sec-${idx}`;
          const isHL = highlightSecId && sid === highlightSecId;
          const pgUrl = materialPdfUrl(c.pasta, c.arquivo, sec.pagina || null);
          return `
            <div class="sum-detail-card ${isHL ? 'sec-highlight-pulse' : ''}" data-sec-id="${escapeAttr(sid)}">
              <div class="sum-detail-head">
                <h4>${escapeHtml(sec.titulo)}</h4>
                ${sec.pagina ? `<a class="pdf-chip-link" href="${pgUrl}" target="_blank" rel="noopener" style="padding:3px 9px;font-size:0.74rem">📄 Ver pág. ${sec.pagina} no PDF ↗</a>` : ''}
              </div>
              ${sec.resumo ? `<p>${escapeHtml(sec.resumo)}</p>` : ''}
              ${Array.isArray(sec.pontos_chave) && sec.pontos_chave.length ? `
                <ul class="sum-detail-list">
                  ${sec.pontos_chave.map(pt => `<li>${escapeHtml(pt)}</li>`).join('')}
                </ul>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    ` : ''}

    ${c.tabela_sintese && Array.isArray(c.tabela_sintese.colunas) ? `
      <div class="sum-block">
        <div class="sum-block-title">📊 ${escapeHtml(c.tabela_sintese.titulo || 'Quadro Comparativo do Capítulo')}</div>
        <div class="sum-detail-card" style="padding:10px 12px">
          <div class="table-wrap">
            <table class="sum-detail-table" style="margin-top:0">
              <thead><tr>${c.tabela_sintese.colunas.map(col => `<th>${escapeHtml(col)}</th>`).join('')}</tr></thead>
              <tbody>${(c.tabela_sintese.linhas || []).map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
            </table>
          </div>
        </div>
      </div>
    ` : ''}

    ${Array.isArray(c.pontos_de_atencao) && c.pontos_de_atencao.length ? `
      <div class="sum-block">
        <div class="sum-block-title">⚠️ Pontos de Atenção Destacados nesta Apostila</div>
        <ul class="trap-list">
          ${c.pontos_de_atencao.map(p => `<li>• ${escapeHtml(p)}</li>`).join('')}
        </ul>
      </div>
    ` : ''}
  `;
}

function scrollToSummarySection(containerId, secId) {
  if (!secId) return;
  const container = document.getElementById(containerId);
  if (!container) return;
  const el = container.querySelector(`[data-sec-id="${secId}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('sec-highlight-pulse');
  void el.offsetWidth;
  el.classList.add('sec-highlight-pulse');
}

function setSummariesMode(mode) {
  if (mode === 'aprofundados' || mode === 'biblioteca' || mode === 'resumos') {
    STATE.summariesMode = mode;
  } else {
    STATE.summariesMode = 'resumos';
  }
  document.getElementById('btn-sum-mode-resumos')?.classList.toggle('active', STATE.summariesMode === 'resumos');
  document.getElementById('btn-sum-mode-aprofundados')?.classList.toggle('active', STATE.summariesMode === 'aprofundados');
  document.getElementById('btn-sum-mode-biblioteca')?.classList.toggle('active', STATE.summariesMode === 'biblioteca');
  document.getElementById('summaries-resumos-wrap')?.classList.toggle('hidden', STATE.summariesMode !== 'resumos');
  document.getElementById('summaries-deep-wrap')?.classList.toggle('hidden', STATE.summariesMode !== 'aprofundados');
  document.getElementById('summaries-library-wrap')?.classList.toggle('hidden', STATE.summariesMode !== 'biblioteca');
  const sortEl = document.getElementById('sum-sort');
  if (sortEl) sortEl.classList.toggle('hidden', STATE.summariesMode !== 'resumos');
  renderSummariesView();
}

function renderDeepSummariesView() {
  const areaFlt = document.getElementById('sum-area-filter').value;
  const discFlt = document.getElementById('sum-disc-filter').value;
  const search = normalizeMatchText(document.getElementById('sum-search').value.trim());

  let list = (STATE.deepChaptersList || []).slice();
  if (areaFlt !== 'all') list = list.filter(c => c.area === areaFlt);
  if (discFlt !== 'all') list = list.filter(c => c.disciplina === discFlt);
  if (search) {
    list = list.filter(c => {
      const secHay = (c.secoes || []).map(sc => `${sc.titulo} ${(sc.palavras_chave || []).join(' ')}`).join(' ');
      const hay = normalizeMatchText(`${c.disciplina} ${c.titulo} ${c.arquivo} ${c.assunto_enem || ''} ${c.visao_geral || ''} ${(c.palavras_chave || []).join(' ')} ${secHay}`);
      return hay.includes(search);
    });
  }

  document.getElementById('deep-list-count').textContent = `${list.length} capítulos`;

  if (!list.length) {
    document.getElementById('deep-chapter-list').innerHTML = `<p class="muted" style="padding:10px">Nenhum capítulo encontrado para este filtro.</p>`;
    document.getElementById('deep-reader').innerHTML = `<p class="muted">Ajuste o filtro ou a busca acima.</p>`;
    return;
  }

  if (!STATE.selectedDeepChapterId || !list.some(c => c.id === STATE.selectedDeepChapterId)) {
    STATE.selectedDeepChapterId = list[0].id;
  }

  const groups = new Map();
  for (const c of list) {
    if (!groups.has(c.disciplina)) groups.set(c.disciplina, { area: c.area, items: [] });
    groups.get(c.disciplina).items.push(c);
  }

  const html = [];
  for (const [discName, grp] of groups.entries()) {
    html.push(`<div class="sum-disc-group-header area-${grp.area}"><span>${escapeHtml(discName)}</span><span class="badge badge-${grp.area}">${grp.area} · ${grp.items.length}</span></div>`);
    for (const c of grp.items) {
      const isActive = c.id === STATE.selectedDeepChapterId;
      const secCount = Array.isArray(c.secoes) ? c.secoes.length : 0;
      html.push(`
        <button class="sum-item ${isActive ? 'active' : ''}" onclick="selectDeepChapter('${escapeAttr(c.id)}')">
          <div class="sum-item-top">
            <span class="sum-item-name">Cap. ${c.ordem} · ${escapeHtml(c.titulo)}</span>
          </div>
          <div class="sum-item-meta">
            <span>📘 ${secCount} seções</span>
            <span>${c.total_paginas ? `${c.total_paginas} págs` : 'PDF'}</span>
          </div>
        </button>
      `);
    }
  }

  document.getElementById('deep-chapter-list').innerHTML = html.join('');
  document.getElementById('deep-reader').innerHTML = renderDeepChapterHtml(STATE.selectedDeepChapterId, false);
}

function selectDeepChapter(capId) {
  STATE.selectedDeepChapterId = capId;
  renderDeepSummariesView();
}

function renderCursinhoLibrary() {
  const wrap = document.getElementById('summaries-library-wrap');
  if (!wrap) return;
  const mat = STATE.materiais;
  if (!mat) {
    wrap.innerHTML = `<div class="card"><p class="muted">Índice de PDFs do cursinho ainda não carregado.</p></div>`;
    return;
  }

  const areaFlt = document.getElementById('sum-area-filter').value;
  const discFlt = document.getElementById('sum-disc-filter').value;
  const search = normalizeMatchText(document.getElementById('sum-search').value.trim());

  const medLists = (mat.questoes_sugeridas_med || []).filter(item => {
    if (discFlt !== 'all' && item.disciplina !== discFlt) return false;
    if (search && !normalizeMatchText(`${item.disciplina} ${item.titulo} ${item.arquivo}`).includes(search)) return false;
    return true;
  });

  const blocks = [];

  if (!STATE.hasLocalServer) {
    blocks.push(`
      <div class="tri-alert info mb-16">
        <strong>☁️ Modo Web (GitHub Pages):</strong> todas as <strong>2.035 questões oficiais</strong>, <strong>Simulados</strong>, <strong>65 Resumos ENEM</strong> e <strong>264 Resumos Aprofundados</strong> funcionam 100% online aqui! Os 298 PDFs originais do cursinho ficam guardados apenas no seu PC (use os botões <strong>📘 Resumo</strong> abaixo para estudar cada capítulo pelo celular).
      </div>
    `);
  }

  if (medLists.length && areaFlt === 'all') {
    blocks.push(`
      <div class="lib-med-banner">
        <div class="card-header" style="margin-bottom:4px">
          <h3>🩺 Listas de Questões Sugeridas Medicina (${medLists.length} PDFs)</h3>
          <span class="badge badge-medio">Seleção dos Professores · Estratégia MED</span>
        </div>
        <p class="muted" style="font-size:0.84rem">Cada PDF abaixo reúne os links diretos dos cadernos de questões selecionadas por capítulo e professor para quem busca Medicina.</p>
        <div class="lib-med-grid">
          ${medLists.map(m => `
            <a class="lib-pdf-item" href="${materialPdfUrl(m.pasta, m.arquivo)}" target="_blank" rel="noopener">
              <div>
                <div class="lib-pdf-name">📋 ${escapeHtml(m.disciplina)}</div>
                <div class="lib-pdf-meta">${escapeHtml(m.arquivo)} · ${m.tamanho_mb} MB</div>
              </div>
              <span class="badge badge-medio">Abrir ↗</span>
            </a>
          `).join('')}
        </div>
      </div>
    `);
  }

  const renderLibRow = (f, badgeCls) => {
    const deepCap = STATE.deepByFileMap?.get(`${f.pasta}/${f.arquivo}`);
    return `
      <div class="lib-pdf-item">
        <a href="${materialPdfUrl(f.pasta, f.arquivo)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;flex:1;min-width:0">
          <div class="lib-pdf-name">${f.ordem ? `${f.ordem}. ` : ''}${escapeHtml(f.titulo)}</div>
          <div class="lib-pdf-meta">${f.tipo === 'lista_enem' ? '📝 Lista ENEM · ' : f.tipo === 'redacao' ? '✍️ Apostila Redação · ' : '📘 Apostila · '}${f.tamanho_mb} MB</div>
        </a>
        <div class="lib-pdf-actions">
          ${deepCap ? `<button type="button" class="btn btn-xs btn-secondary" onclick="openDeepChapterInTab('${escapeAttr(deepCap.id)}')" title="Ler resumo aprofundado feito a partir deste PDF">📘 Resumo</button>` : ''}
          <a class="badge ${badgeCls}" href="${materialPdfUrl(f.pasta, f.arquivo)}" target="_blank" rel="noopener" style="text-decoration:none">PDF ↗</a>
        </div>
      </div>
    `;
  };

  for (const [discName, discObj] of Object.entries(mat.por_disciplina || {})) {
    if (areaFlt !== 'all' && discObj.area !== areaFlt) continue;
    if (discFlt !== 'all' && discName !== discFlt) continue;

    const files = (discObj.arquivos || []).filter(f => {
      if (!search) return true;
      return normalizeMatchText(`${discName} ${f.titulo} ${f.arquivo}`).includes(search);
    });
    if (!files.length) continue;

    const medForDisc = getMedListForDiscipline(discName);
    blocks.push(`
      <div class="card lib-disc-section">
        <div class="card-header">
          <div class="flex-row gap-8">
            <span class="badge badge-${discObj.area}">${discObj.area}</span>
            <h3>${escapeHtml(discName)} (${files.length} PDFs)</h3>
          </div>
          ${medForDisc ? `<a class="btn btn-xs btn-secondary" href="${materialPdfUrl(medForDisc.pasta, medForDisc.arquivo)}" target="_blank" rel="noopener">🩺 Questões Sugeridas MED ↗</a>` : ''}
        </div>
        <div class="lib-pdf-grid">
          ${files.map(f => renderLibRow(f, f.tipo === 'lista_enem' ? 'badge-info' : 'badge-primary')).join('')}
        </div>
      </div>
    `);
  }

  const redFiles = (mat.redacao || []).filter(f => {
    if (areaFlt !== 'all' && areaFlt !== 'RED' && areaFlt !== 'LC') return false;
    if (discFlt !== 'all' && discFlt !== 'Redação') return false;
    if (search && !normalizeMatchText(`Redação ${f.titulo} ${f.arquivo}`).includes(search)) return false;
    return true;
  });
  if (redFiles.length) {
    blocks.push(`
      <div class="card lib-disc-section">
        <div class="card-header">
          <div class="flex-row gap-8">
            <span class="badge badge-RED">RED</span>
            <h3>✍️ Redação — Curso Completo (${redFiles.length} PDFs)</h3>
          </div>
        </div>
        <div class="lib-pdf-grid">
          ${redFiles.map(f => renderLibRow(f, 'badge-RED')).join('')}
        </div>
      </div>
    `);
  }

  wrap.innerHTML = blocks.length
    ? blocks.join('')
    : `<div class="card"><p class="muted">Nenhum PDF encontrado para este filtro/busca.</p></div>`;
}

function renderSummariesView() {
  if (STATE.summariesMode === 'biblioteca') {
    renderCursinhoLibrary();
    return;
  }
  if (STATE.summariesMode === 'aprofundados') {
    renderDeepSummariesView();
    return;
  }
  const areaFlt = document.getElementById('sum-area-filter').value;
  const discFlt = document.getElementById('sum-disc-filter').value;
  const sortMode = document.getElementById('sum-sort').value;
  const search = normalizeMatchText(document.getElementById('sum-search').value.trim());
  const today = todayStr();

  const areaRank = { CN: 1, MT: 2, CH: 3, LC: 4 };
  const discOrder = {};
  let dIdx = 0;
  for (const aCode of ['CN', 'MT', 'CH', 'LC']) {
    const aObj = STATE.taxonomia?.[aCode];
    if (!aObj) continue;
    for (const dName of Object.keys(aObj.disciplinas || {})) {
      discOrder[dName] = dIdx++;
    }
  }

  let list = getAvailableSummaryTopics();
  const totalStudied = list.filter(t => STATE.user.srs.items[t.assunto]).length;

  if (areaFlt !== 'all') list = list.filter(t => t.area === areaFlt);
  if (discFlt !== 'all') list = list.filter(t => t.disciplina === discFlt);
  if (search) {
    list = list.filter(t => {
      const hay = normalizeMatchText(`${t.assunto} ${t.disciplina} ${t.data.resumo_central}`);
      return hay.includes(search);
    });
  }

  if (sortMode === 'disciplina') {
    list.sort((a, b) =>
      ((areaRank[a.area] || 9) - (areaRank[b.area] || 9)) ||
      ((discOrder[a.disciplina] ?? 99) - (discOrder[b.disciplina] ?? 99)) ||
      (b.freq - a.freq)
    );
  } else if (sortMode === 'unstudied') {
    list.sort((a, b) => {
      const sa = STATE.user.srs.items[a.assunto] ? 1 : 0;
      const sb = STATE.user.srs.items[b.assunto] ? 1 : 0;
      return (sa - sb) || ((discOrder[a.disciplina] ?? 99) - (discOrder[b.disciplina] ?? 99)) || (b.freq - a.freq);
    });
  } else {
    list.sort((a, b) => (b.freq - a.freq) || a.assunto.localeCompare(b.assunto));
  }

  document.getElementById('sum-list-count').textContent = `${list.length} assuntos`;
  document.getElementById('sum-studied-count').textContent = `${totalStudied} no ciclo SRS`;

  if (!STATE.selectedSummaryTopic || !list.some(t => t.assunto === STATE.selectedSummaryTopic)) {
    STATE.selectedSummaryTopic = list[0]?.assunto || null;
  }

  const listEl = document.getElementById('sum-topic-list');
  if (!list.length) {
    listEl.innerHTML = `<p class="muted" style="padding:10px">Nenhum assunto encontrado para este filtro.</p>`;
    document.getElementById('sum-reader').innerHTML = `<p class="muted">Ajuste o filtro ou a busca à esquerda.</p>`;
    return;
  }

  const renderItem = (t, hideDiscBadge) => {
    const srs = STATE.user.srs.items[t.assunto];
    let srsTag = '<span class="muted">Não iniciado</span>';
    if (srs) {
      const diff = daysBetween(today, srs.nextReview);
      if (diff <= 0) srsTag = `<span style="color:var(--danger);font-weight:700">🔁 Revisar hoje!</span>`;
      else srsTag = `<span style="color:var(--success);font-weight:700">✓ R${srs.stage + 1} em ${diff}d</span>`;
    }
    const isActive = t.assunto === STATE.selectedSummaryTopic;
    return `
      <button class="sum-item ${isActive ? 'active' : ''}" onclick="selectSummaryTopic('${escapeAttr(t.assunto)}')">
        <div class="sum-item-top">
          ${hideDiscBadge ? `<span class="sum-item-name">${t.assunto}</span>` : `<span class="badge badge-${t.area}">${t.area} · ${t.disciplina}</span>`}
          <span class="muted"><strong>${t.freq}q</strong></span>
        </div>
        ${hideDiscBadge ? '' : `<div class="sum-item-name">${t.assunto}</div>`}
        <div class="sum-item-meta">${srsTag}<span>📖 Síntese ENEM</span></div>
      </button>
    `;
  };

  if (sortMode === 'disciplina') {
    const groups = new Map();
    for (const t of list) {
      if (!groups.has(t.disciplina)) groups.set(t.disciplina, { area: t.area, items: [] });
      groups.get(t.disciplina).items.push(t);
    }
    const html = [];
    for (const [discName, grp] of groups.entries()) {
      html.push(`<div class="sum-disc-group-header area-${grp.area}"><span>${discName}</span><span class="badge badge-${grp.area}">${grp.area} · ${grp.items.length}</span></div>`);
      for (const t of grp.items) html.push(renderItem(t, true));
    }
    listEl.innerHTML = html.join('');
  } else {
    listEl.innerHTML = list.map(t => renderItem(t, false)).join('');
  }

  document.getElementById('sum-reader').innerHTML = renderSummaryHtml(STATE.selectedSummaryTopic, false);
}

function selectSummaryTopic(assunto) {
  STATE.selectedSummaryTopic = assunto;
  renderSummariesView();
}

function openSummaryModal(assunto) {
  if (!STATE.resumos[assunto]) return;
  const badge = document.querySelector('#summary-modal .modal-top .badge');
  if (badge) badge.textContent = '📖 Resumo Rápido (Síntese ENEM)';
  document.getElementById('summary-modal-body').innerHTML = renderSummaryHtml(assunto, true);
  document.getElementById('summary-modal').classList.remove('hidden');
}

function openDeepChapterModal(capId, highlightSecId = null) {
  if (!STATE.deepChapterMap?.has(capId)) return;
  const badge = document.querySelector('#summary-modal .modal-top .badge');
  if (badge) badge.textContent = '📘 Resumo Aprofundado (Baseado no seu PDF)';
  document.getElementById('summary-modal-body').innerHTML = renderDeepChapterHtml(capId, true, highlightSecId);
  document.getElementById('summary-modal').classList.remove('hidden');
  if (highlightSecId) {
    setTimeout(() => scrollToSummarySection('summary-modal-body', highlightSecId), 60);
  }
}

function openSummaryInTab(assunto) {
  closeSummaryModal();
  STATE.selectedSummaryTopic = assunto;
  document.getElementById('sum-area-filter').value = 'all';
  populateSummaryDisciplines();
  document.getElementById('sum-disc-filter').value = 'all';
  document.getElementById('sum-search').value = '';
  setSummariesMode('resumos');
  switchView('summaries');
}

function openDeepChapterInTab(capId, highlightSecId = null) {
  closeSummaryModal();
  STATE.selectedDeepChapterId = capId;
  document.getElementById('sum-area-filter').value = 'all';
  populateSummaryDisciplines();
  document.getElementById('sum-disc-filter').value = 'all';
  document.getElementById('sum-search').value = '';
  setSummariesMode('aprofundados');
  switchView('summaries');
  if (highlightSecId) {
    setTimeout(() => scrollToSummarySection('deep-reader', highlightSecId), 90);
  }
}

function closeSummaryModal() {
  document.getElementById('summary-modal').classList.add('hidden');
}

// ---------------- Reviews (Spaced Repetition) View ----------------

function renderReviewsView() {
  const today = todayStr();
  const intervals = STATE.user.srs.intervals || [1, 7, 15, 30, 60, 90];
  document.getElementById('chk-srs-auto-enroll').checked = STATE.user.srs.autoEnroll;
  document.getElementById('srs-custom-intervals').value = intervals.join(', ');

  const allAvail = getAvailableSummaryTopics();
  const entries = getAllSrsEntries();
  const due = getDueSrsTopics();
  const upcoming = entries.filter(e => e.daysDiff > 0);
  const totalReviewsDone = entries.reduce((acc, e) => acc + (e.item.reviewsDone || 0), 0);

  updateNavReviewBadge();

  // KPIs
  document.getElementById('srs-kpi-strip').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Revisões para Hoje</div><div class="kpi-val" style="color:${due.length ? 'var(--danger)' : 'var(--success)'}">${due.length}</div></div>
    <div class="kpi-card"><div class="kpi-label">Agendadas (Futuras)</div><div class="kpi-val" style="color:var(--primary)">${upcoming.length}</div></div>
    <div class="kpi-card"><div class="kpi-label">Revisões Concluídas</div><div class="kpi-val" style="color:var(--success)">${totalReviewsDone}</div></div>
    <div class="kpi-card"><div class="kpi-label">Assuntos no Ciclo</div><div class="kpi-val">${entries.length} / ${allAvail.length}</div></div>
  `;

  // Due Today Queue
  document.getElementById('srs-due-count').textContent = due.length;
  const dueWrap = document.getElementById('srs-due-list');
  if (!due.length) {
    dueWrap.innerHTML = entries.length === 0
      ? `<p class="muted">Nenhum assunto no seu ciclo ainda! Vá em <strong>📚 Resumos</strong> e clique em <strong>Marcar como Estudado Hoje</strong> (ou simplesmente comece a resolver questões no Plano de Estudos que os assuntos entram automaticamente no ciclo!).</p>`
      : `<div class="tri-alert good">🎉 <strong>Parabéns! Você zerou todas as revisões de hoje!</strong> Continue avançando em novos assuntos na aba 📚 Resumos ou na sua Missão de Hoje.</div>`;
  } else {
    dueWrap.innerHTML = due.map(e => {
      const curStage = Math.min(e.item.stage, intervals.length - 1);
      const nextStage = Math.min(curStage + 1, intervals.length - 1);
      const sameGap = intervals[curStage] || 1;
      const nextGap = intervals[nextStage] || 30;
      const stats = getTopicStats(e.assunto);
      const isOverdue = e.daysDiff < 0;
      const statusBadge = isOverdue
        ? `<span class="badge badge-dificil">🔴 Atrasada há ${Math.abs(e.daysDiff)} dia(s)</span>`
        : `<span class="badge badge-medio">🟡 Vence Hoje</span>`;

      const stepsHtml = intervals.map((d, idx) => {
        const cls = idx < curStage ? 'done' : idx === curStage ? 'current' : '';
        return `<span class="srs-step-pill ${cls}">R${idx + 1}: ${d}d</span>`;
      }).join('<span class="muted">→</span>');

      return `
        <div class="srs-due-card ${isOverdue ? 'overdue' : ''}">
          <div class="srs-due-head">
            <div>
              <div class="flex-row gap-8">
                ${statusBadge}
                <span class="badge badge-${e.area}">${e.area} · ${e.disciplina}</span>
                <span class="badge badge-info">Caiu ${e.freq}x no ENEM</span>
                ${stats.acc !== null ? `<span class="badge ${stats.acc >= 75 ? 'badge-facil' : stats.acc >= 50 ? 'badge-medio' : 'badge-dificil'}">Acerto: ${stats.acc}% (${stats.hits}/${stats.done})</span>` : ''}
              </div>
              <div class="srs-due-title">${e.assunto}</div>
            </div>
            <div class="flex-row gap-8">
              <button class="btn btn-sm btn-secondary" onclick="openSummaryModal('${escapeAttr(e.assunto)}')">📖 Ler Resumo</button>
              <button class="btn btn-sm btn-primary" onclick="startReviewMiniSession('${escapeAttr(e.assunto)}', 5)">✏️ Revisar com 5 Questões</button>
            </div>
          </div>

          <div class="srs-curve-steps">${stepsHtml}</div>

          <div class="srs-due-footer">
            <span class="muted">Estudado em ${formatDateBR(e.item.firstStudied)} · Revisões feitas: <strong>${e.item.reviewsDone || 0}</strong></span>
            <div class="srs-rate-group">
              <span class="muted">Concluir revisão:</span>
              <button class="btn btn-xs btn-danger" onclick="completeTopicReview('${escapeAttr(e.assunto)}', 'dificil')">❌ Esqueci (+${intervals[0]}d)</button>
              <button class="btn btn-xs btn-warning" onclick="completeTopicReview('${escapeAttr(e.assunto)}', 'medio')">⚠️ Esforço (+${sameGap}d)</button>
              <button class="btn btn-xs btn-success" onclick="completeTopicReview('${escapeAttr(e.assunto)}', 'facil')">✅ Dominei (+${nextGap}d)</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // Time-Based Priority Recommendations in Reviews View
  const timeRecWrap = document.getElementById('srs-time-recommendations');
  const poolAll = getPoolForLang('all', false);
  const urgentTopics = computeTopicDiagnostics(poolAll)
    .filter(t => t.done > 0 && t.urgency >= 35)
    .sort((a, b) => (b.urgency - a.urgency) || (b.incidence - a.incidence))
    .slice(0, 6);

  const isReviewedToday = (assunto) => {
    const it = STATE.user.srs.items[assunto];
    return Boolean(it && Array.isArray(it.history) && it.history.some(h => h.date === today && h.result !== 'estudado'));
  };

  const pendingUrgent = urgentTopics.filter(t => !isReviewedToday(t.assunto));
  const doneTodayUrgent = urgentTopics.filter(t => isReviewedToday(t.assunto));
  const tomorrowStr = addDays(today, intervals[0] || 1);

  if (!urgentTopics.length) {
    timeRecWrap.innerHTML = `<p class="muted">Cronometre suas questões com o botão <strong>▶ Iniciar Questão</strong> na aba <strong>✏️ Questões</strong>. O sistema identificará automaticamente onde você errou devagar (lacuna), errou rápido (chute) ou acertou devagar (insegurança) para priorizar suas revisões.</p>`;
  } else {
    let htmlParts = [];
    if (!pendingUrgent.length) {
      htmlParts.push(`<div class="tri-alert good">✅ <strong>Todas as recomendações prioritárias pelo tempo já foram revisadas hoje!</strong> Elas voltarão automaticamente na próxima data da sua curva SRS.</div>`);
    } else {
      htmlParts.push(`<div class="days-grid">` + pendingUrgent.map(t => {
        const srsItem = STATE.user.srs.items[t.assunto];
        const curStage = srsItem ? Math.min(srsItem.stage, intervals.length - 1) : 0;
        const nextStage = Math.min(curStage + 1, intervals.length - 1);
        const sameGap = intervals[curStage];
        const nextGap = intervals[nextStage];
        const alreadyTomorrow = srsItem && srsItem.nextReview === tomorrowStr;
        const scheduleCtrl = alreadyTomorrow
          ? `<span class="badge badge-info" title="Já está na fila de amanhã">📅 Agendado p/ amanhã</span>`
          : `<button class="btn btn-xs btn-secondary" onclick="enrollTopicInSrs('${escapeAttr(t.assunto)}')" title="Agendar revisão para amanhã">+ Amanhã</button>`;

        return `
          <div class="due-card" style="flex-direction:column;align-items:stretch;gap:10px">
            <div class="flex-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
              <div class="wrong-item-info">
                <div class="flex-row gap-8">
                  <span class="badge badge-${t.area}">${t.area} · ${t.disciplina}</span>
                  <span class="urgency-pill urgency-${t.urgencyTier}">${t.diagnosisLabel} (${t.urgency}/100)</span>
                </div>
                <strong>${t.assunto}</strong>
                <span class="muted">Acerto: <strong>${t.acc}%</strong> · Tempo médio: <strong>${t.avgTimeSec !== null ? formatDurationText(t.avgTimeSec) : '—'}</strong></span>
                <span class="muted" style="font-size:0.78rem">${t.diagnosisDetail}</span>
              </div>
              <div class="flex-row gap-8" style="flex-wrap:wrap">
                <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(t.assunto)}')">📖 Resumo</button>
                <button class="btn btn-xs btn-primary" onclick="startReviewMiniSession('${escapeAttr(t.assunto)}', 5)">✏️ Revisar 5q</button>
                ${scheduleCtrl}
              </div>
            </div>
            <div class="srs-rate-group" style="border-top:1px solid var(--border);padding-top:8px">
              <span class="muted" style="font-size:0.78rem">Concluir revisão agora:</span>
              <button class="btn btn-xs btn-danger" onclick="completeTopicReview('${escapeAttr(t.assunto)}', 'dificil')">❌ Esqueci (+${intervals[0]}d)</button>
              <button class="btn btn-xs btn-warning" onclick="completeTopicReview('${escapeAttr(t.assunto)}', 'medio')">⚠️ Esforço (+${sameGap}d)</button>
              <button class="btn btn-xs btn-success" onclick="completeTopicReview('${escapeAttr(t.assunto)}', 'facil')">✅ Dominei (+${nextGap}d)</button>
            </div>
          </div>
        `;
      }).join('') + `</div>`);
    }

    if (doneTodayUrgent.length) {
      htmlParts.push(`
        <div class="mt-12" style="padding:10px 14px;border-radius:10px;background:var(--success-soft);border:1px solid rgba(22,163,74,0.28);font-size:0.82rem">
          <strong style="color:var(--success)">✅ Revisados hoje (${doneTodayUrgent.length}):</strong>
          <div class="flex-row gap-8 mt-10" style="flex-wrap:wrap">
            ${doneTodayUrgent.map(t => {
              const it = STATE.user.srs.items[t.assunto];
              const nextDt = it ? formatDateBR(it.nextReview) : '';
              return `<span class="badge badge-facil">✓ ${escapeHtml(t.assunto)} · próx. ${nextDt}</span>`;
            }).join('')}
          </div>
        </div>
      `);
    }
    timeRecWrap.innerHTML = htmlParts.join('');
  }

  // 14-Day Forecast Calendar
  const dowNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const forecastHtml = [];
  for (let offset = 0; offset < 14; offset++) {
    const dtStr = addDays(today, offset);
    const dtObj = parseLocalDate(dtStr);
    const cnt = offset === 0
      ? due.length // Today includes overdue!
      : entries.filter(e => e.item.nextReview === dtStr).length;
    const cls = offset === 0 ? 'today' : cnt >= 4 ? 'busy' : '';
    forecastHtml.push(`
      <div class="forecast-day ${cls}">
        <span class="forecast-dow">${offset === 0 ? 'Hoje' : offset === 1 ? 'Amanhã' : dowNames[dtObj.getDay()]}</span>
        <span class="forecast-date">${dtStr.slice(8, 10)}/${dtStr.slice(5, 7)}</span>
        <span class="forecast-count ${cnt > 0 ? 'has-due' : 'empty'}">${cnt > 0 ? `${cnt} rev.` : '—'}</span>
      </div>
    `);
  }
  document.getElementById('srs-forecast-grid').innerHTML = forecastHtml.join('');

  // Full Schedule Table
  const filterMode = document.getElementById('srs-table-filter').value;
  const areaFilter = document.getElementById('srs-table-area').value;

  let rows = allAvail.map(t => {
    const item = STATE.user.srs.items[t.assunto] || null;
    const daysDiff = item ? daysBetween(today, item.nextReview) : null;
    return { ...t, item, daysDiff };
  });

  if (areaFilter !== 'all') rows = rows.filter(r => r.area === areaFilter);
  if (filterMode === 'enrolled') rows = rows.filter(r => r.item !== null);
  else if (filterMode === 'due') rows = rows.filter(r => r.item && r.daysDiff <= 0);
  else if (filterMode === 'upcoming') rows = rows.filter(r => r.item && r.daysDiff > 0);
  else if (filterMode === 'not_enrolled') rows = rows.filter(r => r.item === null);

  rows.sort((a, b) => {
    if (a.item && !b.item) return -1;
    if (!a.item && b.item) return 1;
    if (a.item && b.item) return (a.daysDiff - b.daysDiff) || (b.freq - a.freq);
    return b.freq - a.freq;
  });

  const tbody = document.querySelector('#srs-all-table tbody');
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted" style="text-align:center;padding:18px">Nenhum assunto neste filtro. Experimente mudar o filtro para "Todos os assuntos" ou "Ainda não iniciados".</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const stats = getTopicStats(r.assunto);
    const accStr = stats.acc === null ? '—' : `${stats.acc}% (${stats.hits}/${stats.done})`;
    if (!r.item) {
      return `
        <tr>
          <td><span class="badge badge-${r.area}">${r.area}</span></td>
          <td><strong>${r.assunto}</strong><div class="muted">${r.disciplina} · ${r.freq}q no ENEM</div></td>
          <td><span class="muted">Não iniciado</span></td>
          <td>—</td>
          <td>—</td>
          <td>—</td>
          <td>${accStr}</td>
          <td>
            <div class="flex-row gap-8">
              <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(r.assunto)}')">📖 Resumo</button>
              <button class="btn btn-xs btn-primary" onclick="enrollTopicInSrs('${escapeAttr(r.assunto)}')">+ Estudei Hoje</button>
            </div>
          </td>
        </tr>
      `;
    }
    const curStage = Math.min(r.item.stage, intervals.length - 1);
    const statusBadge = r.daysDiff < 0
      ? `<span class="badge badge-dificil">Atrasada (${Math.abs(r.daysDiff)}d)</span>`
      : r.daysDiff === 0
        ? `<span class="badge badge-medio">Hoje</span>`
        : `<span class="badge badge-facil">Em ${r.daysDiff}d</span>`;

    return `
      <tr>
        <td><span class="badge badge-${r.area}">${r.area}</span></td>
        <td><strong>${r.assunto}</strong><div class="muted">${r.disciplina} · ${r.item.reviewsDone || 0} rev.</div></td>
        <td>${statusBadge}</td>
        <td><span class="badge badge-primary">R${curStage + 1} (${intervals[curStage]}d)</span></td>
        <td>${formatDateBR(r.item.lastReviewed)}</td>
        <td><strong>${formatDateBR(r.item.nextReview)}</strong></td>
        <td>${accStr}</td>
        <td>
          <div class="flex-row gap-8">
            <button class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(r.assunto)}')">📖</button>
            <button class="btn btn-xs btn-primary" onclick="startReviewMiniSession('${escapeAttr(r.assunto)}', 5)">✏️ 5q</button>
            <button class="btn btn-xs btn-ghost-danger" onclick="removeTopicFromSrs('${escapeAttr(r.assunto)}')" title="Remover do ciclo">✕</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// ---------------- Dopamine, Habit Loop, XP, Ranks, Quests, Sound & Confetti ----------------

const MEDICAL_RANKS = [
  { level: 1,  xp: 0,     icon: '🩺', title: 'Vestibulando Focado' },
  { level: 2,  xp: 150,   icon: '📘', title: 'Calouro em Formação' },
  { level: 3,  xp: 400,   icon: '🔬', title: 'Guardião da TRI' },
  { level: 4,  xp: 800,   icon: '🧬', title: 'Residente de Base' },
  { level: 5,  xp: 1400,  icon: '⚗️', title: 'Estrategista de Natureza' },
  { level: 6,  xp: 2200,  icon: '📐', title: 'Mestre da Matemática' },
  { level: 7,  xp: 3300,  icon: '🏥', title: 'Plantonista 750+' },
  { level: 8,  xp: 4800,  icon: '🩻', title: 'Clínico 800+' },
  { level: 9,  xp: 6800,  icon: '🧠', title: 'Neuro-Aprovado' },
  { level: 10, xp: 9500,  icon: '🫀', title: 'Cirurgião do ENEM' },
  { level: 11, xp: 13000, icon: '🎖️', title: 'Jaleco Garantido' },
  { level: 12, xp: 18000, icon: '👑', title: '1º Lugar Medicina' }
];

const ACHIEVEMENTS_CATALOG = [
  { id: 'first_step',   icon: '🚀', name: 'Primeiro Passo',      desc: 'Responda sua 1ª questão do ENEM',                       check: s => s.totalAnswered >= 1 },
  { id: 'streak_3',     icon: '🔥', name: 'Chama Acesa',         desc: 'Mantenha 3 dias seguidos de ofensiva',                  check: s => s.bestStreak >= 3 },
  { id: 'streak_7',     icon: '💎', name: 'Hábito de Aço',       desc: 'Complete 7 dias seguidos de estudo',                    check: s => s.bestStreak >= 7 },
  { id: 'streak_30',    icon: '👑', name: 'Mês Imbatível',       desc: 'Alcance 30 dias seguidos de ofensiva',                  check: s => s.bestStreak >= 30 },
  { id: 'fast_first',   icon: '⚡', name: 'Reflexo Cirúrgico',   desc: 'Acerte sua 1ª questão cronometrada dentro da meta TRI', check: s => s.totalFastCorrect >= 1 },
  { id: 'combo_5',      icon: '🎯', name: 'Sniper da TRI',       desc: 'Faça um Combo de 5 acertos seguidos',                   check: s => s.bestCombo >= 5 },
  { id: 'combo_10',     icon: '☄️', name: 'Mão Quente',          desc: 'Faça um Combo de 10 acertos seguidos',                  check: s => s.bestCombo >= 10 },
  { id: 'q_100',        icon: '🧪', name: 'Centurião',           desc: 'Responda 100 questões oficiais do ENEM',                check: s => s.totalAnswered >= 100 },
  { id: 'q_500',        icon: '🏥', name: 'Maratonista 500',     desc: 'Responda 500 questões oficiais do ENEM',                check: s => s.totalAnswered >= 500 },
  { id: 'q_1000',       icon: '🩺', name: 'Elite 1000',          desc: 'Responda 1.000 questões oficiais do ENEM',              check: s => s.totalAnswered >= 1000 },
  { id: 'sum_5',        icon: '📚', name: 'Leitor Estratégico',  desc: 'Marque 5 resumos como estudados no ciclo',              check: s => s.enrolledTopics >= 5 },
  { id: 'rev_10',       icon: '🧠', name: 'Mente de Elefante',   desc: 'Conclua 10 revisões periódicas (SRS)',                  check: s => s.totalReviewsDone >= 10 },
  { id: 'cn_50',        icon: '🧬', name: 'Mestre de Natureza',  desc: 'Alcance 50 acertos em Ciências da Natureza',            check: s => s.cnHits >= 50 },
  { id: 'mt_50',        icon: '📐', name: 'Mago dos Números',    desc: 'Alcance 50 acertos em Matemática',                      check: s => s.mtHits >= 50 },
  { id: 'phoenix',      icon: '🛡️', name: 'Fênix da Aprovação',  desc: 'Refaça uma questão que você errou e acerte!',           check: s => s.redeemedCount >= 1 },
  { id: 'perfect_day',  icon: '🏆', name: 'Dia Perfeito',        desc: 'Conclua todos os 3 Desafios Diários no mesmo dia',      check: s => s.perfectDaysCount >= 1 }
];

let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playSound(type, comboStep = 1) {
  if (!STATE.user.gamification.soundEnabled) return;
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const playTone = (freq, startOffset, duration, gainVal = 0.08, wave = 'sine') => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (type === 'correct') {
      const shift = Math.min(8, Math.max(0, comboStep - 1));
      const base = 523.25 * Math.pow(1.06, shift); // C5 rising smoothly with combo
      playTone(base, 0, 0.16, 0.08, 'triangle');
      playTone(base * 1.25, 0.07, 0.22, 0.09, 'triangle');
    } else if (type === 'wrong') {
      playTone(260, 0, 0.15, 0.05, 'sine');
      playTone(220, 0.09, 0.18, 0.04, 'sine');
    } else if (type === 'quest') {
      playTone(523.25, 0, 0.14, 0.08, 'triangle');
      playTone(659.25, 0.09, 0.14, 0.08, 'triangle');
      playTone(783.99, 0.18, 0.28, 0.09, 'triangle');
    } else if (type === 'levelup') {
      playTone(523.25, 0, 0.14, 0.09, 'triangle');
      playTone(659.25, 0.10, 0.14, 0.09, 'triangle');
      playTone(783.99, 0.20, 0.16, 0.09, 'triangle');
      playTone(1046.5, 0.30, 0.42, 0.11, 'triangle');
    } else if (type === 'sim_start') {
      playTone(440, 0, 0.18, 0.08, 'triangle');
      playTone(554.37, 0.14, 0.18, 0.08, 'triangle');
      playTone(659.25, 0.28, 0.32, 0.09, 'triangle');
    } else if (type === 'sim_warn') {
      playTone(880, 0, 0.18, 0.10, 'sine');
      playTone(660, 0.22, 0.20, 0.10, 'sine');
      playTone(880, 0.46, 0.26, 0.11, 'sine');
    } else if (type === 'sim_finish') {
      playTone(783.99, 0, 0.22, 0.10, 'triangle');
      playTone(659.25, 0.24, 0.22, 0.10, 'triangle');
      playTone(523.25, 0.48, 0.45, 0.11, 'triangle');
    }
  } catch (e) {}
}

function launchConfetti(count = 75) {
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  canvas.classList.remove('hidden');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');
  const colors = ['#0d9488', '#14b8a6', '#f59e0b', '#f97316', '#2563eb', '#ec4899', '#22c55e'];
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * canvas.width,
    y: -15 - Math.random() * 140,
    w: 6 + Math.random() * 6,
    h: 9 + Math.random() * 6,
    vx: (Math.random() - 0.5) * 4.2,
    vy: 2.8 + Math.random() * 4.5,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    color: colors[Math.floor(Math.random() * colors.length)]
  }));

  let frames = 0;
  function step() {
    frames++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = 0;
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.06;
      p.rot += p.vrot;
      if (p.y < canvas.height + 30) alive++;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (alive > 0 && frames < 150) {
      requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.classList.add('hidden');
    }
  }
  requestAnimationFrame(step);
}

function showDopamineToast(icon, title, sub, tone = 'primary') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `dopamine-toast ${tone}`;
  el.innerHTML = `
    <div class="toast-icon">${icon}</div>
    <div>
      <div class="toast-title">${title}</div>
      <div class="toast-sub">${sub}</div>
    </div>
  `;
  container.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.25s, transform 0.25s';
    el.style.opacity = '0';
    el.style.transform = 'translateX(20px)';
    setTimeout(() => el.remove(), 260);
  }, 4200);
}

function showXpFloat(text, isFire = false) {
  const anchor = document.getElementById('answer-bar') || document.querySelector('.main-content');
  const rect = anchor ? anchor.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0 };
  const el = document.createElement('div');
  el.className = `xp-float ${isFire ? 'fire' : ''}`;
  el.textContent = text;
  el.style.left = `${Math.min(window.innerWidth - 110, Math.max(110, rect.left + rect.width / 2))}px`;
  el.style.top = `${Math.max(95, Math.min(window.innerHeight - 90, rect.top + 10))}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

function getRankInfo(xp = STATE.user.gamification.xp) {
  let current = MEDICAL_RANKS[0];
  let next = MEDICAL_RANKS[1] || null;
  for (let i = 0; i < MEDICAL_RANKS.length; i++) {
    if (xp >= MEDICAL_RANKS[i].xp) {
      current = MEDICAL_RANKS[i];
      next = MEDICAL_RANKS[i + 1] || null;
    }
  }
  const span = next ? (next.xp - current.xp) : 1;
  const pct = next ? Math.min(100, Math.round(((xp - current.xp) / span) * 100)) : 100;
  return { current, next, pct, xpToNext: next ? Math.max(0, next.xp - xp) : 0 };
}

function getTodayLog() {
  const t = todayStr();
  if (!STATE.user.gamification.dailyLog[t]) {
    STATE.user.gamification.dailyLog[t] = { answered: 0, correct: 0, fastCorrect: 0, reviews: 0, summaries: 0, xp: 0 };
  }
  return STATE.user.gamification.dailyLog[t];
}

function addXp(amount, reasonText = '', isFire = false) {
  if (!amount || amount <= 0) return;
  const g = STATE.user.gamification;
  const oldRank = getRankInfo(g.xp).current;
  g.xp += amount;
  getTodayLog().xp += amount;
  const newRank = getRankInfo(g.xp).current;

  if (reasonText) showXpFloat(`+${amount} XP ${reasonText}`, isFire);
  if (newRank.level > oldRank.level) {
    playSound('levelup');
    launchConfetti(95);
    showDopamineToast(
      newRank.icon,
      `Subiu para Nível ${newRank.level}: ${newRank.title}!`,
      `Você atingiu ${g.xp.toLocaleString('pt-BR')} XP rumo à vaga em Medicina!`,
      'gold'
    );
  }
  updateGamifyTopbar();
}

function syncStreakOnLoad() {
  const g = STATE.user.gamification;
  if (!g.lastActiveDate || g.streak <= 0) return;
  const today = todayStr();
  const gap = daysBetween(g.lastActiveDate, today);
  if (gap <= 1) return; // Studied today or yesterday -> streak intact!
  if (gap === 2 && g.freezes > 0) {
    // Missed exactly 1 day -> auto-consume 1 freeze shield to protect streak!
    g.freezes--;
    g.lastActiveDate = addDays(today, -1);
    saveProgress();
    setTimeout(() => {
      showDopamineToast(
        '🛡️',
        'Escudo de Ofensiva ativado!',
        `Sua sequência de ${g.streak} dias foi protegida! Estude hoje para mantê-la acesa.`,
        'fire'
      );
    }, 600);
  } else {
    g.streak = 0;
    saveProgress();
  }
}

function recordDailyActivity() {
  const g = STATE.user.gamification;
  const today = todayStr();
  if (g.lastActiveDate === today) return;

  if (g.lastActiveDate && daysBetween(g.lastActiveDate, today) === 1) {
    g.streak = (g.streak || 0) + 1;
  } else {
    g.streak = 1;
  }
  g.lastActiveDate = today;
  if (g.streak > (g.bestStreak || 0)) g.bestStreak = g.streak;

  // Earn a Streak Freeze Shield every 7 consecutive days (up to 3)
  if (g.streak > 0 && g.streak % 7 === 0 && g.freezes < 3) {
    g.freezes++;
    showDopamineToast('🛡️', 'Novo Escudo de Ofensiva!', `Você completou ${g.streak} dias seguidos e ganhou +1 escudo protetor!`, 'gold');
  } else if (g.streak === 1) {
    showDopamineToast('🔥', 'Ofensiva iniciada hoje!', 'Chama acesa! Volte amanhã para construir um hábito imbatível.', 'fire');
  } else {
    showDopamineToast('🔥', `${g.streak} dias seguidos!`, 'Consistência de aprovado em Medicina. Não quebre a corrente!', 'fire');
  }
  updateGamifyTopbar();
}

function getDailyQuestsStatus() {
  const log = getTodayLog();
  const memDone = (log.reviews || 0) + (log.summaries || 0);
  return [
    { id: 'q_warmup', icon: '⚡', title: 'Aquecimento Diário: responder 5 questões', cur: Math.min(5, log.answered || 0), target: 5, xp: 40 },
    { id: 'q_fast',   icon: '🎯', title: 'Precisão TRI: 3 acertos dentro da meta de tempo', cur: Math.min(3, log.fastCorrect || 0), target: 3, xp: 50 },
    { id: 'q_memory', icon: '🔁', title: 'Memória Blindada: 1 revisão SRS ou 1 resumo estudado', cur: Math.min(1, memDone), target: 1, xp: 45 }
  ];
}

function checkDailyQuests() {
  const today = todayStr();
  const g = STATE.user.gamification;
  if (!g.claimedQuests[today]) g.claimedQuests[today] = {};
  const claimed = g.claimedQuests[today];
  const quests = getDailyQuestsStatus();
  let newlyDone = 0;

  for (const q of quests) {
    if (q.cur >= q.target && !claimed[q.id]) {
      claimed[q.id] = true;
      newlyDone++;
      addXp(q.xp);
      playSound('quest');
      showDopamineToast(q.icon, `Desafio Concluído! (+${q.xp} XP)`, q.title, 'success');
    }
  }

  if (quests.every(q => q.cur >= q.target) && !claimed.q_perfect) {
    claimed.q_perfect = true;
    addXp(80);
    playSound('levelup');
    launchConfetti(90);
    showDopamineToast('🏆', 'DIA PERFEITO! (+80 XP Bônus)', 'Você completou todos os 3 desafios de hoje — ritmo de Medicina!', 'gold');
  }
  return newlyDone;
}

function checkPlanDayCompletion() {
  const curIdx = getCurrentPlanDayIndex();
  const g = STATE.user.gamification;
  for (const day of STATE.planDays) {
    const key = `d_${day.dayNumber}_${STATE.user.planConfig.days}`;
    if (g.claimedPlanDays[key]) continue;
    if (day.questionIds.length > 0 && day.questionIds.every(id => STATE.user.answers[id])) {
      g.claimedPlanDays[key] = true;
      addXp(100);
      playSound('levelup');
      launchConfetti(100);
      showDopamineToast('🎉', `Missão do Dia ${day.dayNumber} 100% Concluída!`, '+100 XP de bônus por finalizar a meta diária!', 'gold');
    }
  }
  return curIdx;
}

function getAchievementSnapshot() {
  const g = STATE.user.gamification;
  const pool = getPoolForLang('all', false);
  let totalAnswered = 0, totalFastCorrect = 0, cnHits = 0, mtHits = 0;
  for (const q of pool) {
    const a = STATE.user.answers[q.id];
    if (!a || q.anulada) continue;
    totalAnswered++;
    if (a.correct) {
      if (q.area === 'CN') cnHits++;
      if (q.area === 'MT') mtHits++;
      if (classifyAnswerPerformance(q, a).code === 'mastered') totalFastCorrect++;
    }
  }
  const srsItems = Object.values(STATE.user.srs.items || {});
  const totalReviewsDone = srsItems.reduce((acc, it) => acc + (it.reviewsDone || 0), 0);
  const perfectDaysCount = Object.values(g.claimedQuests || {}).filter(d => d && d.q_perfect).length;
  return {
    totalAnswered,
    totalFastCorrect,
    cnHits,
    mtHits,
    bestStreak: g.bestStreak || 0,
    bestCombo: g.bestCombo || 0,
    enrolledTopics: srsItems.length,
    totalReviewsDone,
    redeemedCount: g.redeemedCount || 0,
    perfectDaysCount
  };
}

function checkAchievements() {
  const g = STATE.user.gamification;
  const snap = getAchievementSnapshot();
  const today = todayStr();
  for (const ach of ACHIEVEMENTS_CATALOG) {
    if (g.unlockedAchievements[ach.id]) continue;
    if (ach.check(snap)) {
      g.unlockedAchievements[ach.id] = today;
      addXp(30);
      playSound('levelup');
      launchConfetti(70);
      showDopamineToast(ach.icon, `Conquista Desbloqueada: ${ach.name}!`, `${ach.desc} (+30 XP)`, 'gold');
    }
  }
}

function rewardAnswerSubmission(q, ans, wasPreviouslyWrong) {
  const g = STATE.user.gamification;
  const log = getTodayLog();
  const diag = classifyAnswerPerformance(q, ans);

  log.answered = (log.answered || 0) + 1;
  if (ans.correct) {
    log.correct = (log.correct || 0) + 1;
    if (diag.code === 'mastered') log.fastCorrect = (log.fastCorrect || 0) + 1;
    STATE.combo++;
    if (STATE.combo > (g.bestCombo || 0)) g.bestCombo = STATE.combo;

    if (wasPreviouslyWrong || g.previouslyWrongIds[q.id]) {
      g.redeemedCount = (g.redeemedCount || 0) + 1;
      delete g.previouslyWrongIds[q.id];
    }

    const baseXp = diag.code === 'mastered' ? 25 : diag.code === 'slow_correct' ? 18 : 15;
    const comboBonus = STATE.combo >= 2 ? Math.min(25, (STATE.combo - 1) * 5) : 0;
    const totalGain = baseXp + comboBonus;
    const label = STATE.combo >= 2 ? `· 🔥 Combo ${STATE.combo}x!` : diag.code === 'mastered' ? '· ⚡ Domínio!' : '';
    playSound('correct', STATE.combo);
    addXp(totalGain, label, STATE.combo >= 3);

    if (STATE.combo === 5 || STATE.combo === 10) {
      launchConfetti(65);
      showDopamineToast('🔥', `COMBO ${STATE.combo}x IMPARÁVEL!`, 'Seu ritmo de acertos está em nível Medicina!', 'fire');
    }
  } else {
    STATE.combo = 0;
    playSound('wrong');
    addXp(5, '· 💡 Aprendizado', false);
  }

  recordDailyActivity();
  checkDailyQuests();
  checkPlanDayCompletion();
  checkAchievements();
  updateSolverComboBadge();
}

function rewardSummaryStudied(assunto) {
  const log = getTodayLog();
  log.summaries = (log.summaries || 0) + 1;
  playSound('correct', 2);
  addXp(20, '· 📚 Resumo', false);
  recordDailyActivity();
  checkDailyQuests();
  checkAchievements();
  showDopamineToast('📚', 'Assunto agendado no ciclo!', `${assunto} entrará na sua revisão de amanhã (+20 XP).`, 'success');
}

function rewardReviewCompleted(assunto, quality) {
  const log = getTodayLog();
  log.reviews = (log.reviews || 0) + 1;
  const bonus = quality === 'facil' ? 35 : quality === 'medio' ? 25 : 20;
  playSound('quest');
  addXp(bonus, '· 🔁 Revisão', quality === 'facil');
  recordDailyActivity();
  checkDailyQuests();
  checkAchievements();
  const msg = quality === 'facil' ? 'Memória consolidada — avançou na curva!' : quality === 'medio' ? 'Bom esforço — repetirá o intervalo atual!' : 'Reforço agendado para amanhã!';
  showDopamineToast('🔁', `Revisão concluída! (+${bonus} XP)`, `${assunto}: ${msg}`, 'success');
}

function updateGamifyTopbar() {
  const g = STATE.user.gamification;
  const rank = getRankInfo(g.xp);
  const activeToday = g.lastActiveDate === todayStr();

  const streakPill = document.getElementById('btn-streak-pill');
  const streakVal = document.getElementById('top-streak-val');
  const levelVal = document.getElementById('top-level-val');
  const xpVal = document.getElementById('top-xp-val');

  if (streakVal) streakVal.textContent = `${g.streak || 0}d`;
  if (streakPill) streakPill.classList.toggle('active-today', activeToday);
  if (levelVal) levelVal.textContent = `${rank.current.icon} Nv.${rank.current.level}`;
  if (xpVal) xpVal.textContent = `${(g.xp || 0).toLocaleString('pt-BR')} XP`;
}

function updateSolverComboBadge() {
  const el = document.getElementById('solver-combo-badge');
  if (!el) return;
  if (STATE.combo >= 2) {
    el.textContent = STATE.combo >= 5 ? `🔥 Combo ${STATE.combo}x · EM CHAMAS!` : `🔥 Combo ${STATE.combo}x`;
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
}

function renderDashboardHabitWidgets() {
  const g = STATE.user.gamification;
  const quests = getDailyQuestsStatus();
  const doneQuests = quests.filter(q => q.cur >= q.target).length;
  document.getElementById('daily-quests-badge').textContent = `${doneQuests} / ${quests.length}`;

  document.getElementById('dashboard-daily-quests').innerHTML = quests.map(q => {
    const isDone = q.cur >= q.target;
    const pct = Math.round((q.cur / q.target) * 100);
    return `
      <div class="quest-item ${isDone ? 'done' : ''}">
        <div class="quest-head">
          <span class="quest-title">${isDone ? '✅' : q.icon} ${q.title}</span>
          <span class="quest-xp">${isDone ? 'Concluído!' : `+${q.xp} XP (${q.cur}/${q.target})`}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${isDone ? 'success' : 'primary'}" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('') + (doneQuests === quests.length
    ? `<div class="tri-alert good mt-10">🏆 <strong>Dia Perfeito alcançado!</strong> Todos os desafios de hoje concluídos (+80 XP bônus).</div>`
    : `<div class="muted mt-10" style="font-size:0.78rem">Complete os 3 desafios no mesmo dia para ganhar <strong>+80 XP de Bônus Dia Perfeito</strong>!</div>`);

  // Career Box
  const rank = getRankInfo(g.xp);
  const unlockedCount = Object.keys(g.unlockedAchievements || {}).length;
  document.getElementById('dash-ach-count').textContent = `${unlockedCount}/${ACHIEVEMENTS_CATALOG.length}`;
  document.getElementById('dashboard-career-box').innerHTML = `
    <div class="career-box">
      <div class="career-top">
        <span class="career-rank">${rank.current.icon} Nível ${rank.current.level} — ${rank.current.title}</span>
        <span class="career-xp-label">${g.xp.toLocaleString('pt-BR')} XP</span>
      </div>
      <div class="bar-track"><div class="bar-fill primary" style="width:${rank.pct}%"></div></div>
      <div class="muted mt-10" style="font-size:0.78rem">
        ${rank.next ? `Faltam <strong>${rank.xpToNext.toLocaleString('pt-BR')} XP</strong> para ${rank.next.icon} <strong>${rank.next.title}</strong>` : '👑 Patente máxima alcançada — padrão 1º Lugar Medicina!'}
      </div>
    </div>
  `;

  // Streak & 70-day Habit Heatmap
  document.getElementById('dash-streak-detail').textContent =
    `🔥 ${g.streak || 0} dias (recorde: ${g.bestStreak || 0}) · 🛡️ ${g.freezes || 0} escudo(s)`;

  const today = todayStr();
  const cells = [];
  for (let offset = 69; offset >= 0; offset--) {
    const dt = addDays(today, -offset);
    const log = g.dailyLog?.[dt];
    const actions = log ? ((log.answered || 0) + (log.reviews || 0) * 2 + (log.summaries || 0)) : 0;
    const lvl = actions === 0 ? 0 : actions < 5 ? 1 : actions < 12 ? 2 : actions < 22 ? 3 : 4;
    const isToday = offset === 0;
    const tip = `${formatDateBR(dt)}: ${log ? `${log.answered || 0}q, ${log.reviews || 0} rev., +${log.xp || 0} XP` : 'Sem estudo registrado'}`;
    cells.push(`<div class="habit-cell lvl-${lvl} ${isToday ? 'is-today' : ''}" title="${tip}"></div>`);
  }
  document.getElementById('dashboard-habit-heatmap').innerHTML = cells.join('');
}

function openAchievementsModal() {
  const g = STATE.user.gamification;
  const rank = getRankInfo(g.xp);
  const unlocked = g.unlockedAchievements || {};
  const unlockedCount = Object.keys(unlocked).length;

  document.getElementById('achievements-modal-body').innerHTML = `
    <div class="career-box">
      <div class="career-top">
        <span class="career-rank" style="font-size:1.2rem">${rank.current.icon} Nível ${rank.current.level} — ${rank.current.title}</span>
        <span class="career-xp-label" style="font-size:0.98rem">${g.xp.toLocaleString('pt-BR')} XP totais</span>
      </div>
      <div class="bar-track"><div class="bar-fill primary" style="width:${rank.pct}%"></div></div>
      <div class="muted mt-10">
        ${rank.next ? `Próxima patente: ${rank.next.icon} <strong>${rank.next.title}</strong> (faltam ${rank.xpToNext.toLocaleString('pt-BR')} XP)` : '👑 Você alcançou o topo da Carreira Medicina!'}
      </div>
    </div>

    <div class="kpi-strip mt-20">
      <div class="kpi-card"><div class="kpi-label">Ofensiva Atual</div><div class="kpi-val" style="color:#ea580c">🔥 ${g.streak || 0}d</div></div>
      <div class="kpi-card"><div class="kpi-label">Maior Ofensiva</div><div class="kpi-val">🏅 ${g.bestStreak || 0}d</div></div>
      <div class="kpi-card"><div class="kpi-label">Escudos Ativos</div><div class="kpi-val" style="color:var(--primary)">🛡️ ${g.freezes || 0}/3</div></div>
      <div class="kpi-card"><div class="kpi-label">Maior Combo</div><div class="kpi-val" style="color:var(--success)">⚡ ${g.bestCombo || 0}x</div></div>
    </div>

    <div class="mt-20">
      <div class="sum-block-title">🏆 Sala de Conquistas (${unlockedCount} / ${ACHIEVEMENTS_CATALOG.length} desbloqueadas)</div>
      <div class="ach-grid">
        ${ACHIEVEMENTS_CATALOG.map(a => {
          const dt = unlocked[a.id];
          return `
            <div class="ach-card ${dt ? 'unlocked' : ''}">
              <div class="ach-icon">${a.icon}</div>
              <div>
                <div class="ach-name">${a.name}</div>
                <div class="ach-desc">${a.desc}</div>
                <div class="ach-date">${dt ? `✅ Desbloqueada em ${formatDateBR(dt)}` : '🔒 Bloqueada (+30 XP ao conquistar)'}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
  document.getElementById('achievements-modal').classList.remove('hidden');
}

function closeAchievementsModal() {
  document.getElementById('achievements-modal').classList.add('hidden');
}

// ---------------- Bootstrap ----------------

async function init() {
  if (typeof window.pdfjsLib !== 'undefined') {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  }

  loadLocalProgress();

  try {
    const [qRes, tRes, rRes, dRes, mRes, aRes, pRes] = await Promise.all([
      fetch('./data/questoes_all.json'),
      fetch('./data/taxonomia.json'),
      fetch('./data/resumos.json').catch(() => null),
      fetch('./data/resumos_aprofundados.json').catch(() => null),
      fetch('./data/materiais_index.json').catch(() => null),
      fetch('./data/explicacoes_alternativas.json').catch(() => null),
      fetch('/api/progress', { cache: 'no-store' }).catch(() => null)
    ]);

    if (!qRes.ok) throw new Error('Não foi possível carregar data/questoes_all.json');
    const qData = await qRes.json();
    STATE.allQuestions = qData.questoes || [];
    STATE.redacoes = qData.redacoes || [];
    STATE.meta = qData.meta || {};
    STATE.taxonomia = await tRes.json();
    if (rRes && rRes.ok) {
      STATE.resumos = await rRes.json();
    }
    if (dRes && dRes.ok) {
      STATE.resumosAprofundados = await dRes.json();
      const flat = [];
      for (const [discName, discObj] of Object.entries(STATE.resumosAprofundados.disciplinas || {})) {
        for (const cap of (discObj.capitulos || [])) {
          const item = { ...cap, disciplina: discName, area: discObj.area || cap.area || 'CN' };
          flat.push(item);
          STATE.deepChapterMap.set(item.id, item);
          if (item.pasta && item.arquivo) {
            STATE.deepByFileMap.set(`${item.pasta}/${item.arquivo}`, item);
          }
        }
      }
      STATE.deepChaptersList = flat;
      const deepBadge = document.getElementById('deep-total-caps-badge');
      if (deepBadge) deepBadge.textContent = flat.length;
    }
    if (mRes && mRes.ok) {
      STATE.materiais = await mRes.json();
      const libBadge = document.getElementById('lib-total-pdfs-badge');
      if (libBadge && STATE.materiais.total_pdfs) libBadge.textContent = STATE.materiais.total_pdfs;
    }
    if (aRes && aRes.ok) {
      try { STATE.altExps = await aRes.json(); } catch (e) { STATE.altExps = {}; }
    }

    STATE.questionMap = new Map(STATE.allQuestions.map(q => [q.id, q]));

    if (pRes && pRes.ok) {
      try {
        const ct = (pRes.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('json')) {
          const serverState = await pRes.json();
          STATE.hasLocalServer = true;
          const localAnsCount = Object.keys(STATE.user.answers || {}).length;
          const serverAnsCount = Object.keys(serverState?.answers || {}).length;
          if (serverState && Object.keys(serverState).length > 0) {
            // Union-merge so localStorage progress is NEVER overwritten by an older server snapshot
            mergeUserState(serverState, true);
          }
          const mergedAnsCount = Object.keys(STATE.user.answers || {}).length;
          if (mergedAnsCount > serverAnsCount || (localAnsCount > 0 && serverAnsCount === 0)) {
            saveProgress(true);
          } else {
            try { localStorage.setItem('med_enem_pro_state_v1', JSON.stringify(STATE.user)); } catch (e) {}
          }
        }
      } catch (e) {}
    }

    // Load GitHub Cloud Sync credentials (kept only in device localStorage, never in user progress JSON)
    ghSyncLoadConfig();
    if (GH_SYNC.token && GH_SYNC.gistId) {
      await ghSyncTwoWay(true);
    }

    // Apply saved preferences
    document.body.classList.toggle('dark', STATE.user.theme === 'dark');
    document.getElementById('theme-toggle').textContent = STATE.user.theme === 'dark' ? '☀️' : '🌙';
    document.getElementById('sound-toggle').textContent = STATE.user.gamification.soundEnabled ? '🔊' : '🔇';
    document.querySelectorAll('.lang-btn').forEach(b => b.classList.toggle('active', b.dataset.lang === STATE.user.lang));
    document.getElementById('chk-blind-mode').checked = STATE.user.blindMode;
    document.getElementById('chk-auto-reveal').checked = STATE.user.autoReveal;
    document.getElementById('chk-strict-timer').checked = STATE.user.strictTimer;
    document.getElementById('chk-srs-auto-enroll').checked = STATE.user.srs.autoEnroll;
    document.getElementById('srs-custom-intervals').value = STATE.user.srs.intervals.join(', ');

    syncStreakOnLoad();
    updateGamifyTopbar();

    // Populate year filter
    const anos = [...new Set(STATE.allQuestions.map(q => q.ano))].sort((a, b) => b - a);
    document.getElementById('flt-ano').innerHTML =
      `<option value="all">Todos (${anos[anos.length - 1]}–${anos[0]})</option>` +
      anos.map(y => `<option value="${y}">${y}</option>`).join('');

    computeTopicFrequency();
    populateFilterDisciplines();
    populateTopicsViewDisciplines();
    populateSummaryDisciplines();
    STATE.planDays = buildStudyPlan();

    bindEvents();
    initSimuladosOnLoad();
    renderDashboard();

    document.getElementById('loading-overlay').classList.add('hidden');
  } catch (err) {
    document.querySelector('.loading-card').innerHTML = `
      <h2 style="color:var(--danger)">Erro ao iniciar o aplicativo</h2>
      <p style="margin-top:8px">${err.message}</p>
      <p class="muted" style="margin-top:10px">Verifique se você abriu o aplicativo pelo arquivo <strong>Abrir_App_ENEM.bat</strong>.</p>
    `;
  }
}

// ==========================================================================
// SIMULADOS OFICIAIS DO ENEM (2016–2026) — MOTOR REAL + CARTÃO-RESPOSTA
// ==========================================================================

function getSimuladoSpec(ano, dia) {
  const year = Number(ano);
  const d = Number(dia);
  if (year === 2016) {
    if (d === 1) {
      return {
        ano: year, dia: 1,
        areas: ['CH', 'CN'],
        labelAreas: 'Ciências Humanas + Ciências da Natureza',
        shortAreas: 'CH + CN',
        hasLang: false,
        hasEssay: false,
        officialDurationSec: 4.5 * 3600, // 4h30 oficial ENEM 2016 Dia 1
        officialLabel: '04:30:00 (4h30 oficial)'
      };
    }
    return {
      ano: year, dia: 2,
      areas: ['LC', 'MT'],
      labelAreas: 'Linguagens + Matemática + Redação',
      shortAreas: 'LC + MT + Redação',
      hasLang: true,
      hasEssay: true,
      officialDurationSec: 5.5 * 3600, // 5h30 oficial ENEM 2016 Dia 2
      officialLabel: '05:30:00 (5h30 oficial)'
    };
  }
  if (d === 1) {
    return {
      ano: year, dia: 1,
      areas: ['LC', 'CH'],
      labelAreas: 'Linguagens + Ciências Humanas + Redação',
      shortAreas: 'LC + CH + Redação',
      hasLang: true,
      hasEssay: true,
      officialDurationSec: 5.5 * 3600, // 5h30 oficial INEP Dia 1
      officialLabel: '05:30:00 (5h30 oficial)'
    };
  }
  return {
    ano: year, dia: 2,
    areas: ['CN', 'MT'],
    labelAreas: 'Ciências da Natureza + Matemática',
    shortAreas: 'CN + MT',
    hasLang: false,
    hasEssay: false,
    officialDurationSec: 5.0 * 3600, // 5h00 oficial INEP Dia 2
    officialLabel: '05:00:00 (5h00 oficial)'
  };
}

function getSimuladoQuestions(ano, dia, lang = STATE.user.lang) {
  const year = Number(ano);
  const d = Number(dia);
  return STATE.allQuestions
    .filter(q => q.ano === year && q.dia === d && (!q.lingua || q.lingua === lang))
    .sort((a, b) => a.numero - b.numero);
}

function getEssayForYear(ano) {
  return (STATE.redacoes || []).find(r => Number(r.ano) === Number(ano)) || null;
}

function formatHMS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function getSimuladoRemainingSec(active = STATE.user.simulados?.active) {
  if (!active || !active.startedAtMs || !active.durationSec) return 0;
  return Math.max(0, Math.ceil((active.startedAtMs + active.durationSec * 1000 - Date.now()) / 1000));
}

function updateSimNavBadge() {
  const badge = document.getElementById('nav-sim-badge');
  if (!badge) return;
  const active = STATE.user.simulados?.active;
  if (active) {
    badge.classList.remove('hidden');
    badge.textContent = formatHMS(getSimuladoRemainingSec(active)).slice(0, 5);
  } else {
    badge.classList.add('hidden');
  }
}

function initSimuladosOnLoad() {
  if (!STATE.user.simulados) STATE.user.simulados = { history: [], active: null };
  const active = STATE.user.simulados.active;
  if (active) {
    if (getSimuladoRemainingSec(active) <= 0) {
      finishActiveSimulado(true);
    } else {
      startSimuladoTicker();
    }
  }
  updateSimNavBadge();
}

function bindSimuladosEvents() {
  const flt = document.getElementById('sim-catalog-filter');
  if (flt) flt.addEventListener('change', () => renderSimuladosCatalog());

  document.getElementById('btn-sim-prev').addEventListener('click', () => navigateSimQuestion(-1));
  document.getElementById('btn-sim-next').addEventListener('click', () => navigateSimQuestion(1));
  document.getElementById('btn-sim-flag').addEventListener('click', toggleSimQuestionFlag);
  document.getElementById('btn-sim-clear-opt').addEventListener('click', clearCurrentSimOption);

  document.querySelectorAll('#sim-quick-opts .sim-opt-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const active = STATE.user.simulados?.active;
      if (!active) return;
      const qId = active.questionIds[active.currentIndex || 0];
      if (!qId) return;
      setSimAnswer(qId, btn.dataset.opt, true);
    });
  });

  document.getElementById('btn-sim-pdf-crop').addEventListener('click', () => {
    STATE.simUi.pdfMode = 'crop';
    renderActiveSimQuestion();
  });
  document.getElementById('btn-sim-pdf-full').addEventListener('click', () => {
    STATE.simUi.pdfMode = 'full';
    renderActiveSimQuestion();
  });
  document.getElementById('btn-sim-pdf-base').addEventListener('click', () => {
    STATE.simUi.pdfMode = 'base';
    renderActiveSimQuestion();
  });
  document.getElementById('btn-sim-view-essay').addEventListener('click', () => {
    STATE.simUi.pdfMode = STATE.simUi.pdfMode === 'essay' ? 'crop' : 'essay';
    renderActiveSimQuestion();
  });
  document.getElementById('btn-sim-zoom-in').addEventListener('click', () => {
    STATE.simUi.zoom = Math.min(2.2, +(STATE.simUi.zoom + 0.15).toFixed(2));
    renderActiveSimQuestion();
  });
  document.getElementById('btn-sim-zoom-out').addEventListener('click', () => {
    STATE.simUi.zoom = Math.max(0.65, +(STATE.simUi.zoom - 0.15).toFixed(2));
    renderActiveSimQuestion();
  });

  document.querySelectorAll('#sim-omr-filters .chip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      STATE.simUi.omrFilter = btn.dataset.omrFlt;
      document.querySelectorAll('#sim-omr-filters .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderSimOmrSheet();
    });
  });

  document.getElementById('btn-sim-finish-early').addEventListener('click', promptFinishSimuladoEarly);
  document.getElementById('btn-sim-leave').addEventListener('click', () => {
    STATE.simUi.subview = 'lobby';
    renderSimuladosView();
  });

  document.getElementById('btn-close-sim-alert').addEventListener('click', closeSimAlertModal);
  document.getElementById('sim-alert-modal').addEventListener('click', e => {
    if (e.target.id === 'sim-alert-modal') closeSimAlertModal();
  });

  document.getElementById('btn-close-sim-review-q').addEventListener('click', closeSimReviewQModal);
  document.getElementById('sim-review-q-modal').addEventListener('click', e => {
    if (e.target.id === 'sim-review-q-modal') closeSimReviewQModal();
  });
}

function showSimSubview(name) {
  STATE.simUi.subview = name;
  document.getElementById('sim-lobby-panel').classList.toggle('hidden', name !== 'lobby');
  document.getElementById('sim-prestart-panel').classList.toggle('hidden', name !== 'prestart');
  document.getElementById('sim-exam-panel').classList.toggle('hidden', name !== 'exam');
  document.getElementById('sim-report-panel').classList.toggle('hidden', name !== 'report');
}

function renderSimuladosView() {
  if (!STATE.user.simulados) STATE.user.simulados = { history: [], active: null };
  if (STATE.simUi.subview === 'exam' && STATE.user.simulados.active) {
    showSimSubview('exam');
    renderActiveSimExam();
    return;
  }
  if (STATE.simUi.subview === 'prestart' && STATE.simUi.selectedExam) {
    showSimSubview('prestart');
    renderSimPrestartRoom(STATE.simUi.selectedExam.ano, STATE.simUi.selectedExam.dia);
    return;
  }
  if (STATE.simUi.subview === 'report' && STATE.simUi.selectedReportId) {
    const rep = STATE.user.simulados.history.find(h => h.id === STATE.simUi.selectedReportId);
    if (rep) {
      showSimSubview('report');
      renderSimReport(rep);
      return;
    }
  }
  showSimSubview('lobby');
  renderSimReadinessBanner();
  renderSimResumeBanner();
  renderSimuladosStats();
  renderSimuladosCatalog();
}

function renderSimReadinessBanner() {
  const el = document.getElementById('sim-90day-banner');
  if (!el) return;
  const cfg = STATE.user.planConfig;
  const isProg = cfg.mode !== 'fixed';
  const pool = getPoolForLang(cfg.yearsScope, cfg.excludeAnnulled);
  const doneCount = pool.filter(q => STATE.user.answers[q.id]).length;
  const totalCount = pool.length || 1;
  const pct = Math.min(100, Math.round((doneCount / totalCount) * 100));
  const totalDays = STATE.planDays.length || cfg.days || 90;
  const curDay = STATE.planDays[getCurrentPlanDayIndex()] || { dayNumber: 1, questionIds: [] };
  const completedPlan = doneCount >= totalCount;
  const planTitle = isProg
    ? `Rampa de Resistência (${cfg.startPerDay || 22}→${cfg.targetPerDay || 90} q/dia · ${totalDays} dias)`
    : `Meta de ${totalDays} Dias`;

  el.classList.toggle('is-ready', completedPlan);
  el.innerHTML = `
    <div class="flex-row gap-12" style="justify-content:space-between;flex-wrap:wrap">
      <div>
        <span class="badge ${completedPlan ? 'badge-facil' : 'badge-primary'}">
          ${completedPlan ? '🏆 Base do Plano Concluída — Fase de Simulados Liberada!' : `📅 Planejamento: Simulados após concluir a ${planTitle}`}
        </span>
        <p class="muted mt-10" style="font-size:0.86rem">
          ${completedPlan
            ? 'Você concluiu 100% da base de questões do seu plano e já construiu resistência de prova! Agora é hora de treinar os 22 simulados oficiais completos.'
            : `Você concluiu <strong>${doneCount} / ${totalCount} questões (${pct}%)</strong> do seu plano atual (<strong>Dia ${curDay.dayNumber} de ${totalDays}</strong> · ${curDay.questionIds.length} q/dia). Todas as 22 provas oficiais já ficam disponíveis aqui para quando concluir sua meta!`}
        </p>
      </div>
      <div style="min-width:190px;text-align:right">
        <div style="font-weight:800;font-size:1.15rem;color:${completedPlan ? 'var(--success)' : 'var(--primary)'}">${pct}% da meta</div>
        <div class="bar-track mt-6"><div class="bar-fill ${completedPlan ? 'success' : 'primary'}" style="width:${pct}%"></div></div>
      </div>
    </div>
  `;
}

function renderSimResumeBanner() {
  const el = document.getElementById('sim-resume-banner');
  const active = STATE.user.simulados?.active;
  if (!el) return;
  if (!active) {
    el.classList.add('hidden');
    return;
  }
  const spec = getSimuladoSpec(active.ano, active.dia);
  const rem = getSimuladoRemainingSec(active);
  const filled = Object.keys(active.responses || {}).length;
  el.classList.remove('hidden');
  el.innerHTML = `
    <div>
      <span class="badge badge-medio">⏱️ SIMULADO EM ANDAMENTO</span>
      <div style="font-weight:800;font-size:1rem;margin-top:4px">ENEM ${active.ano} · Dia ${active.dia} (${spec.shortAreas})</div>
      <div class="muted" style="font-size:0.84rem">Cartão-Resposta: <strong>${filled} / ${active.questionIds.length}</strong> preenchidas · Restam <strong id="sim-resume-clock">${formatHMS(rem)}</strong></div>
    </div>
    <div class="flex-row gap-8">
      <button type="button" class="btn btn-primary" onclick="resumeActiveSimulado()">▶ Retomar Prova Agora</button>
      <button type="button" class="btn btn-sm btn-secondary" onclick="discardActiveSimulado()">🗑️ Cancelar</button>
    </div>
  `;
}

function resumeActiveSimulado() {
  if (!STATE.user.simulados?.active) return;
  showSimSubview('exam');
  renderActiveSimExam();
}

function discardActiveSimulado() {
  if (!STATE.user.simulados?.active) return;
  if (!confirm('Tem certeza que deseja cancelar este simulado em andamento? As marcações desta tentativa serão descartadas.')) return;
  stopSimuladoTicker();
  STATE.user.simulados.active = null;
  saveProgress(true);
  updateSimNavBadge();
  renderSimuladosView();
  showToast('Simulado cancelado', 'Você pode iniciar qualquer outra prova quando quiser.', 'info');
}

// ---------------- Simulados Dedicated Statistics ----------------

function estimateTriRangeFromRate(area, pct) {
  // Orientative pedagogical ENEM TRI band for Medicina tracking
  const ranges = {
    LC: [430, 760],
    CH: [440, 810],
    CN: [450, 845],
    MT: [460, 965]
  };
  const [lo, hi] = ranges[area] || [450, 820];
  const center = Math.round(lo + (hi - lo) * Math.pow(Math.max(0, Math.min(1, pct / 100)), 0.92));
  return `${Math.max(lo, center - 25)}–${Math.min(hi, center + 25)}`;
}

function renderSimuladosStats() {
  const hist = STATE.user.simulados?.history || [];
  const kpiEl = document.getElementById('sim-kpi-strip');
  const areaEl = document.getElementById('sim-area-stats');
  const evoEl = document.getElementById('sim-evolution-chart');
  const triEl = document.getElementById('sim-tri-diag');
  const weakEl = document.getElementById('sim-weak-topics');
  const histWrap = document.getElementById('sim-history-wrap');
  const histCnt = document.getElementById('sim-history-count');

  const uniqueExams = new Set(hist.map(h => `${h.ano}-D${h.dia}`)).size;
  if (histCnt) histCnt.textContent = `${hist.length} tentativa${hist.length === 1 ? '' : 's'} (${uniqueExams} / 22 provas)`;

  if (!hist.length) {
    kpiEl.innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Provas Realizadas</div><div class="kpi-val">0 / 22</div><div class="muted" style="font-size:0.78rem">ENEM 2016–2026</div></div>
      <div class="kpi-card"><div class="kpi-label">Média nos Simulados</div><div class="kpi-val">—</div><div class="muted" style="font-size:0.78rem">Acertos / 90 questões</div></div>
      <div class="kpi-card"><div class="kpi-label">Melhor Dia 1 / Dia 2</div><div class="kpi-val">—</div><div class="muted" style="font-size:0.78rem">LC+CH · CN+MT</div></div>
      <div class="kpi-card"><div class="kpi-label">Ritmo em Prova</div><div class="kpi-val">—</div><div class="muted" style="font-size:0.78rem">Meta ENEM: ~3,0 min/q</div></div>
    `;
    areaEl.innerHTML = `<p class="muted">Assim que você concluir seu 1º simulado, verá aqui sua média por área (LC, CH, CN, MT), estimativa orientativa TRI para Medicina e gráfico de evolução prova a prova.</p>`;
    evoEl.innerHTML = '';
    triEl.innerHTML = `<p class="muted">Aqui aparecerá sua taxa de acerto em questões <strong>Fáceis, Médias e Difíceis</strong> sob pressão de tempo (coerência TRI) e os assuntos que mais tiraram seus pontos em simulados.</p>`;
    weakEl.innerHTML = '';
    histWrap.innerHTML = `<p class="muted">Nenhum simulado concluído ainda. Escolha qualquer prova oficial abaixo para conhecer a sala de prova!</p>`;
    return;
  }

  let sumValid = 0, sumCorrect = 0, sumElapsed = 0, sumAnswered = 0;
  let bestD1 = null, bestD2 = null;
  const areaAgg = { LC: { c: 0, t: 0 }, CH: { c: 0, t: 0 }, CN: { c: 0, t: 0 }, MT: { c: 0, t: 0 } };
  const diffAgg = { 'Fácil': { c: 0, t: 0 }, 'Médio': { c: 0, t: 0 }, 'Difícil': { c: 0, t: 0 } };
  const topicAgg = {}; // assunto -> { area, c, t, wrong }

  for (const h of hist) {
    sumValid += (h.totalValid || 90);
    sumCorrect += (h.totalCorrect || 0);
    sumElapsed += (h.elapsedSec || 0);
    sumAnswered += ((h.totalCorrect || 0) + (h.totalWrong || 0));

    const isDay1Style = h.ano === 2016 ? h.dia === 2 : h.dia === 1;
    if (isDay1Style) {
      if (bestD1 === null || (h.totalCorrect || 0) > bestD1) bestD1 = h.totalCorrect || 0;
    } else {
      if (bestD2 === null || (h.totalCorrect || 0) > bestD2) bestD2 = h.totalCorrect || 0;
    }

    for (const [ar, st] of Object.entries(h.areaStats || {})) {
      if (areaAgg[ar]) {
        areaAgg[ar].c += st.correct || 0;
        areaAgg[ar].t += st.valid || 0;
      }
    }
    for (const [df, st] of Object.entries(h.diffStats || {})) {
      if (diffAgg[df]) {
        diffAgg[df].c += st.correct || 0;
        diffAgg[df].t += st.valid || 0;
      }
    }
    for (const qId of (h.questionIds || [])) {
      const q = getQuestionById(qId);
      if (!q || q.anulada) continue;
      const chosen = (h.responses || {})[qId];
      if (!topicAgg[q.assunto]) topicAgg[q.assunto] = { area: q.area, c: 0, t: 0, wrong: 0 };
      topicAgg[q.assunto].t++;
      if (chosen === q.gabarito) topicAgg[q.assunto].c++;
      else topicAgg[q.assunto].wrong++;
    }
  }

  const avgPct = sumValid ? Math.round((sumCorrect / sumValid) * 100) : 0;
  const avgPer90 = Math.round((sumCorrect / hist.length));
  const avgElapsed = Math.round(sumElapsed / hist.length);
  const avgMinPerQ = sumAnswered ? ((sumElapsed / 60) / sumAnswered).toFixed(1) : '—';

  kpiEl.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Provas Realizadas</div>
      <div class="kpi-val">${uniqueExams} / 22</div>
      <div class="muted" style="font-size:0.78rem">${hist.length} simulado(s) no histórico</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Média nos Simulados</div>
      <div class="kpi-val" style="color:${avgPct >= 80 ? 'var(--success)' : avgPct >= 65 ? 'var(--primary)' : 'var(--warning)'}">${avgPer90}/90 (${avgPct}%)</div>
      <div class="muted" style="font-size:0.78rem">Meta Medicina: ≥ 75/90 (83%)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Recorde Dia 1 · Dia 2</div>
      <div class="kpi-val">${bestD1 !== null ? bestD1 : '—'} · ${bestD2 !== null ? bestD2 : '—'}</div>
      <div class="muted" style="font-size:0.78rem">Acertos de 90 questões</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Tempo Médio / Ritmo</div>
      <div class="kpi-val">${formatHMS(avgElapsed).slice(0, 5)}</div>
      <div class="muted" style="font-size:0.78rem">${avgMinPerQ} min por questão marcada</div>
    </div>
  `;

  // Area stats + TRI band
  areaEl.innerHTML = ['CN', 'MT', 'CH', 'LC'].map(ar => {
    const s = areaAgg[ar];
    const pct = s.t ? Math.round((s.c / s.t) * 100) : null;
    const avg45 = s.t ? Math.round((s.c / s.t) * 45) : null;
    const triStr = pct !== null ? ` · TRI est. ~${estimateTriRangeFromRate(ar, pct)}` : '';
    return `
      <div style="margin-bottom:10px">
        <div class="flex-row" style="justify-content:space-between;font-size:0.84rem;margin-bottom:4px">
          <span><span class="badge badge-${ar}">${ar}</span> <strong>${AREA_META[ar].name}</strong></span>
          <span>${pct !== null ? `<strong>${avg45}/45</strong> (${pct}%)${triStr}` : '<span class="muted">Sem prova ainda</span>'}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${pct !== null && pct >= 80 ? 'success' : 'primary'}" style="width:${pct || 0}%"></div></div>
      </div>
    `;
  }).join('');

  // Evolution bar chart (chronological, last 12)
  const chrono = [...hist].sort((a, b) => (a.finishedAtMs || 0) - (b.finishedAtMs || 0)).slice(-12);
  evoEl.innerHTML = `
    <div style="font-size:0.8rem;font-weight:700;color:var(--text-muted)">Evolução cronológica (% de acertos):</div>
    <div class="sim-evo-bars">
      ${chrono.map(h => {
        const p = h.totalValid ? Math.round((h.totalCorrect / h.totalValid) * 100) : 0;
        return `
          <div class="sim-evo-col" title="ENEM ${h.ano} Dia ${h.dia}: ${h.totalCorrect}/${h.totalValid} (${p}%)">
            <div class="sim-evo-val">${p}%</div>
            <div class="sim-evo-bar" style="height:${Math.max(8, p)}%"></div>
            <div class="sim-evo-lbl">${h.ano}<br>D${h.dia}</div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  // TRI difficulty diagnostic
  const easyPct = diffAgg['Fácil'].t ? Math.round((diffAgg['Fácil'].c / diffAgg['Fácil'].t) * 100) : null;
  const medPct = diffAgg['Médio'].t ? Math.round((diffAgg['Médio'].c / diffAgg['Médio'].t) * 100) : null;
  const hardPct = diffAgg['Difícil'].t ? Math.round((diffAgg['Difícil'].c / diffAgg['Difícil'].t) * 100) : null;

  let triMsg = 'Complete mais provas para ampliar o diagnóstico de coerência TRI.';
  let triCls = 'info';
  if (easyPct !== null) {
    if (easyPct >= 88 && (medPct === null || easyPct >= medPct)) {
      triMsg = `✅ Excelente coerência TRI em prova! Você acertou ${easyPct}% das Fáceis — sua nota TRI tende a ser maximizada para Medicina.`;
      triCls = 'ok';
    } else if (easyPct < 80) {
      triMsg = `⚠️ Alerta TRI de Medicina: você acertou ${easyPct}% das questões Fáceis nos simulados. Evite correria ou descuido nas fáceis — elas pesam muito na nota TRI!`;
      triCls = 'warn';
    } else {
      triMsg = `📈 Boa base TRI (${easyPct}% nas Fáceis). Buscar ≥ 90% nas Fáceis em prova cronometrada dá o salto final para Medicina.`;
      triCls = 'info';
    }
  }

  triEl.innerHTML = `
    <div class="tri-alert ${triCls} mb-12">${triMsg}</div>
    ${['Fácil', 'Médio', 'Difícil'].map(df => {
      const s = diffAgg[df];
      const p = s.t ? Math.round((s.c / s.t) * 100) : 0;
      return `
        <div style="margin-bottom:8px">
          <div class="flex-row" style="justify-content:space-between;font-size:0.83rem;margin-bottom:3px">
            <strong>${df}</strong>
            <span>${s.c} / ${s.t} (${p}%)</span>
          </div>
          <div class="bar-track"><div class="bar-fill ${df === 'Fácil' ? 'success' : df === 'Médio' ? 'primary' : 'warning'}" style="width:${p}%"></div></div>
        </div>
      `;
    }).join('')}
  `;

  // Top weak topics in simulados
  const weakList = Object.entries(topicAgg)
    .filter(([, s]) => s.wrong > 0)
    .sort((a, b) => (b[1].wrong - a[1].wrong) || ((a[1].c / a[1].t) - (b[1].c / b[1].t)))
    .slice(0, 6);

  weakEl.innerHTML = weakList.length ? `
    <div style="font-size:0.82rem;font-weight:800;margin-bottom:8px">🎯 Assuntos com mais erros em Simulados:</div>
    <div style="display:flex;flex-direction:column;gap:6px">
      ${weakList.map(([topic, s]) => `
        <div class="flex-row" style="justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:var(--surface-alt);border:1px solid var(--border);font-size:0.82rem">
          <span><span class="badge badge-${s.area}">${s.area}</span> <strong>${escapeHtml(topic)}</strong> <span class="muted">(${s.wrong} erro${s.wrong > 1 ? 's' : ''})</span></span>
          <button type="button" class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(topic)}')">📖 Resumo</button>
        </div>
      `).join('')}
    </div>
  ` : '';

  // History table
  histWrap.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Data</th>
            <th>Prova</th>
            <th>Acertos</th>
            <th>Áreas</th>
            <th>Tempo Gasto</th>
            <th>Encerramento</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody>
          ${hist.map(h => {
            const p = h.totalValid ? Math.round((h.totalCorrect / h.totalValid) * 100) : 0;
            const dt = h.finishedAtMs ? new Date(h.finishedAtMs).toLocaleDateString('pt-BR') : '—';
            const areasTxt = Object.entries(h.areaStats || {}).map(([ar, st]) => `${ar}: ${st.correct}/${st.valid}`).join(' · ');
            return `
              <tr>
                <td>${dt}</td>
                <td><strong>ENEM ${h.ano} · Dia ${h.dia}</strong></td>
                <td><strong style="color:${p >= 80 ? 'var(--success)' : p >= 65 ? 'var(--primary)' : 'var(--danger)'}">${h.totalCorrect}/${h.totalValid} (${p}%)</strong></td>
                <td style="font-size:0.8rem">${areasTxt}</td>
                <td>${formatHMS(h.elapsedSec || 0)}</td>
                <td>${h.autoEnded ? '<span class="badge badge-dificil">⏱️ Tempo esgotado</span>' : '<span class="badge badge-facil">✅ Entregue</span>'}</td>
                <td>
                  <div class="flex-row gap-6">
                    <button type="button" class="btn btn-xs btn-primary" onclick="openSimReportById('${escapeAttr(h.id)}')">🔍 Relatório</button>
                    <button type="button" class="btn btn-xs btn-secondary" onclick="openSimPrestart(${h.ano}, ${h.dia})">🔁 Refazer</button>
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderSimuladosCatalog() {
  const grid = document.getElementById('sim-catalog-grid');
  if (!grid) return;
  const flt = document.getElementById('sim-catalog-filter')?.value || 'all';
  const hist = STATE.user.simulados?.history || [];
  const active = STATE.user.simulados?.active;
  const anos = [...new Set(STATE.allQuestions.map(q => q.ano))].sort((a, b) => b - a);

  const groupsHtml = [];
  for (const ano of anos) {
    const cardsHtml = [];
    for (const dia of [1, 2]) {
      if (flt === 'day1' && dia !== 1) continue;
      if (flt === 'day2' && dia !== 2) continue;

      const attempts = hist.filter(h => h.ano === ano && h.dia === dia);
      const isDone = attempts.length > 0;
      const isActive = Boolean(active && active.ano === ano && active.dia === dia);
      if (flt === 'todo' && isDone) continue;
      if (flt === 'done' && !isDone) continue;

      const spec = getSimuladoSpec(ano, dia);
      const best = isDone ? attempts.reduce((a, b) => ((b.totalCorrect || 0) > (a.totalCorrect || 0) ? b : a), attempts[0]) : null;
      const bestPct = best && best.totalValid ? Math.round((best.totalCorrect / best.totalValid) * 100) : 0;

      cardsHtml.push(`
        <div class="sim-exam-card ${isActive ? 'is-active' : isDone ? 'is-done' : ''}">
          <div class="flex-row" style="justify-content:space-between;gap:6px;flex-wrap:wrap">
            <strong>Dia ${dia} · ${spec.shortAreas}</strong>
            ${isActive
              ? '<span class="badge badge-medio">⏱️ Em andamento</span>'
              : isDone
                ? `<span class="badge badge-facil">✅ ${best.totalCorrect}/${best.totalValid} (${bestPct}%)</span>`
                : '<span class="badge badge-info">Não iniciado</span>'}
          </div>
          <div class="muted" style="font-size:0.79rem">90 questões · Tempo oficial: <strong>${spec.officialLabel}</strong></div>
          <div class="flex-row gap-6" style="justify-content:space-between;margin-top:2px">
            ${isActive
              ? `<button type="button" class="btn btn-xs btn-primary" onclick="resumeActiveSimulado()">▶ Retomar Prova</button>`
              : `<button type="button" class="btn btn-xs btn-primary" onclick="openSimPrestart(${ano}, ${dia})">${isDone ? '🔁 Novo Simulado' : '🎯 Abrir Sala de Prova'}</button>`}
            ${isDone ? `<button type="button" class="btn btn-xs btn-secondary" onclick="openSimReportById('${escapeAttr(best.id)}')">📊 Ver Melhor</button>` : ''}
          </div>
        </div>
      `);
    }
    if (cardsHtml.length) {
      groupsHtml.push(`
        <div class="sim-year-group">
          <div class="sim-year-title">
            <span>📘 ENEM ${ano}</span>
            <span class="muted" style="font-size:0.76rem">${ano === 2016 ? 'Formato clássico 2016' : 'Formato oficial atual'}</span>
          </div>
          ${cardsHtml.join('')}
        </div>
      `);
    }
  }

  grid.innerHTML = groupsHtml.length
    ? groupsHtml.join('')
    : '<p class="muted">Nenhuma prova encontrada para este filtro.</p>';
}

// ---------------- Pre-Start Room ("Iniciar Prova") ----------------

function openSimPrestart(ano, dia) {
  const active = STATE.user.simulados?.active;
  if (active) {
    if (active.ano === ano && active.dia === dia) {
      resumeActiveSimulado();
      return;
    }
    showToast('Já existe uma prova em andamento', `Finalize ou cancele o ENEM ${active.ano} Dia ${active.dia} antes de iniciar outra prova.`, 'warning');
    return;
  }
  STATE.simUi.selectedExam = { ano: Number(ano), dia: Number(dia) };
  showSimSubview('prestart');
  renderSimPrestartRoom(ano, dia);
}

function renderSimPrestartRoom(ano, dia) {
  const panel = document.getElementById('sim-prestart-panel');
  const spec = getSimuladoSpec(ano, dia);
  const essay = spec.hasEssay ? getEssayForYear(ano) : null;
  const curLang = STATE.user.lang || 'ingles';

  panel.innerHTML = `
    <div class="card sim-prestart-card">
      <div class="flex-row" style="justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px">
        <span class="badge badge-primary">🔒 SALA DE PROVA — AGUARDANDO INÍCIO</span>
        <button type="button" class="btn btn-sm btn-ghost" onclick="backToSimLobby()">← Voltar aos Simulados</button>
      </div>

      <h2 style="font-size:1.5rem">ENEM ${spec.ano} — Dia ${spec.dia}</h2>
      <p class="muted mt-6">${spec.labelAreas} · <strong>90 questões oficiais</strong></p>

      <div class="sim-prestart-clock mt-16" id="sim-prestart-clock-preview">${formatHMS(spec.officialDurationSec)}</div>

      <div class="grid-2col mt-16">
        ${spec.hasLang ? `
          <div style="padding:12px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border)">
            <label style="font-weight:700;font-size:0.84rem;display:block;margin-bottom:6px">🌐 Língua Estrangeira (5 questões):</label>
            <select id="sim-prestart-lang" class="select-input select-sm" style="width:100%">
              <option value="ingles" ${curLang === 'ingles' ? 'selected' : ''}>Inglês</option>
              <option value="espanhol" ${curLang === 'espanhol' ? 'selected' : ''}>Espanhol</option>
            </select>
          </div>
        ` : ''}

        ${spec.hasEssay ? `
          <div style="padding:12px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border)">
            <label style="font-weight:700;font-size:0.84rem;display:block;margin-bottom:6px">⏱️ Tempo da Prova:</label>
            <select id="sim-prestart-duration" class="select-input select-sm" style="width:100%" onchange="document.getElementById('sim-prestart-clock-preview').textContent = formatHMS(Number(this.value))">
              <option value="${spec.officialDurationSec}" selected>05:30:00 — Oficial completo (90 questões + Redação)</option>
              <option value="${4.5 * 3600}">04:30:00 — Somente as 90 questões objetivas (sem redação)</option>
            </select>
          </div>
        ` : `
          <div style="padding:12px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border)">
            <div style="font-weight:700;font-size:0.84rem">⏱️ Tempo Oficial INEP:</div>
            <div class="muted mt-6" style="font-size:0.85rem">${spec.officialLabel} · Sem pausa</div>
          </div>
        `}
      </div>

      ${essay ? `
        <div class="tri-alert info mt-16">
          ✍️ Este dia inclui a <strong>Proposta Oficial de Redação do ENEM ${spec.ano}</strong> (você poderá abri-la dentro da prova pelo botão <strong>✍️ Redação</strong>).
        </div>
      ` : ''}

      <div class="sum-central-box mt-16">
        <strong>📋 Regras Oficiais deste Simulado:</strong>
        <ul class="sim-rules-list">
          <li>O caderno de questões e o <strong>Cartão-Resposta (90 bolinhas)</strong> são liberados assim que você clicar em <strong>Iniciar Prova</strong>.</li>
          <li><strong>Sem gabarito durante a prova:</strong> igual ao ENEM real, o resultado só aparece ao entregar ou quando o tempo acabar.</li>
          <li><strong>Avisos automáticos de tempo (visual + som):</strong> você será avisado quando faltarem <strong>1 hora</strong>, <strong>30 minutos</strong> e <strong>15 minutos</strong>.</li>
          <li><strong>Acabou o tempo, acabou a prova:</strong> ao chegar em <code>00:00:00</code>, a prova encerra automaticamente e corrige o que estiver preenchido no Cartão-Resposta.</li>
        </ul>
      </div>

      <div class="flex-row gap-12 mt-20" style="justify-content:center">
        <button type="button" class="btn btn-primary btn-lg" onclick="startOfficialSimulado(${spec.ano}, ${spec.dia})">▶ INICIAR PROVA</button>
      </div>
    </div>
  `;
}

function backToSimLobby() {
  STATE.simUi.subview = 'lobby';
  renderSimuladosView();
}

function startOfficialSimulado(ano, dia) {
  const spec = getSimuladoSpec(ano, dia);
  const langEl = document.getElementById('sim-prestart-lang');
  const durEl = document.getElementById('sim-prestart-duration');
  const lang = langEl ? langEl.value : (STATE.user.lang || 'ingles');
  const durationSec = durEl ? Number(durEl.value) : spec.officialDurationSec;
  const qs = getSimuladoQuestions(ano, dia, lang);

  if (!qs.length) {
    showToast('Erro', `Não foram encontradas questões para ENEM ${ano} Dia ${dia}.`, 'danger');
    return;
  }

  STATE.user.simulados.active = {
    id: `sim_${ano}_D${dia}_${Date.now()}`,
    ano: Number(ano),
    dia: Number(dia),
    lang,
    startedAtMs: Date.now(),
    durationSec,
    questionIds: qs.map(q => q.id),
    currentIndex: 0,
    responses: {}, // qId -> 'A'|'B'|'C'|'D'|'E'
    flags: {},     // qId -> true
    warningsFired: { w60: false, w30: false, w15: false }
  };

  STATE.simUi.omrFilter = 'all';
  STATE.simUi.pdfMode = 'crop';
  STATE.simUi.zoom = 1.0;

  saveProgress(true);
  playSound('sim_start');
  startSimuladoTicker();
  showSimSubview('exam');
  renderActiveSimExam();
  showToast('⏱️ Prova iniciada!', `ENEM ${ano} · Dia ${dia} valendo! Boa prova, futuro(a) médico(a)!`, 'info');
}

// ---------------- Active Exam Ticker & Time Warnings (1h, 30m, 15m, Time Up) ----------------

function startSimuladoTicker() {
  stopSimuladoTicker();
  tickSimuladoClock();
  STATE.simUi.tickIntervalId = setInterval(tickSimuladoClock, 500);
}

function stopSimuladoTicker() {
  if (STATE.simUi.tickIntervalId) {
    clearInterval(STATE.simUi.tickIntervalId);
    STATE.simUi.tickIntervalId = null;
  }
}

function tickSimuladoClock() {
  const active = STATE.user.simulados?.active;
  if (!active) {
    stopSimuladoTicker();
    updateSimNavBadge();
    return;
  }

  const rem = getSimuladoRemainingSec(active);
  const formatted = formatHMS(rem);

  const clockEl = document.getElementById('sim-clock-display');
  const boxEl = document.getElementById('sim-clock-box');
  const resumeClock = document.getElementById('sim-resume-clock');
  if (clockEl) clockEl.textContent = formatted;
  if (resumeClock) resumeClock.textContent = formatted;

  if (boxEl) {
    boxEl.classList.remove('warn-60', 'warn-30', 'warn-15');
    if (rem <= 900) boxEl.classList.add('warn-15');
    else if (rem <= 1800) boxEl.classList.add('warn-30');
    else if (rem <= 3600) boxEl.classList.add('warn-60');
  }

  updateSimNavBadge();

  if (!active.warningsFired) active.warningsFired = { w60: false, w30: false, w15: false };

  // Auto-end immediately when time runs out!
  if (rem <= 0) {
    finishActiveSimulado(true);
    return;
  }

  // Exact official milestones: 15 min, 30 min, 1 hour (checked from most urgent to least urgent)
  if (rem <= 900 && !active.warningsFired.w15) {
    active.warningsFired.w60 = true;
    active.warningsFired.w30 = true;
    active.warningsFired.w15 = true;
    saveProgress(false);
    fireSimuladoTimeWarning(15);
  } else if (rem <= 1800 && !active.warningsFired.w30) {
    active.warningsFired.w60 = true;
    active.warningsFired.w30 = true;
    saveProgress(false);
    fireSimuladoTimeWarning(30);
  } else if (rem <= 3600 && !active.warningsFired.w60) {
    active.warningsFired.w60 = true;
    saveProgress(false);
    fireSimuladoTimeWarning(60);
  }
}

function fireSimuladoTimeWarning(minutesLeft) {
  const active = STATE.user.simulados?.active;
  const totalQ = active ? active.questionIds.length : 90;
  const filled = active ? Object.keys(active.responses || {}).length : 0;
  const blank = totalQ - filled;

  playSound('sim_warn');

  const cfg = minutesLeft === 15
    ? {
        cls: 'w15',
        badge: '🚨 FALTAM 15 MINUTOS!',
        title: 'Atenção Final: Faltam apenas 15 minutos!',
        text: `Você tem <strong>${blank} questão(ões) em branco</strong> no Cartão-Resposta. Finalize o preenchimento das bolinhas agora — quando o relógio zerar, a prova encerra automaticamente!`,
        inline: `🚨 ATENÇÃO FINAL: Faltam menos de 15 minutos! (${blank} em branco no Cartão-Resposta)`
      }
    : minutesLeft === 30
      ? {
          cls: 'w30',
          badge: '⚠️ FALTAM 30 MINUTOS!',
          title: 'Atenção: Faltam 30 minutos para acabar a prova!',
          text: `Cartão-Resposta atual: <strong>${filled}/${totalQ} preenchidas</strong> (${blank} em branco). Hora de passar todas as respostas para o cartão com calma e revisar questões marcadas com 🚩.`,
          inline: `⚠️ AVISO OFICIAL: Faltam menos de 30 minutos! (${blank} em branco no Cartão-Resposta)`
        }
      : {
          cls: 'w60',
          badge: '⏰ FALTA 1 HORA!',
          title: 'Aviso Oficial: Falta 1 hora para o término da prova!',
          text: `Você já preencheu <strong>${filled}/${totalQ} questões</strong> no Cartão-Resposta (${blank} restantes). Ajuste seu ritmo para garantir tempo de revisão e preenchimento completo.`,
          inline: `⏰ AVISO OFICIAL: Falta menos de 1 hora para o fim da prova! (${filled}/${totalQ} preenchidas)`
        };

  const inlineEl = document.getElementById('sim-inline-warning');
  if (inlineEl) {
    inlineEl.className = `sim-inline-warning ${cfg.cls}`;
    inlineEl.innerHTML = `<span>${cfg.inline}</span><button type="button" class="btn btn-xs btn-ghost" onclick="this.parentElement.classList.add('hidden')">Ocultar</button>`;
  }

  openSimAlertModal(cfg.badge, cfg.title, cfg.text, 'Continuar Prova');
}

function openSimAlertModal(badgeText, title, bodyHtml, btnLabel = 'Entendi') {
  const modal = document.getElementById('sim-alert-modal');
  document.getElementById('sim-alert-badge').textContent = badgeText;
  document.getElementById('sim-alert-body').innerHTML = `
    <h3 style="font-size:1.2rem;margin-bottom:10px">${title}</h3>
    <p style="font-size:0.93rem;line-height:1.55">${bodyHtml}</p>
    <div class="flex-row mt-20" style="justify-content:flex-end">
      <button type="button" class="btn btn-primary" onclick="closeSimAlertModal()">${btnLabel}</button>
    </div>
  `;
  modal.classList.remove('hidden');
}

function closeSimAlertModal() {
  document.getElementById('sim-alert-modal').classList.add('hidden');
}

// ---------------- Active Exam Rendering & Official Cartão-Resposta ----------------

function renderActiveSimExam() {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  const spec = getSimuladoSpec(active.ano, active.dia);

  document.getElementById('sim-active-badge').textContent = `ENEM ${active.ano} · Dia ${active.dia}`;
  document.getElementById('sim-active-title').textContent = spec.labelAreas;

  const essayBtn = document.getElementById('btn-sim-view-essay');
  const essay = spec.hasEssay ? getEssayForYear(active.ano) : null;
  essayBtn.classList.toggle('hidden', !essay);

  // Restore inline warning bar if a milestone already passed
  const rem = getSimuladoRemainingSec(active);
  const inlineEl = document.getElementById('sim-inline-warning');
  if (inlineEl) {
    if (rem <= 900) {
      inlineEl.className = 'sim-inline-warning w15';
      inlineEl.innerHTML = `<span>🚨 ATENÇÃO FINAL: Faltam menos de 15 minutos!</span>`;
    } else if (rem <= 1800) {
      inlineEl.className = 'sim-inline-warning w30';
      inlineEl.innerHTML = `<span>⚠️ AVISO OFICIAL: Faltam menos de 30 minutos para o fim da prova!</span>`;
    } else if (rem <= 3600) {
      inlineEl.className = 'sim-inline-warning w60';
      inlineEl.innerHTML = `<span>⏰ AVISO OFICIAL: Falta menos de 1 hora para o término da prova!</span>`;
    } else {
      inlineEl.classList.add('hidden');
    }
  }

  tickSimuladoClock();
  renderActiveSimQuestion();
  renderSimOmrSheet();
}

function renderActiveSimQuestion() {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  const idx = Math.max(0, Math.min(active.questionIds.length - 1, active.currentIndex || 0));
  active.currentIndex = idx;
  const qId = active.questionIds[idx];
  const q = getQuestionById(qId);
  if (!q) return;

  const isEssayMode = STATE.simUi.pdfMode === 'essay';
  document.getElementById('sim-q-num-badge').textContent = isEssayMode ? `✍️ Proposta de Redação ${active.ano}` : `Questão ${q.numero}`;
  document.getElementById('sim-q-area-badge').textContent = isEssayMode ? 'Redação' : `${q.area} · ${AREA_META[q.area]?.name || q.area}`;
  document.getElementById('sim-q-area-badge').className = `badge ${isEssayMode ? 'badge-primary' : `badge-${q.area}`}`;
  document.getElementById('sim-q-pos-label').textContent = `${idx + 1} de ${active.questionIds.length}`;

  const isFlagged = Boolean(active.flags?.[qId]);
  const flagBtn = document.getElementById('btn-sim-flag');
  flagBtn.textContent = isFlagged ? '🚩 Marcada p/ revisar' : '🚩 Revisar depois';
  flagBtn.classList.toggle('btn-primary', isFlagged);
  flagBtn.classList.toggle('btn-secondary', !isFlagged);

  const baseBtn = document.getElementById('btn-sim-pdf-base');
  if (q.texto_base_page && !isEssayMode) {
    baseBtn.classList.remove('hidden');
    baseBtn.textContent = `📖 Texto-Base (Pág. ${q.texto_base_page})`;
    baseBtn.classList.toggle('active', STATE.simUi.pdfMode === 'base');
  } else {
    baseBtn.classList.add('hidden');
  }
  document.getElementById('btn-sim-pdf-crop').classList.toggle('active', STATE.simUi.pdfMode === 'crop');
  document.getElementById('btn-sim-pdf-full').classList.toggle('active', STATE.simUi.pdfMode === 'full');
  document.getElementById('sim-zoom-val').textContent = `${Math.round(STATE.simUi.zoom * 100)}%`;

  // Sync quick A-E bar with Cartão-Resposta
  const markedOpt = active.responses?.[qId] || null;
  document.querySelectorAll('#sim-quick-opts .sim-opt-btn').forEach(btn => {
    btn.className = 'opt-btn sim-opt-btn' + (btn.dataset.opt === markedOpt ? ' selected' : '');
  });

  document.getElementById('btn-sim-prev').disabled = idx === 0;
  document.getElementById('btn-sim-next').disabled = idx === active.questionIds.length - 1;

  // Highlight active row in OMR sheet
  document.querySelectorAll('.sim-omr-row').forEach(row => {
    row.classList.toggle('is-current', row.dataset.qid === qId);
  });

  renderSimuladoPdf(q, active);
}

async function renderSimuladoPdf(q, active) {
  const token = ++STATE.simUi.renderToken;
  const statusEl = document.getElementById('sim-pdf-status');
  const canvas = document.getElementById('sim-pdf-canvas');
  const inkCanvas = document.getElementById('sim-ink-canvas');
  const wrap = document.getElementById('sim-pdf-canvas-wrap');
  const fallback = document.getElementById('sim-pdf-fallback');

  const isEssayMode = STATE.simUi.pdfMode === 'essay';
  const essay = isEssayMode ? getEssayForYear(active.ano) : null;
  const filename = essay ? essay.arquivo_pdf : q.arquivo_pdf;
  const pageNum = essay
    ? essay.page
    : (STATE.simUi.pdfMode === 'base' && q.texto_base_page ? q.texto_base_page : q.page);
  const pdfUrl = `./pdfs/${encodeURIComponent(filename)}#page=${pageNum}`;

  if (typeof window.pdfjsLib === 'undefined') {
    statusEl.classList.add('hidden');
    wrap.classList.add('hidden');
    fallback.classList.remove('hidden');
    fallback.src = pdfUrl;
    return;
  }

  fallback.classList.add('hidden');
  wrap.classList.add('hidden');
  if (inkCanvas) inkCanvas.getContext('2d').clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  statusEl.classList.remove('hidden');
  statusEl.textContent = `⏳ Carregando ENEM ${active.ano} · Questão ${q.numero} (Pág. ${pageNum})...`;

  try {
    const baseScale = 1.8 * STATE.simUi.zoom;
    const doc = await getPdfDoc(filename);
    if (token !== STATE.simUi.renderToken) return;

    const extraPad = INK_STATE.sim.scratchpad ? Math.round(520 * STATE.simUi.zoom) : 0;
    await renderSmartQuestionCrop(
      doc, filename, pageNum, baseScale, q, STATE.simUi.zoom, canvas,
      (!isEssayMode && STATE.simUi.pdfMode === 'crop'), extraPad
    );
    if (token !== STATE.simUi.renderToken) return;

    statusEl.classList.add('hidden');
    wrap.classList.remove('hidden');
    syncInkOverlay('sim', isEssayMode ? `essay_${active.ano}` : q.id);

    // Prefetch next 2 questions in the simulado for instant switching
    const upcoming = [];
    const curIdx = active.currentIndex || 0;
    for (let offset = 1; offset <= 2; offset++) {
      const nid = active.questionIds[curIdx + offset];
      if (nid) {
        const nq = getQuestionById(nid);
        if (nq) upcoming.push(nq);
      }
    }
    prefetchQuestionsInBackground(upcoming, baseScale);
  } catch (err) {
    statusEl.classList.add('hidden');
    wrap.classList.add('hidden');
    fallback.classList.remove('hidden');
    fallback.src = pdfUrl;
  }
}

function renderSimOmrSheet() {
  const active = STATE.user.simulados?.active;
  const listEl = document.getElementById('sim-omr-list');
  if (!active || !listEl) return;

  const total = active.questionIds.length;
  const responses = active.responses || {};
  const flags = active.flags || {};
  const filled = Object.keys(responses).length;
  const blank = total - filled;
  const flagCount = Object.keys(flags).filter(k => flags[k]).length;

  document.getElementById('sim-filled-pill').textContent = `Cartão: ${filled} / ${total}`;
  document.getElementById('sim-omr-summary').textContent = `${filled} preenchidas · ${blank} em branco`;
  document.getElementById('sim-omr-flag-count').textContent = `🚩 ${flagCount}`;

  const curQId = active.questionIds[active.currentIndex || 0];
  const flt = STATE.simUi.omrFilter || 'all';
  const rows = [];

  for (let i = 0; i < total; i++) {
    const qId = active.questionIds[i];
    const q = getQuestionById(qId);
    if (!q) continue;
    const marked = responses[qId] || null;
    const flagged = Boolean(flags[qId]);
    if (flt === 'blank' && marked) continue;
    if (flt === 'filled' && !marked) continue;
    if (flt === 'flagged' && !flagged) continue;

    rows.push(`
      <div class="sim-omr-row ${qId === curQId ? 'is-current' : ''}" data-qid="${escapeAttr(qId)}">
        <button type="button" class="sim-omr-qnum" onclick="jumpToSimQuestion(${i})" title="Ir para Questão ${q.numero}">
          <span>${String(q.numero).padStart(2, '0')}</span>${flagged ? '<span>🚩</span>' : ''}
        </button>
        ${['A', 'B', 'C', 'D', 'E'].map(opt => `
          <button type="button" class="sim-omr-bubble ${marked === opt ? 'marked' : ''}" onclick="setSimAnswer('${escapeAttr(qId)}','${opt}',false)">${opt}</button>
        `).join('')}
      </div>
    `);
  }

  listEl.innerHTML = rows.length
    ? rows.join('')
    : '<p class="muted" style="padding:12px;text-align:center;font-size:0.82rem">Nenhuma questão neste filtro.</p>';
}

function jumpToSimQuestion(index) {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  active.currentIndex = Math.max(0, Math.min(active.questionIds.length - 1, index));
  if (STATE.simUi.pdfMode === 'essay') STATE.simUi.pdfMode = 'crop';
  renderActiveSimQuestion();
}

function navigateSimQuestion(delta) {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  jumpToSimQuestion((active.currentIndex || 0) + delta);
}

function setSimAnswer(qId, opt, fromQuickBar = false) {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  if (!active.responses) active.responses = {};
  if (active.responses[qId] === opt) {
    delete active.responses[qId];
  } else {
    active.responses[qId] = opt;
  }
  saveProgress(false);

  if (!fromQuickBar) {
    const idx = active.questionIds.indexOf(qId);
    if (idx !== -1 && idx !== active.currentIndex) {
      active.currentIndex = idx;
      if (STATE.simUi.pdfMode === 'essay') STATE.simUi.pdfMode = 'crop';
      renderActiveSimQuestion();
    } else {
      const curQId = active.questionIds[active.currentIndex || 0];
      const marked = active.responses[curQId] || null;
      document.querySelectorAll('#sim-quick-opts .sim-opt-btn').forEach(btn => {
        btn.className = 'opt-btn sim-opt-btn' + (btn.dataset.opt === marked ? ' selected' : '');
      });
    }
  } else {
    const marked = active.responses[qId] || null;
    document.querySelectorAll('#sim-quick-opts .sim-opt-btn').forEach(btn => {
      btn.className = 'opt-btn sim-opt-btn' + (btn.dataset.opt === marked ? ' selected' : '');
    });
  }
  renderSimOmrSheet();
}

function clearCurrentSimOption() {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  const qId = active.questionIds[active.currentIndex || 0];
  if (active.responses && active.responses[qId]) {
    delete active.responses[qId];
    saveProgress(false);
    renderActiveSimQuestion();
    renderSimOmrSheet();
  }
}

function toggleSimQuestionFlag() {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  const qId = active.questionIds[active.currentIndex || 0];
  if (!active.flags) active.flags = {};
  if (active.flags[qId]) delete active.flags[qId];
  else active.flags[qId] = true;
  saveProgress(false);
  renderActiveSimQuestion();
  renderSimOmrSheet();
}

function promptFinishSimuladoEarly() {
  const active = STATE.user.simulados?.active;
  if (!active) return;
  const total = active.questionIds.length;
  const filled = Object.keys(active.responses || {}).length;
  const blank = total - filled;
  const rem = formatHMS(getSimuladoRemainingSec(active));
  const msg = blank > 0
    ? `Você preencheu ${filled} de ${total} questões (${blank} ainda estão EM BRANCO no Cartão-Resposta) e ainda restam ${rem}.\n\nDeseja entregar e corrigir a prova agora mesmo?`
    : `Todas as ${total} questões estão preenchidas no Cartão-Resposta (restam ${rem}).\n\nConfirmar entrega da prova para correção?`;
  if (!confirm(msg)) return;
  finishActiveSimulado(false);
}

function finishActiveSimulado(autoEnded = false) {
  const active = STATE.user.simulados?.active;
  if (!active) return;

  stopSimuladoTicker();
  const nowMs = Date.now();
  const elapsedSec = autoEnded
    ? active.durationSec
    : Math.min(active.durationSec, Math.max(1, Math.round((nowMs - active.startedAtMs) / 1000)));

  let totalValid = 0, totalCorrect = 0, totalWrong = 0, totalBlank = 0, totalAnnulled = 0;
  const areaStats = {};
  const diffStats = {
    'Fácil': { valid: 0, correct: 0, wrong: 0, blank: 0 },
    'Médio': { valid: 0, correct: 0, wrong: 0, blank: 0 },
    'Difícil': { valid: 0, correct: 0, wrong: 0, blank: 0 }
  };

  for (const qId of active.questionIds) {
    const q = getQuestionById(qId);
    if (!q) continue;
    if (!areaStats[q.area]) areaStats[q.area] = { valid: 0, correct: 0, wrong: 0, blank: 0, annulled: 0 };
    if (q.anulada) {
      totalAnnulled++;
      areaStats[q.area].annulled++;
      continue;
    }
    totalValid++;
    areaStats[q.area].valid++;
    const dfKey = diffStats[q.dificuldade] ? q.dificuldade : 'Médio';
    diffStats[dfKey].valid++;

    const chosen = (active.responses || {})[qId] || null;
    if (!chosen) {
      totalBlank++;
      areaStats[q.area].blank++;
      diffStats[dfKey].blank++;
    } else if (chosen === q.gabarito) {
      totalCorrect++;
      areaStats[q.area].correct++;
      diffStats[dfKey].correct++;
    } else {
      totalWrong++;
      areaStats[q.area].wrong++;
      diffStats[dfKey].wrong++;
    }
  }

  const record = {
    id: active.id,
    ano: active.ano,
    dia: active.dia,
    lang: active.lang,
    startedAtMs: active.startedAtMs,
    finishedAtMs: nowMs,
    durationSec: active.durationSec,
    elapsedSec,
    autoEnded: Boolean(autoEnded),
    totalValid,
    totalCorrect,
    totalWrong,
    totalBlank,
    totalAnnulled,
    areaStats,
    diffStats,
    responses: { ...(active.responses || {}) },
    questionIds: [...active.questionIds]
  };

  if (!Array.isArray(STATE.user.simulados.history)) STATE.user.simulados.history = [];
  STATE.user.simulados.history.unshift(record);
  STATE.user.simulados.active = null;

  // Reward Medicina XP for completing an official simulado!
  const g = STATE.user.gamification;
  if (g) {
    const simXp = 100 + totalCorrect * 2;
    g.xp = (g.xp || 0) + simXp;
    const tk = todayKey();
    if (!g.dailyLog) g.dailyLog = {};
    if (!g.dailyLog[tk]) g.dailyLog[tk] = { answered: 0, correct: 0, reviews: 0, summaries: 0, xp: 0 };
    g.dailyLog[tk].xp += simXp;
    updateGamifyTopbar();
  }

  saveProgress(true);
  updateSimNavBadge();
  playSound('sim_finish');

  STATE.simUi.selectedReportId = record.id;
  STATE.simUi.reportFilter = 'all';

  // Ensure user lands on Simulados report
  const activeView = document.querySelector('.view.active')?.id.replace('view-', '');
  if (activeView !== 'simulados') {
    switchView('simulados');
  } else {
    showSimSubview('report');
    renderSimReport(record);
  }

  const pct = totalValid ? Math.round((totalCorrect / totalValid) * 100) : 0;
  if (autoEnded) {
    openSimAlertModal(
      '⏱️ TEMPO ESGOTADO!',
      'O tempo oficial terminou — Prova encerrada automaticamente!',
      `Seu Cartão-Resposta do <strong>ENEM ${record.ano} · Dia ${record.dia}</strong> foi recolhido e corrigido automaticamente.<br><br><strong>Resultado:</strong> ${totalCorrect} / ${totalValid} acertos (${pct}%) · ${totalWrong} erros · ${totalBlank} em branco.`,
      'Ver Relatório Completo'
    );
  } else {
    showToast('🏁 Simulado corrigido!', `ENEM ${record.ano} Dia ${record.dia}: ${totalCorrect}/${totalValid} (${pct}%)`, 'success');
    if (pct >= 75) launchConfetti(80);
  }
}

// ---------------- Post-Exam Report & Graded Cartão-Resposta ----------------

function openSimReportById(id) {
  const rep = (STATE.user.simulados?.history || []).find(h => h.id === id);
  if (!rep) return;
  STATE.simUi.selectedReportId = id;
  STATE.simUi.reportFilter = 'all';
  showSimSubview('report');
  renderSimReport(rep);
}

function setSimReportFilter(flt) {
  STATE.simUi.reportFilter = flt;
  const rep = (STATE.user.simulados?.history || []).find(h => h.id === STATE.simUi.selectedReportId);
  if (rep) renderSimReport(rep);
}

function renderSimReport(rep) {
  const panel = document.getElementById('sim-report-panel');
  if (!panel) return;
  const spec = getSimuladoSpec(rep.ano, rep.dia);
  const pct = rep.totalValid ? Math.round((rep.totalCorrect / rep.totalValid) * 100) : 0;
  const answered = rep.totalCorrect + rep.totalWrong;
  const minPerQ = answered ? ((rep.elapsedSec / 60) / answered).toFixed(1) : '—';
  const remSec = Math.max(0, (rep.durationSec || 0) - (rep.elapsedSec || 0));

  // Topic breakdown inside this exam
  const topicErrors = {};
  for (const qId of rep.questionIds) {
    const q = getQuestionById(qId);
    if (!q || q.anulada) continue;
    const ch = (rep.responses || {})[qId];
    if (ch !== q.gabarito) {
      if (!topicErrors[q.assunto]) topicErrors[q.assunto] = { area: q.area, count: 0 };
      topicErrors[q.assunto].count++;
    }
  }
  const topMissed = Object.entries(topicErrors).sort((a, b) => b[1].count - a[1].count).slice(0, 6);

  const flt = STATE.simUi.reportFilter || 'all';
  const cells = [];
  for (const qId of rep.questionIds) {
    const q = getQuestionById(qId);
    if (!q) continue;
    const ch = (rep.responses || {})[qId] || null;
    let status = 'blank', cls = 'is-blank', label = `— / ${q.gabarito}`;
    if (q.anulada) { status = 'annulled'; cls = 'is-annulled'; label = 'Anulada'; }
    else if (ch === q.gabarito) { status = 'ok'; cls = 'is-ok'; label = `✅ ${ch}`; }
    else if (ch) { status = 'err'; cls = 'is-err'; label = `❌ ${ch}→${q.gabarito}`; }

    if (flt === 'err' && status !== 'err' && status !== 'blank') continue;
    if (flt === 'blank' && status !== 'blank') continue;
    if (flt === 'ok' && status !== 'ok') continue;

    cells.push(`
      <button type="button" class="sim-graded-cell ${cls}" onclick="openSimQuestionInspector('${escapeAttr(rep.id)}','${escapeAttr(qId)}')">
        <span>Q${String(q.numero).padStart(2, '0')} <small class="muted">${q.area}</small></span>
        <span>${label}</span>
      </button>
    `);
  }

  panel.innerHTML = `
    <div class="section-header">
      <div>
        <span class="badge ${rep.autoEnded ? 'badge-dificil' : 'badge-facil'}">
          ${rep.autoEnded ? '⏱️ Encerrado automaticamente ao fim do tempo' : '✅ Prova entregue dentro do prazo'}
        </span>
        <h2 style="margin-top:6px">Relatório: ENEM ${rep.ano} · Dia ${rep.dia} (${spec.shortAreas})</h2>
        <p class="muted">Realizado em ${new Date(rep.finishedAtMs).toLocaleString('pt-BR')} · Tempo gasto: ${formatHMS(rep.elapsedSec)} (restou ${formatHMS(remSec)})</p>
      </div>
      <div class="flex-row gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-sm btn-secondary" onclick="backToSimLobby()">← Voltar aos Simulados</button>
        <button type="button" class="btn btn-sm btn-primary" onclick="openSimPrestart(${rep.ano}, ${rep.dia})">🔁 Refazer Prova</button>
      </div>
    </div>

    <div class="kpi-strip">
      <div class="kpi-card"><div class="kpi-label">Acertos Totais</div><div class="kpi-val" style="color:${pct >= 80 ? 'var(--success)' : 'var(--primary)'}">${rep.totalCorrect} / ${rep.totalValid}</div><div class="muted" style="font-size:0.78rem">${pct}% de aproveitamento</div></div>
      <div class="kpi-card"><div class="kpi-label">Erros · Em Branco</div><div class="kpi-val" style="color:var(--danger)">${rep.totalWrong} · ${rep.totalBlank}</div><div class="muted" style="font-size:0.78rem">${rep.totalAnnulled ? `${rep.totalAnnulled} anulada(s) INEP` : 'Todas válidas'}</div></div>
      <div class="kpi-card"><div class="kpi-label">Tempo Total</div><div class="kpi-val">${formatHMS(rep.elapsedSec)}</div><div class="muted" style="font-size:0.78rem">de ${formatHMS(rep.durationSec)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Ritmo Médio</div><div class="kpi-val">${minPerQ} min/q</div><div class="muted" style="font-size:0.78rem">por questão marcada</div></div>
    </div>

    <div class="grid-2col mt-20">
      <div class="card">
        <h3 style="margin-bottom:12px">📊 Desempenho por Área &amp; Dificuldade (TRI)</h3>
        ${Object.entries(rep.areaStats || {}).map(([ar, st]) => {
          const ap = st.valid ? Math.round((st.correct / st.valid) * 100) : 0;
          return `
            <div style="margin-bottom:10px">
              <div class="flex-row" style="justify-content:space-between;font-size:0.86rem;margin-bottom:4px">
                <span><span class="badge badge-${ar}">${ar}</span> <strong>${AREA_META[ar]?.name || ar}</strong></span>
                <span><strong>${st.correct}/${st.valid}</strong> (${ap}%) · TRI ~${estimateTriRangeFromRate(ar, ap)}</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${ap >= 80 ? 'success' : 'primary'}" style="width:${ap}%"></div></div>
            </div>
          `;
        }).join('')}
        <hr style="border:none;border-top:1px solid var(--border);margin:14px 0" />
        ${['Fácil', 'Médio', 'Difícil'].map(df => {
          const st = (rep.diffStats || {})[df] || { valid: 0, correct: 0 };
          const dp = st.valid ? Math.round((st.correct / st.valid) * 100) : 0;
          return `
            <div class="flex-row" style="justify-content:space-between;font-size:0.83rem;margin-bottom:5px">
              <span>Nível <strong>${df}</strong></span>
              <span>${st.correct} / ${st.valid} (${dp}%)</span>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card">
        <h3 style="margin-bottom:12px">🎯 Assuntos para Revisar desta Prova</h3>
        ${topMissed.length ? topMissed.map(([topic, info]) => `
          <div class="flex-row" style="justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:var(--surface-alt);border:1px solid var(--border);margin-bottom:6px;font-size:0.83rem">
            <span><span class="badge badge-${info.area}">${info.area}</span> <strong>${escapeHtml(topic)}</strong> (${info.count} erro/branco)</span>
            <button type="button" class="btn btn-xs btn-secondary" onclick="openSummaryModal('${escapeAttr(topic)}')">📖 Resumo</button>
          </div>
        `).join('') : '<p class="muted">🎉 Gabaritou! Nenhum erro registrado nesta prova!</p>'}
      </div>
    </div>

    <div class="card mt-20">
      <div class="card-header">
        <div>
          <h3>📝 Cartão-Resposta Corrigido (Toque em qualquer questão para ver PDF e Explicação)</h3>
          <span class="muted" style="font-size:0.82rem">Verde = Acerto · Vermelho = Erro (sua marcação → gabarito) · Cinza = Em branco</span>
        </div>
        <div class="flex-row gap-6" style="flex-wrap:wrap">
          <button type="button" class="chip-btn ${flt === 'all' ? 'active' : ''}" onclick="setSimReportFilter('all')">Todas (${rep.questionIds.length})</button>
          <button type="button" class="chip-btn ${flt === 'err' ? 'active' : ''}" onclick="setSimReportFilter('err')">Erros + Branco (${rep.totalWrong + rep.totalBlank})</button>
          <button type="button" class="chip-btn ${flt === 'blank' ? 'active' : ''}" onclick="setSimReportFilter('blank')">Em Branco (${rep.totalBlank})</button>
          <button type="button" class="chip-btn ${flt === 'ok' ? 'active' : ''}" onclick="setSimReportFilter('ok')">Acertos (${rep.totalCorrect})</button>
        </div>
      </div>
      <div class="sim-graded-grid">${cells.join('')}</div>
    </div>
  `;
}

async function openSimQuestionInspector(attemptId, qId) {
  const rep = (STATE.user.simulados?.history || []).find(h => h.id === attemptId);
  const q = getQuestionById(qId);
  if (!rep || !q) return;

  const ch = (rep.responses || {})[qId] || null;
  const ok = !q.anulada && ch === q.gabarito;
  const refs = findBestStudyReferences(q);
  const topDeep = refs.topDeepMatches?.[0] || null;
  const deepCap = topDeep?.cap || null;
  const deepSec = topDeep?.sec || null;

  document.getElementById('sim-review-q-badge').textContent = `🔍 ENEM ${q.ano} · Questão ${q.numero} (${q.area} · ${q.dificuldade})`;
  document.getElementById('sim-review-q-body').innerHTML = `
    <div class="answer-feedback ${q.anulada ? 'annulled' : ok ? 'correct' : 'wrong'}" style="margin-bottom:14px">
      ${q.anulada
        ? '⚠️ Questão oficialmente anulada pelo INEP.'
        : ok
          ? `✅ Você acertou! Marcou ${ch} (Gabarito oficial: ${q.gabarito})`
          : ch
            ? `❌ Você marcou ${ch} · Gabarito oficial: ${q.gabarito}`
            : `⚪ Deixada em branco · Gabarito oficial: ${q.gabarito}`}
    </div>
    <div class="mb-12">
      <span class="badge badge-${q.area}">${q.disciplina}</span>
      <span class="badge badge-info">${escapeHtml(q.assunto)}</span>
    </div>
    <div class="pdf-stage" style="max-height:420px;margin-bottom:14px">
      <div id="sim-rev-pdf-status" class="pdf-status-msg">Renderizando questão...</div>
      <div class="pdf-canvas-wrap"><canvas id="sim-rev-pdf-canvas"></canvas></div>
    </div>
    <div class="sum-central-box">
      <strong>💡 Explicação Oficial (${escapeHtml(q.titulo || '')}):</strong>
      <p class="mt-6" style="line-height:1.55">${escapeHtml(q.explicacao || 'Sem explicação cadastrada.')}</p>
    </div>
    ${(() => {
      const simAltHtml = renderAlternativesAnalysisHtml(q, ch);
      return simAltHtml ? `<div class="mt-12">${simAltHtml}</div>` : '';
    })()}
    <div class="flex-row gap-8 mt-16" style="flex-wrap:wrap">
      ${deepCap ? `<button type="button" class="btn btn-sm btn-primary" onclick="closeSimReviewQModal();openDeepChapterModal('${escapeAttr(deepCap.id)}', ${deepSec?.id ? `'${escapeAttr(deepSec.id)}'` : 'null'})">📘 Resumo Aprofundado: ${escapeHtml(deepCap.titulo)}</button>` : ''}
      ${STATE.resumos?.[q.assunto] ? `<button type="button" class="btn btn-sm btn-secondary" onclick="closeSimReviewQModal();openSummaryModal('${escapeAttr(q.assunto)}')">📖 Resumo ENEM: ${escapeHtml(q.assunto)}</button>` : ''}
    </div>
  `;

  document.getElementById('sim-review-q-modal').classList.remove('hidden');

  // Render smart cropped question PDF inside modal
  try {
    if (typeof window.pdfjsLib !== 'undefined') {
      const doc = await getPdfDoc(q.arquivo_pdf);
      const cv = document.getElementById('sim-rev-pdf-canvas');
      const st = document.getElementById('sim-rev-pdf-status');
      if (cv) {
        await renderSmartQuestionCrop(doc, q.arquivo_pdf, q.page, 1.55, q, 0.85, cv, true, 0);
      }
      if (st) st.classList.add('hidden');
    }
  } catch (e) {}
}

function closeSimReviewQModal() {
  document.getElementById('sim-review-q-modal').classList.add('hidden');
}

// ==========================================================================
// GITHUB SECRET GIST AUTOMATIC CLOUD SYNC (PC <-> CELULAR <-> TABLET)
// ==========================================================================

const GH_SYNC_STORAGE_KEY = 'med_enem_gh_sync_v1';
const GH_SYNC_FILENAME = 'med_enem_pro_sync.json';
const GH_SYNC_DESCRIPTION = 'MED ENEM PRO - Sincronizacao Automatica Privada (Nao apagar)';

const GH_SYNC = {
  token: null,
  gistId: null,
  username: null,
  lastSyncAt: null,
  status: 'disconnected', // 'disconnected' | 'syncing' | 'synced' | 'error'
  errorMsg: '',
  pendingPush: false,
  pushTimer: null,
  inFlight: false
};

function ghSyncLoadConfig() {
  try {
    const raw = localStorage.getItem(GH_SYNC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.token) {
        GH_SYNC.token = String(parsed.token).trim();
        GH_SYNC.gistId = parsed.gistId || null;
        GH_SYNC.username = parsed.username || null;
        GH_SYNC.lastSyncAt = parsed.lastSyncAt || null;
        GH_SYNC.status = GH_SYNC.gistId ? 'synced' : 'disconnected';
      }
    }
  } catch (e) {}
  updateGitHubSyncPill();
}

function ghSyncSaveConfig() {
  try {
    if (!GH_SYNC.token) {
      localStorage.removeItem(GH_SYNC_STORAGE_KEY);
    } else {
      localStorage.setItem(GH_SYNC_STORAGE_KEY, JSON.stringify({
        token: GH_SYNC.token,
        gistId: GH_SYNC.gistId,
        username: GH_SYNC.username,
        lastSyncAt: GH_SYNC.lastSyncAt
      }));
    }
  } catch (e) {}
  updateGitHubSyncPill();
}

function updateGitHubSyncPill() {
  const pill = document.getElementById('btn-gh-sync');
  const icon = document.getElementById('gh-sync-icon');
  const lbl = document.getElementById('gh-sync-label');
  if (!pill || !icon || !lbl) return;
  pill.classList.remove('is-synced', 'is-syncing', 'is-error');
  if (!GH_SYNC.token || !GH_SYNC.gistId) {
    icon.textContent = '☁️';
    lbl.textContent = 'Sync';
    pill.title = 'Conectar Sincronização Automática via GitHub (PC ↔ Celular)';
  } else if (GH_SYNC.status === 'syncing') {
    pill.classList.add('is-syncing');
    icon.textContent = '🔄';
    lbl.textContent = 'Sync...';
    pill.title = 'Sincronizando com o GitHub...';
  } else if (GH_SYNC.status === 'error') {
    pill.classList.add('is-error');
    icon.textContent = '⚠️';
    lbl.textContent = 'Sync';
    pill.title = `Erro na última sincronização: ${GH_SYNC.errorMsg || 'verifique a conexão'}`;
  } else {
    pill.classList.add('is-synced');
    icon.textContent = '☁️';
    lbl.textContent = 'Sync ✓';
    const ts = GH_SYNC.lastSyncAt ? new Date(GH_SYNC.lastSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    pill.title = `Sincronizado via GitHub (@${GH_SYNC.username || 'conectado'})${ts ? ` às ${ts}` : ''}`;
  }
}

function applyMergedRemoteState(remoteState, persistToLocalServer = true) {
  if (!remoteState || typeof remoteState !== 'object') return false;
  const beforeSig = JSON.stringify({
    a: Object.keys(STATE.user.answers || {}).length,
    x: STATE.user.gamification?.xp || 0,
    n: Object.keys(STATE.user.notes || {}).length,
    s: (STATE.user.simulados?.history || []).length,
    r: Object.keys(STATE.user.srs?.items || {}).length
  });
  mergeUserState(remoteState, true);
  const afterSig = JSON.stringify({
    a: Object.keys(STATE.user.answers || {}).length,
    x: STATE.user.gamification?.xp || 0,
    n: Object.keys(STATE.user.notes || {}).length,
    s: (STATE.user.simulados?.history || []).length,
    r: Object.keys(STATE.user.srs?.items || {}).length
  });
  const changed = beforeSig !== afterSig;
  try { localStorage.setItem('med_enem_pro_state_v1', JSON.stringify(STATE.user)); } catch (e) {}
  if (persistToLocalServer && STATE.hasLocalServer) {
    flushProgressToServer(false);
  }
  if (changed) {
    STATE.planDays = buildStudyPlan();
    updateGamifyTopbar();
    updateNavReviewBadge();
    const activeView = document.querySelector('.view.active')?.id.replace('view-', '');
    if (activeView === 'dashboard') renderDashboard();
    else if (activeView === 'planner') renderPlanner();
    else if (activeView === 'reviews') renderReviewsView();
    else if (activeView === 'performance') renderPerformance();
    else if (activeView === 'simulados') renderSimuladosView();
  }
  return changed;
}

function ghHeaders(token = GH_SYNC.token) {
  return {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };
}

async function ghFetchGistContent(gistId, token = GH_SYNC.token) {
  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: ghHeaders(token),
    cache: 'no-store'
  });
  if (!res.ok) throw new Error(`GitHub respondeu HTTP ${res.status}`);
  const gist = await res.json();
  const file = gist.files?.[GH_SYNC_FILENAME];
  if (!file) return null;
  let text = file.content || '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url, { cache: 'no-store' });
    if (rawRes.ok) text = await rawRes.text();
  }
  if (!text.trim()) return null;
  return JSON.parse(text);
}

async function ghPatchGist(gistId, userObj, token = GH_SYNC.token, keepalive = false) {
  const body = JSON.stringify({
    description: GH_SYNC_DESCRIPTION,
    files: {
      [GH_SYNC_FILENAME]: {
        content: JSON.stringify(userObj)
      }
    }
  });
  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    headers: ghHeaders(token),
    body,
    keepalive
  });
  if (!res.ok) throw new Error(`Erro ao salvar no GitHub (HTTP ${res.status})`);
  return res.json();
}

function scheduleGitHubPush(immediate = false) {
  if (!GH_SYNC.token || !GH_SYNC.gistId) return;
  GH_SYNC.pendingPush = true;
  clearTimeout(GH_SYNC.pushTimer);
  if (immediate) {
    ghSyncPushOnly();
  } else {
    GH_SYNC.pushTimer = setTimeout(() => ghSyncPushOnly(), 1500);
  }
}

function ghSyncPushKeepalive() {
  if (!GH_SYNC.token || !GH_SYNC.gistId) return;
  GH_SYNC.pendingPush = false;
  clearTimeout(GH_SYNC.pushTimer);
  ghPatchGist(GH_SYNC.gistId, STATE.user, GH_SYNC.token, true).catch(() => {});
}

async function ghSyncPushOnly() {
  if (!GH_SYNC.token || !GH_SYNC.gistId || GH_SYNC.inFlight) return;
  GH_SYNC.inFlight = true;
  GH_SYNC.pendingPush = false;
  GH_SYNC.status = 'syncing';
  updateGitHubSyncPill();
  try {
    await ghPatchGist(GH_SYNC.gistId, STATE.user, GH_SYNC.token, false);
    GH_SYNC.lastSyncAt = Date.now();
    GH_SYNC.status = 'synced';
    GH_SYNC.errorMsg = '';
    ghSyncSaveConfig();
  } catch (err) {
    GH_SYNC.status = 'error';
    GH_SYNC.errorMsg = err.message;
    GH_SYNC.pendingPush = true;
    updateGitHubSyncPill();
  } finally {
    GH_SYNC.inFlight = false;
  }
}

async function ghSyncPullAndMerge(showFeedback = false) {
  if (!GH_SYNC.token || !GH_SYNC.gistId || GH_SYNC.inFlight) return false;
  GH_SYNC.inFlight = true;
  GH_SYNC.status = 'syncing';
  updateGitHubSyncPill();
  try {
    const remoteState = await ghFetchGistContent(GH_SYNC.gistId, GH_SYNC.token);
    const changed = remoteState ? applyMergedRemoteState(remoteState, true) : false;
    GH_SYNC.lastSyncAt = Date.now();
    GH_SYNC.status = 'synced';
    GH_SYNC.errorMsg = '';
    ghSyncSaveConfig();
    if (showFeedback && changed) {
      showToast('☁️ Atualizado do GitHub!', 'Seu progresso mais recente foi sincronizado automaticamente.', 'success');
    }
    return true;
  } catch (err) {
    GH_SYNC.status = 'error';
    GH_SYNC.errorMsg = err.message;
    updateGitHubSyncPill();
    return false;
  } finally {
    GH_SYNC.inFlight = false;
  }
}

async function ghSyncTwoWay(silent = false) {
  if (!GH_SYNC.token || !GH_SYNC.gistId) return false;
  if (GH_SYNC.inFlight) return false;
  GH_SYNC.inFlight = true;
  GH_SYNC.pendingPush = false;
  clearTimeout(GH_SYNC.pushTimer);
  GH_SYNC.status = 'syncing';
  updateGitHubSyncPill();
  try {
    const remoteState = await ghFetchGistContent(GH_SYNC.gistId, GH_SYNC.token);
    if (remoteState) {
      applyMergedRemoteState(remoteState, true);
    }
    await ghPatchGist(GH_SYNC.gistId, STATE.user, GH_SYNC.token, false);
    GH_SYNC.lastSyncAt = Date.now();
    GH_SYNC.status = 'synced';
    GH_SYNC.errorMsg = '';
    ghSyncSaveConfig();
    if (!silent) {
      const ans = Object.keys(STATE.user.answers || {}).length;
      const xp = STATE.user.gamification?.xp || 0;
      showToast('☁️ Sincronizado com GitHub!', `${ans} questões · ${xp.toLocaleString('pt-BR')} XP salvos na nuvem privada.`, 'success');
      if (!document.getElementById('github-sync-modal').classList.contains('hidden')) {
        renderGitHubSyncModal();
      }
    }
    return true;
  } catch (err) {
    GH_SYNC.status = 'error';
    GH_SYNC.errorMsg = err.message;
    updateGitHubSyncPill();
    if (!silent) {
      showToast('Erro ao sincronizar', err.message, 'danger');
      if (!document.getElementById('github-sync-modal').classList.contains('hidden')) {
        renderGitHubSyncModal();
      }
    }
    return false;
  } finally {
    GH_SYNC.inFlight = false;
  }
}

async function ghSyncConnectFromModal() {
  const inp = document.getElementById('gh-token-input');
  const st = document.getElementById('gh-modal-status');
  const btn = document.getElementById('btn-gh-connect');
  const token = (inp?.value || '').trim();
  if (!token || token.length < 10) {
    if (st) { st.className = 'gh-status-line err'; st.textContent = '⚠️ Cole o Token pessoal do GitHub (começa com ghp_ ou github_pat_).'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '🔄 Conectando ao GitHub...'; }
  if (st) { st.className = 'gh-status-line'; st.textContent = 'Validando token e procurando seu arquivo privado de sincronização...'; }

  try {
    // 1. Validate token and get username
    const userRes = await fetch('https://api.github.com/user', { headers: ghHeaders(token), cache: 'no-store' });
    if (!userRes.ok) throw new Error('Token inválido ou sem permissão. Confira se marcou a caixa "gist".');
    const userInfo = await userRes.json();

    // 2. Auto-discover existing secret Gist (med_enem_pro_sync.json)
    const listRes = await fetch('https://api.github.com/gists?per_page=100', { headers: ghHeaders(token), cache: 'no-store' });
    if (!listRes.ok) throw new Error('Token não tem permissão "gist". Gere um token clássico marcando a opção "gist".');
    const gists = await listRes.json();
    let existing = (Array.isArray(gists) ? gists : []).find(g => g.files && g.files[GH_SYNC_FILENAME]);

    let gistId = null;
    if (existing) {
      gistId = existing.id;
      const remoteState = await ghFetchGistContent(gistId, token);
      if (remoteState) {
        applyMergedRemoteState(remoteState, true);
      }
      await ghPatchGist(gistId, STATE.user, token, false);
    } else {
      // 3. Create brand-new SECRET Gist (public: false)
      const createRes = await fetch('https://api.github.com/gists', {
        method: 'POST',
        headers: ghHeaders(token),
        body: JSON.stringify({
          description: GH_SYNC_DESCRIPTION,
          public: false,
          files: {
            [GH_SYNC_FILENAME]: {
              content: JSON.stringify(STATE.user)
            }
          }
        })
      });
      if (!createRes.ok) throw new Error(`Não foi possível criar o Gist privado (HTTP ${createRes.status}). Confira a permissão "gist".`);
      const created = await createRes.json();
      gistId = created.id;
    }

    GH_SYNC.token = token;
    GH_SYNC.gistId = gistId;
    GH_SYNC.username = userInfo.login || 'GitHub';
    GH_SYNC.lastSyncAt = Date.now();
    GH_SYNC.status = 'synced';
    GH_SYNC.errorMsg = '';
    ghSyncSaveConfig();

    renderGitHubSyncModal();
    const ans = Object.keys(STATE.user.answers || {}).length;
    showToast('☁️ GitHub Sync ativado!', `Conectado como @${GH_SYNC.username} (${ans} questões sincronizadas)!`, 'success');
  } catch (err) {
    if (st) { st.className = 'gh-status-line err'; st.textContent = `❌ ${err.message}`; }
    if (btn) { btn.disabled = false; btn.textContent = '🔌 Conectar e Ativar Sync Automático'; }
  }
}

function ghSyncDisconnect() {
  if (!confirm('Desconectar a sincronização automática deste aparelho? Seus dados continuam salvos localmente e no seu Gist privado do GitHub.')) return;
  clearTimeout(GH_SYNC.pushTimer);
  GH_SYNC.token = null;
  GH_SYNC.gistId = null;
  GH_SYNC.username = null;
  GH_SYNC.lastSyncAt = null;
  GH_SYNC.status = 'disconnected';
  GH_SYNC.errorMsg = '';
  GH_SYNC.pendingPush = false;
  ghSyncSaveConfig();
  renderGitHubSyncModal();
  showToast('Desconectado', 'Sincronização automática removida deste aparelho.', 'info');
}

function openGitHubSyncModal() {
  renderGitHubSyncModal();
  document.getElementById('github-sync-modal').classList.remove('hidden');
}

function closeGitHubSyncModal() {
  document.getElementById('github-sync-modal').classList.add('hidden');
}

function renderGitHubSyncModal() {
  const body = document.getElementById('github-sync-modal-body');
  if (!body) return;
  const totalAns = Object.keys(STATE.user.answers || {}).length;
  const totalXp = STATE.user.gamification?.xp || 0;
  const totalSims = (STATE.user.simulados?.history || []).length;

  if (GH_SYNC.token && GH_SYNC.gistId) {
    const lastStr = GH_SYNC.lastSyncAt ? new Date(GH_SYNC.lastSyncAt).toLocaleString('pt-BR') : 'Agora';
    body.innerHTML = `
      <div class="sum-central-box mb-16">
        <strong>✅ Sincronização Automática ATIVA!</strong><br>
        Conectado à sua conta <strong>@${escapeHtml(GH_SYNC.username || 'GitHub')}</strong> (Gist privado secreto). Tudo o que você responder, revisar, anotar ou fizer em simulados no PC ou no celular sincroniza sozinho — sempre unindo dados sem apagar nada!
      </div>
      <div class="gh-sync-box">
        <div class="flex-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
          <span class="badge badge-facil">🔒 Gist Secreto Privado</span>
          <span class="muted" style="font-size:0.82rem">Última sincronização: <strong>${lastStr}</strong></span>
        </div>
        <div class="gh-status-line ${GH_SYNC.status === 'error' ? 'err' : 'ok'}" id="gh-modal-status">
          ${GH_SYNC.status === 'error'
            ? `⚠️ Erro recente: ${escapeHtml(GH_SYNC.errorMsg)}`
            : `✅ Tudo sincronizado: ${totalAns} questões · ${totalXp.toLocaleString('pt-BR')} XP · ${totalSims} simulado(s).`}
        </div>
        <div class="flex-row gap-8" style="flex-wrap:wrap">
          <button type="button" class="btn btn-primary" onclick="ghSyncTwoWay(false)">🔄 Sincronizar Agora</button>
          <button type="button" class="btn btn-sm btn-ghost-danger" onclick="ghSyncDisconnect()">Desconectar deste aparelho</button>
        </div>
        <p class="muted" style="font-size:0.8rem">
          <strong>Para conectar o outro aparelho (celular ou PC):</strong> basta colar o <strong>mesmo Token</strong> lá uma única vez — o app encontra seu Gist privado automaticamente!
        </p>
      </div>
    `;
    return;
  }

  body.innerHTML = `
    <div class="sum-central-box mb-16">
      <strong>☁️ Sincronize automaticamente PC ↔ Celular ↔ Tablet usando seu GitHub!</strong><br>
      Seus dados (<strong>${totalAns} questões · ${totalXp.toLocaleString('pt-BR')} XP</strong>) ficam salvos num <strong>Gist Secreto Privado</strong> da sua conta GitHub — só você tem acesso, e a sincronização acontece sozinha ao responder questões ou abrir o app.
    </div>
    <div class="gh-sync-box">
      <strong>Como ativar (leva 30 segundos, só 1 vez):</strong>
      <ol class="gh-step-list">
        <li>Abra este link no GitHub (já vem com a permissão mínima <code>gist</code> marcada):<br>
          <a href="https://github.com/settings/tokens/new?scopes=gist&description=MED-ENEM-PRO-Sync" target="_blank" rel="noopener" style="color:var(--primary);font-weight:700">👉 Criar Token no GitHub (só permissão gist) ↗</a>
        </li>
        <li>Escolha <strong>No expiration</strong> (ou 1 ano), clique no botão verde <strong>Generate token</strong> e copie o código gerado (<code>ghp_...</code>).</li>
        <li>Cole o token abaixo e clique em <strong>Conectar</strong>. Depois, cole o <strong>mesmo token</strong> no celular — pronto, sincronização 100% automática!</li>
      </ol>
      <input id="gh-token-input" type="password" class="select-input" placeholder="Cole seu token aqui (ghp_...)" autocomplete="off" />
      <button id="btn-gh-connect" type="button" class="btn btn-primary" onclick="ghSyncConnectFromModal()">🔌 Conectar e Ativar Sync Automático</button>
      <div id="gh-modal-status" class="gh-status-line">Seu token fica salvo apenas no navegador deste aparelho (nunca vai para o código público).</div>
    </div>
  `;
}

// ==========================================================================
// TABLET STYLUS / PEN ANNOTATION & CALCULATION SCRATCHPAD ENGINE
// ==========================================================================

const INK_COLORS = [
  { hex: '#111827', name: 'Preto' },
  { hex: '#2563eb', name: 'Azul' },
  { hex: '#dc2626', name: 'Vermelho' },
  { hex: '#059669', name: 'Verde' },
  { hex: '#facc15', name: 'Amarelo' }
];

const INK_STATE = {
  strokesByKey: {}, // `${ctxKey}:${qId}` -> Array<{ tool, color, size, points: [[nx, ny, pressure], ...] }>
  solver: {
    enabled: false,
    tool: 'pen', // 'pen' | 'highlighter' | 'eraser'
    lastDrawTool: 'pen',
    color: '#2563eb',
    penSize: 3,      // 1.8 = Fina, 3 = Média, 5.5 = Grossa
    eraserSize: 28,  // 14 = Pequena, 28 = Média, 48 = Grande
    palmReject: false,
    scratchpad: false,
    currentQId: null,
    drawing: false,
    activePointerId: null,
    activeStroke: null
  },
  sim: {
    enabled: false,
    tool: 'pen',
    lastDrawTool: 'pen',
    color: '#2563eb',
    penSize: 3,
    eraserSize: 28,
    palmReject: false,
    scratchpad: false,
    currentQId: null,
    drawing: false,
    activePointerId: null,
    activeStroke: null
  }
};

function getInkEls(ctxKey) {
  if (ctxKey === 'sim') {
    return {
      toggleBtn: document.getElementById('btn-toggle-ink-sim'),
      toolbar: document.getElementById('ink-toolbar-sim'),
      fab: document.getElementById('ink-fab-sim'),
      eraserRing: document.getElementById('ink-eraser-ring-sim'),
      pdfCanvas: document.getElementById('sim-pdf-canvas'),
      inkCanvas: document.getElementById('sim-ink-canvas')
    };
  }
  return {
    toggleBtn: document.getElementById('btn-toggle-ink-solver'),
    toolbar: document.getElementById('ink-toolbar-solver'),
    fab: document.getElementById('ink-fab-solver'),
    eraserRing: document.getElementById('ink-eraser-ring-solver'),
    pdfCanvas: document.getElementById('pdf-canvas'),
    inkCanvas: document.getElementById('pdf-ink-canvas')
  };
}

function initInkEngine() {
  for (const ctxKey of ['solver', 'sim']) {
    const els = getInkEls(ctxKey);
    if (els.toggleBtn) {
      els.toggleBtn.addEventListener('click', () => toggleInkMode(ctxKey));
    }
    if (els.inkCanvas) {
      bindInkCanvasPointers(ctxKey, els.inkCanvas);
    }
    renderInkToolbar(ctxKey);
  }
}

function toggleInkMode(ctxKey) {
  const st = INK_STATE[ctxKey];
  st.enabled = !st.enabled;
  const els = getInkEls(ctxKey);
  if (els.toggleBtn) {
    els.toggleBtn.classList.toggle('ink-btn-active', st.enabled);
    els.toggleBtn.textContent = st.enabled ? '✏️ Caneta ON' : '✏️ Caneta';
  }
  if (els.toolbar) {
    els.toolbar.classList.toggle('hidden', !st.enabled);
  }
  if (els.fab) {
    els.fab.classList.toggle('hidden', !st.enabled);
  }
  updateInkCanvasClasses(ctxKey);
  renderInkToolbar(ctxKey);
}

function updateInkCanvasClasses(ctxKey) {
  const st = INK_STATE[ctxKey];
  const { inkCanvas, eraserRing } = getInkEls(ctxKey);
  if (!inkCanvas) return;
  inkCanvas.classList.toggle('is-drawing', st.enabled);
  inkCanvas.classList.toggle('tool-eraser', st.enabled && st.tool === 'eraser');
  const stage = inkCanvas.closest('.pdf-ink-stage');
  if (stage) stage.classList.toggle('is-ink-active', st.enabled);
  if (eraserRing && (!st.enabled || st.tool !== 'eraser')) {
    eraserRing.classList.add('hidden');
  }
}

function renderInkToolbar(ctxKey) {
  const st = INK_STATE[ctxKey];
  const { toolbar } = getInkEls(ctxKey);
  if (!toolbar) return;

  const isEraser = st.tool === 'eraser';

  toolbar.innerHTML = `
    <div class="ink-group">
      <button type="button" class="btn btn-xs ${st.tool === 'pen' ? 'ink-btn-active' : 'btn-secondary'}" onclick="setInkTool('${ctxKey}','pen')" title="Caneta">✏️ Caneta</button>
      <button type="button" class="btn btn-xs ${st.tool === 'highlighter' ? 'ink-btn-active' : 'btn-secondary'}" onclick="setInkTool('${ctxKey}','highlighter')" title="Marca-texto translúcido">🖍️ Grifar</button>
      <button type="button" class="btn btn-xs ${isEraser ? 'ink-btn-active' : 'btn-secondary'}" onclick="setInkTool('${ctxKey}','eraser')" title="Borracha (apaga só a tinta)">🧹 Borracha</button>
    </div>

    ${!isEraser ? `
      <div class="ink-group" title="Cor da tinta">
        ${INK_COLORS.map(c => `
          <button type="button" class="ink-swatch ${st.color === c.hex ? 'active' : ''}" style="background:${c.hex}" title="${c.name}" onclick="setInkColor('${ctxKey}','${c.hex}')"></button>
        `).join('')}
      </div>
    ` : ''}

    <div class="ink-group" title="${isEraser ? 'Tamanho da Borracha (independente da caneta)' : 'Grossura da Caneta / Marca-Texto'}">
      <span class="muted" style="font-size:0.74rem;font-weight:700">${isEraser ? '🧹 Borracha:' : '✏️ Traço:'}</span>
      ${isEraser ? `
        <button type="button" class="btn btn-xs ${st.eraserSize === 14 ? 'ink-btn-active' : 'btn-secondary'}" onclick="setEraserSize('${ctxKey}',14)" title="Borracha pequena (precisão)">Peq.</button>
        <button type="button" class="btn btn-xs ${st.eraserSize === 28 ? 'ink-btn-active' : 'btn-secondary'}" onclick="setEraserSize('${ctxKey}',28)" title="Borracha média">Média</button>
        <button type="button" class="btn btn-xs ${st.eraserSize === 48 ? 'ink-btn-active' : 'btn-secondary'}" onclick="setEraserSize('${ctxKey}',48)" title="Borracha grande (apagar contas rápido)">Grande</button>
      ` : `
        <button type="button" class="btn btn-xs ${st.penSize === 1.8 ? 'ink-btn-active' : 'btn-secondary'}" onclick="setInkSize('${ctxKey}',1.8)" title="Traço fino">Fina</button>
        <button type="button" class="btn btn-xs ${st.penSize === 3 ? 'ink-btn-active' : 'btn-secondary'}" onclick="setInkSize('${ctxKey}',3)" title="Traço médio">Média</button>
        <button type="button" class="btn btn-xs ${st.penSize === 5.5 ? 'ink-btn-active' : 'btn-secondary'}" onclick="setInkSize('${ctxKey}',5.5)" title="Traço grosso">Grossa</button>
      `}
    </div>

    <div class="ink-group">
      <button type="button" class="btn btn-xs ${st.palmReject ? 'ink-btn-active' : 'btn-secondary'}" onclick="toggleInkPalmReject('${ctxKey}')" title="Quando ligado, só a caneta (S-Pen) escreve; a palma é ignorada e 1 dedo rola a página">🖐️ Só Caneta</button>
      <button type="button" class="btn btn-xs ${st.scratchpad ? 'ink-btn-active' : 'btn-secondary'}" onclick="toggleInkScratchpad('${ctxKey}')" title="Adiciona uma folha quadriculada de cálculos abaixo da questão">📐 + Contas</button>
      <button type="button" class="btn btn-xs btn-secondary" onclick="undoInkStroke('${ctxKey}')" title="Desfazer último traço">↩️</button>
      <button type="button" class="btn btn-xs btn-ghost-danger" onclick="clearInkCanvas('${ctxKey}')" title="Limpar todo o rascunho desta questão">🗑️</button>
    </div>
  `;

  const { fab } = getInkEls(ctxKey);
  if (fab) {
    fab.classList.toggle('hidden', !st.enabled);
    fab.innerHTML = `
      <button type="button" class="${!isEraser ? 'is-active' : ''}" onclick="setInkTool('${ctxKey}','${st.lastDrawTool || 'pen'}')">${st.lastDrawTool === 'highlighter' ? '🖍️ Grifar' : '✏️ Caneta'}</button>
      <button type="button" class="${isEraser ? 'is-eraser-active' : ''}" onclick="setInkTool('${ctxKey}','eraser')">🧹 Borracha</button>
      <button type="button" onclick="undoInkStroke('${ctxKey}')" title="Desfazer (ou toque com 2 dedos)">↩️</button>
    `;
  }
}

function setInkTool(ctxKey, tool) {
  const st = INK_STATE[ctxKey];
  if (tool === 'pen' || tool === 'highlighter') {
    st.lastDrawTool = tool;
  }
  st.tool = tool;
  if (tool === 'highlighter' && st.color === '#111827') {
    st.color = '#facc15';
  } else if (tool === 'pen' && st.color === '#facc15') {
    st.color = '#2563eb';
  }
  updateInkCanvasClasses(ctxKey);
  renderInkToolbar(ctxKey);
}

function togglePenEraserQuick(ctxKey) {
  const st = INK_STATE[ctxKey];
  if (!st.enabled) return;
  if (st.tool === 'eraser') {
    setInkTool(ctxKey, st.lastDrawTool || 'pen');
  } else {
    st.lastDrawTool = st.tool || 'pen';
    setInkTool(ctxKey, 'eraser');
  }
}

function setInkColor(ctxKey, hex) {
  const st = INK_STATE[ctxKey];
  st.color = hex;
  if (st.tool === 'eraser') st.tool = st.lastDrawTool || 'pen';
  updateInkCanvasClasses(ctxKey);
  renderInkToolbar(ctxKey);
}

function setInkSize(ctxKey, size) {
  INK_STATE[ctxKey].penSize = size;
  renderInkToolbar(ctxKey);
}

function setEraserSize(ctxKey, size) {
  INK_STATE[ctxKey].eraserSize = size;
  renderInkToolbar(ctxKey);
}

function toggleInkPalmReject(ctxKey) {
  INK_STATE[ctxKey].palmReject = !INK_STATE[ctxKey].palmReject;
  updateInkCanvasClasses(ctxKey);
  renderInkToolbar(ctxKey);
}

function toggleInkScratchpad(ctxKey) {
  INK_STATE[ctxKey].scratchpad = !INK_STATE[ctxKey].scratchpad;
  renderInkToolbar(ctxKey);
  if (ctxKey === 'solver') {
    const q = getQuestionById(STATE.session.questionIds[STATE.session.index]);
    if (q) renderQuestionPdf(q);
  } else if (ctxKey === 'sim') {
    const active = STATE.user.simulados?.active;
    if (active) {
      const q = getQuestionById(active.questionIds[active.currentIndex || 0]);
      if (q) renderSimuladoPdf(q, active);
    }
  }
}

function getInkStorageKey(ctxKey) {
  const qId = INK_STATE[ctxKey].currentQId || 'default';
  return `${ctxKey}:${qId}`;
}

function syncInkOverlay(ctxKey, qId) {
  const st = INK_STATE[ctxKey];
  st.currentQId = qId;
  const { pdfCanvas, inkCanvas } = getInkEls(ctxKey);
  if (!pdfCanvas || !inkCanvas) return;
  inkCanvas.width = pdfCanvas.width;
  inkCanvas.height = pdfCanvas.height;
  updateInkCanvasClasses(ctxKey);
  redrawAllInkStrokes(ctxKey);
}

function drawSingleStroke(ctx, stroke, w, h) {
  const pts = stroke.points;
  if (!pts || !pts.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const scaleFactor = Math.max(0.8, w / 650);
  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = (stroke.size || 28) * scaleFactor;
  } else if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.38;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = (stroke.size || 3) * 5.2 * scaleFactor;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    const avgP = pts[0][2] && pts[0][2] > 0.05 ? (0.65 + pts[0][2] * 0.7) : 1;
    ctx.lineWidth = (stroke.size || 3) * scaleFactor * avgP;
  }

  ctx.beginPath();
  if (pts.length === 1) {
    const x0 = pts[0][0] * w;
    const y0 = pts[0][1] * w;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + 0.5, y0 + 0.5);
  } else {
    ctx.moveTo(pts[0][0] * w, pts[0][1] * w);
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = ((pts[i][0] + pts[i + 1][0]) * 0.5) * w;
      const yc = ((pts[i][1] + pts[i + 1][1]) * 0.5) * w;
      ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * w, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0] * w, last[1] * w);
  }
  ctx.stroke();
  ctx.restore();
}

function redrawAllInkStrokes(ctxKey) {
  const { inkCanvas } = getInkEls(ctxKey);
  if (!inkCanvas) return;
  const ctx = inkCanvas.getContext('2d');
  ctx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  const strokes = INK_STATE.strokesByKey[getInkStorageKey(ctxKey)] || [];
  for (const s of strokes) {
    drawSingleStroke(ctx, s, inkCanvas.width, inkCanvas.height);
  }
}

function undoInkStroke(ctxKey) {
  const key = getInkStorageKey(ctxKey);
  const arr = INK_STATE.strokesByKey[key];
  if (arr && arr.length) {
    arr.pop();
    redrawAllInkStrokes(ctxKey);
  }
}

function clearInkCanvas(ctxKey) {
  const key = getInkStorageKey(ctxKey);
  INK_STATE.strokesByKey[key] = [];
  redrawAllInkStrokes(ctxKey);
}

function positionEraserRing(ctxKey, canvas, clientX, clientY) {
  const st = INK_STATE[ctxKey];
  const { eraserRing } = getInkEls(ctxKey);
  if (!eraserRing) return;
  if (!st.enabled || st.tool !== 'eraser' || !canvas.width) {
    eraserRing.classList.add('hidden');
    return;
  }
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const scaleFactor = Math.max(0.8, canvas.width / 650);
  const diameterCss = Math.max(10, (st.eraserSize || 28) * scaleFactor * (rect.width / canvas.width));
  const half = diameterCss / 2;

  eraserRing.style.width = `${diameterCss}px`;
  eraserRing.style.height = `${diameterCss}px`;
  eraserRing.style.transform = `translate3d(${x - half}px, ${y - half}px, 0)`;
  eraserRing.classList.remove('hidden');
}

function hideEraserRing(ctxKey) {
  const { eraserRing } = getInkEls(ctxKey);
  if (eraserRing) eraserRing.classList.add('hidden');
}

function bindInkCanvasPointers(ctxKey, canvas) {
  const getNormPoint = (e) => {
    const rect = canvas.getBoundingClientRect();
    const nx = rect.width ? (e.clientX - rect.left) / rect.width : 0;
    const ny = rect.width ? (e.clientY - rect.top) / rect.width : 0;
    const p = typeof e.pressure === 'number' && e.pressure > 0 ? e.pressure : 0.5;
    return [nx, ny, p];
  };

  let touchScrollId = null;
  let lastTouchY = 0;
  let lastTouchX = 0;

  // 2-finger quick tap = instant Undo (like Samsung Notes / GoodNotes)
  const activeTouches = new Map();
  let twoFingerStartMs = 0;
  let twoFingerMoved = false;

  canvas.addEventListener('contextmenu', (e) => {
    if (INK_STATE[ctxKey].enabled) e.preventDefault();
  });

  // Block native touch scroll hijacking during active pen mode on Android/Samsung browsers
  canvas.addEventListener('touchstart', (e) => {
    if (INK_STATE[ctxKey].enabled) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    if (INK_STATE[ctxKey].enabled) e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    const st = INK_STATE[ctxKey];
    if (!st.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (e.pointerType === 'pen' && !st.palmReject) {
      st.palmReject = true;
      updateInkCanvasClasses(ctxKey);
      renderInkToolbar(ctxKey);
    }

    // Track fingers for 2-finger tap Undo + smooth 1-finger scroll when "Só Caneta" is ON
    if (e.pointerType === 'touch') {
      const isPalm = (e.width && e.width > 28) || (e.height && e.height > 28);
      if (!isPalm) {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouches.size === 2) {
          twoFingerStartMs = Date.now();
          twoFingerMoved = false;
          touchScrollId = null;
        }
      }
      if (st.palmReject) {
        if (!isPalm && activeTouches.size === 1 && touchScrollId === null && !st.drawing) {
          touchScrollId = e.pointerId;
          lastTouchY = e.clientY;
          lastTouchX = e.clientX;
        }
        return;
      }
    }

    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}

    if (st.tool === 'eraser') {
      positionEraserRing(ctxKey, canvas, e.clientX, e.clientY);
    }

    const effectiveSize = st.tool === 'eraser' ? st.eraserSize : st.penSize;
    st.drawing = true;
    st.activePointerId = e.pointerId;
    const pt = getNormPoint(e);
    const stroke = {
      tool: st.tool,
      color: st.color,
      size: effectiveSize,
      points: [pt]
    };
    st.activeStroke = stroke;
    const key = getInkStorageKey(ctxKey);
    if (!INK_STATE.strokesByKey[key]) INK_STATE.strokesByKey[key] = [];
    INK_STATE.strokesByKey[key].push(stroke);
    redrawAllInkStrokes(ctxKey);
  });

  canvas.addEventListener('pointermove', (e) => {
    const st = INK_STATE[ctxKey];
    if (!st.enabled) return;

    // Show live exact-size Eraser Ring when hovering (S-Pen / Mouse) OR erasing!
    if (st.tool === 'eraser' && (e.pointerType !== 'touch' || !st.palmReject)) {
      positionEraserRing(ctxKey, canvas, e.clientX, e.clientY);
    }

    if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
      const prev = activeTouches.get(e.pointerId);
      if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 14) {
        twoFingerMoved = true;
      }
    }

    // Programmatic 1-finger scroll while "Só Caneta" is active (never interferes with S-Pen!)
    if (st.palmReject && e.pointerType === 'touch' && e.pointerId === touchScrollId && activeTouches.size === 1 && !st.drawing) {
      const dy = lastTouchY - e.clientY;
      const dx = lastTouchX - e.clientX;
      lastTouchY = e.clientY;
      lastTouchX = e.clientX;
      const scroller = canvas.closest('.pdf-viewer-box, .sim-pdf-stage');
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 4) {
        scroller.scrollTop += dy;
        scroller.scrollLeft += dx;
      } else {
        window.scrollBy(dx, dy);
      }
      return;
    }

    if (!st.drawing || st.activePointerId !== e.pointerId || !st.activeStroke) return;
    e.preventDefault();

    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    for (const ev of events) {
      st.activeStroke.points.push(getNormPoint(ev));
    }
    redrawAllInkStrokes(ctxKey);
  });

  const endPointer = (e) => {
    if (e.pointerType === 'touch') {
      const wasTwo = activeTouches.size === 2;
      activeTouches.delete(e.pointerId);
      if (wasTwo && !twoFingerMoved && (Date.now() - twoFingerStartMs) < 320) {
        undoInkStroke(ctxKey);
        twoFingerStartMs = 0;
      }
      hideEraserRing(ctxKey);
    }
    if (e.pointerId === touchScrollId) {
      touchScrollId = null;
      return;
    }
    const st = INK_STATE[ctxKey];
    if (!st.drawing || st.activePointerId !== e.pointerId) return;
    st.drawing = false;
    st.activePointerId = null;
    st.activeStroke = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
  };

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', (e) => {
    hideEraserRing(ctxKey);
    endPointer(e);
  });
  canvas.addEventListener('pointerleave', () => hideEraserRing(ctxKey));
}

window.addEventListener('DOMContentLoaded', init);
