(function () {
  'use strict';

  const { el, formatKrw, sanitizeUrl } = window.TEUM_DOM;
  const { WEEKDAYS, PERIOD_TIMES, getCurrentPeriodIndex, resolveWeekTimetable, buildBlogRow, buildArticleContent } = window.TEUM_UI;
  const ALLERGENS = window.TEUM_ALLERGENS;
  const isAdminPreview = new URLSearchParams(window.location.search).get('preview') === '1' && window.parent !== window;

  function sendAdminAction(action, payload) {
    if (!isAdminPreview) return;
    const targetOrigin = window.location.origin;
    if (!targetOrigin || targetOrigin === 'null') return;
    window.parent.postMessage({ type: 'TEUM_ADMIN_ACTION', action, ...(payload || {}) }, targetOrigin);
  }

  const DEFAULT_SEED_TASKS = [];

  const state = {
    tab: 'home',
    grade: 1,
    classNum: 1,
    allergens: [],
    bookmarks: [],
    likes: {},
    personalTasks: [...DEFAULT_SEED_TASKS],
    explore: {
      query: '',
      month: 'all',
      tag: '전체',
      subTab: 'posts',
      clubCategory: '전체',
      clubQuery: '',
      clubRecruitOnly: false
    },
    clubOverrides: {},
    forest: { query: '', year: 'all', month: 'all', dept: 'all', type: 'all' },
    inlineDetail: null,
    homeEditMode: false,
    homeLayout: { items: {}, mobileItems: {}, hidden: [] },
    customTimetable: {},
    studyLogs: [],
    schedule: {
      view: 'tasks',
      taskMode: 'list',
      filter: 'all',
      sort: 'dueDate',
      query: '',
      calMode: 'month',
      calCursor: '',
      selectedDate: '',
      sharedOpen: false,
      logFilter: 'all',
      logQuery: ''
    },
    sharedClassKey: '',
    sharedClassItems: [],
    studyTimer: {
      subject: '수학',
      mode: 'stopwatch',
      running: false,
      startedAt: 0,
      accumulatedMs: 0,
      dailyLogs: {}
    },
    mealView: { date: '', code: '' },
    data: window.TEUM_DATA || { config: { tabs: {} }, sources: {}, _meta: {} },
    publicOverrides: { posts: [], deletedPostIds: [], forest: [], deletedForestIds: [], clubs: [], deletedClubIds: [] },
    timers: []
  };

  let baseArchivePosts = Array.isArray(state.data.sources?.archive_posts)
    ? JSON.parse(JSON.stringify(state.data.sources.archive_posts))
    : [];
  let baseForestRecords = Array.isArray(state.data.sources?.forest_all)
    ? JSON.parse(JSON.stringify(state.data.sources.forest_all))
    : [];
  let baseClubs = Array.isArray(state.data.sources?.clubs)
    ? JSON.parse(JSON.stringify(state.data.sources.clubs))
    : [];

  function isInAppAdmin() {
    return !isAdminPreview && Boolean(window.TEUM_SYNC && window.TEUM_SYNC.isAdminActive());
  }

  function canEditPortal() {
    return isAdminPreview || isInAppAdmin();
  }

  function mergePortalLists(baseArr, overrideArr, deletedIds) {
    const delSet = new Set(Array.isArray(deletedIds) ? deletedIds : []);
    const overList = Array.isArray(overrideArr) ? overrideArr.filter((it) => it && it.id && !delSet.has(it.id)) : [];
    const overIds = new Set(overList.map((it) => it.id));
    const keptBase = (Array.isArray(baseArr) ? baseArr : []).filter((it) => it && !delSet.has(it.id) && !overIds.has(it.id));
    return [...overList, ...keptBase].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }

  function mergePortalClubs(baseArr, overrideArr, deletedIds) {
    const delSet = new Set(Array.isArray(deletedIds) ? deletedIds : []);
    const overList = Array.isArray(overrideArr) ? overrideArr.filter((it) => it && it.id && !delSet.has(it.id)) : [];
    const overIds = new Set(overList.map((it) => it.id));
    const keptBase = (Array.isArray(baseArr) ? baseArr : []).filter((it) => it && !delSet.has(it.id) && !overIds.has(it.id));
    return [...overList, ...keptBase];
  }

  function applyPublicOverrides(overrides) {
    const o = overrides && typeof overrides === 'object' ? overrides : {};
    state.publicOverrides = {
      posts: Array.isArray(o.posts) ? o.posts : [],
      deletedPostIds: Array.isArray(o.deletedPostIds) ? o.deletedPostIds : [],
      forest: Array.isArray(o.forest) ? o.forest : [],
      deletedForestIds: Array.isArray(o.deletedForestIds) ? o.deletedForestIds : [],
      clubs: Array.isArray(o.clubs) ? o.clubs : [],
      deletedClubIds: Array.isArray(o.deletedClubIds) ? o.deletedClubIds : []
    };
    if (!state.data.sources || typeof state.data.sources !== 'object') state.data.sources = {};
    state.data.sources.archive_posts = mergePortalLists(
      baseArchivePosts,
      state.publicOverrides.posts,
      state.publicOverrides.deletedPostIds
    );
    state.data.sources.forest_all = mergePortalLists(
      baseForestRecords,
      state.publicOverrides.forest,
      state.publicOverrides.deletedForestIds
    );
    state.data.sources.clubs = mergePortalClubs(
      baseClubs,
      state.publicOverrides.clubs,
      state.publicOverrides.deletedClubIds
    );
    renderFeed();
  }

  function loadUserPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem('teum_user_prefs') || '{}');
      if (saved.grade >= 1 && saved.grade <= 3) state.grade = Number(saved.grade);
      if (saved.classNum >= 1 && saved.classNum <= 10) state.classNum = Number(saved.classNum);
      if (Array.isArray(saved.allergens)) state.allergens = saved.allergens.map(Number);

      const bms = JSON.parse(localStorage.getItem('teum_bookmarks') || 'null');
      if (Array.isArray(bms)) state.bookmarks = bms;

      const likes = JSON.parse(localStorage.getItem('teum_likes') || 'null');
      if (likes && typeof likes === 'object') state.likes = likes;

      const tasksRaw = localStorage.getItem('teum_personal_tasks');
      if (tasksRaw !== null) {
        const parsed = JSON.parse(tasksRaw);
        if (Array.isArray(parsed)) {
          state.personalTasks = window.TEUM_SCHEDULE
            ? parsed.map((t) => window.TEUM_SCHEDULE.normalizeTask(t))
            : parsed;
        }
      }
      const logsRaw = localStorage.getItem('teum_study_logs_v1');
      if (logsRaw !== null) {
        const parsed = JSON.parse(logsRaw);
        if (Array.isArray(parsed)) {
          state.studyLogs = window.TEUM_SCHEDULE
            ? parsed.map((l) => window.TEUM_SCHEDULE.normalizeLog(l))
            : parsed;
        }
      }
      const studyRaw = localStorage.getItem('teum_study_timer_v1');
      if (studyRaw) {
        const parsed = JSON.parse(studyRaw);
        if (parsed && typeof parsed === 'object') {
          state.studyTimer = { ...state.studyTimer, ...parsed };
        }
      }
      const layoutRaw = localStorage.getItem('teum_bento_v2');
      if (layoutRaw) {
        const parsed = JSON.parse(layoutRaw);
        if (parsed && typeof parsed === 'object') {
          state.homeLayout = {
            items: parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
            mobileItems: parsed.mobileItems && typeof parsed.mobileItems === 'object' ? parsed.mobileItems : {},
            hidden: Array.isArray(parsed.hidden) ? parsed.hidden : []
          };
        }
      }
      const ttRaw = localStorage.getItem('teum_custom_tt_v1');
      if (ttRaw) {
        const parsed = JSON.parse(ttRaw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          state.customTimetable = parsed;
        }
      }
    } catch (e) {}
  }

  function saveCustomTimetable() {
    try {
      localStorage.setItem('teum_custom_tt_v1', JSON.stringify(state.customTimetable || {}));
      notifyLocalChange();
    } catch (e) {
      console.warn('[Teum] saveCustomTimetable failed:', e);
    }
  }

  function saveHomeLayout() {
    try {
      localStorage.setItem('teum_bento_v2', JSON.stringify(state.homeLayout));
      notifyLocalChange();
    } catch (e) {
      console.warn('[Teum] saveHomeLayout failed:', e);
    }
  }

  function commitBentoItems(itemsMap) {
    const key = isDesktopLayout() ? 'items' : 'mobileItems';
    state.homeLayout[key] = itemsMap && typeof itemsMap === 'object' ? itemsMap : {};
    saveHomeLayout();
    renderFeed();
  }

  function compactHomeLayout() {
    if (!window.TEUM_BENTO) return;
    const isDesktop = isDesktopLayout();
    const cols = isDesktop ? 6 : 2;
    const key = isDesktop ? 'items' : 'mobileItems';
    const cfg = state.data.config || {};
    const tabWidgets = (cfg.tabs && cfg.tabs.home) || [];
    const hiddenSet = new Set(Array.isArray(state.homeLayout?.hidden) ? state.homeLayout.hidden : []);
    const pool = [
      { id: 'bento-meal', type: 'meal' },
      { id: 'bento-timetable', type: 'timetable' },
      ...tabWidgets.filter((w) => w && w.enabled !== false).map((w) => ({ id: w.id, type: w.type, defaultW: w.props?.bentoW, defaultH: w.props?.bentoH }))
    ].filter((it) => !hiddenSet.has(it.id));
    const rects = window.TEUM_BENTO.normalizeLayout(pool, state.homeLayout[key] || {}, cols);
    const compacted = window.TEUM_BENTO.compactLayout(rects, cols);
    const nextMap = {};
    for (const r of compacted) nextMap[r.id] = { x: r.x, y: r.y, w: r.w, h: r.h };
    commitBentoItems(nextMap);
  }

  function setHomeWidgetHidden(widgetId, hidden) {
    const set = new Set(Array.isArray(state.homeLayout.hidden) ? state.homeLayout.hidden : []);
    if (hidden) set.add(widgetId);
    else set.delete(widgetId);
    state.homeLayout.hidden = Array.from(set);
    saveHomeLayout();
    renderFeed();
  }

  function resetHomeLayout() {
    state.homeLayout = { items: {}, mobileItems: {}, hidden: [] };
    saveHomeLayout();
    renderFeed();
  }

  function toggleHomeEditMode(force) {
    state.homeEditMode = typeof force === 'boolean' ? force : !state.homeEditMode;
    renderFeed();
  }

  function saveStudyTimerState() {
    try {
      localStorage.setItem('teum_study_timer_v1', JSON.stringify(state.studyTimer));
      notifyLocalChange();
    } catch (e) {}
  }

  function getStudyElapsedMs() {
    const st = state.studyTimer;
    return st.accumulatedMs + (st.running && st.startedAt ? Math.max(0, Date.now() - st.startedAt) : 0);
  }

  function toggleStudyTimer() {
    const st = state.studyTimer;
    if (st.running) {
      st.accumulatedMs = getStudyElapsedMs();
      st.startedAt = 0;
      st.running = false;
    } else {
      st.startedAt = Date.now();
      st.running = true;
    }
    saveStudyTimerState();
    renderFeed();
  }

  function saveStudySession(pomoSec) {
    const st = state.studyTimer;
    const elapsedSec = Math.floor(getStudyElapsedMs() / 1000);
    const recordedSec = st.mode === 'pomodoro' && pomoSec ? Math.min(elapsedSec, pomoSec) : elapsedSec;
    if (recordedSec <= 0) return;
    const todayKey = new Date().toISOString().slice(0, 10);
    if (!st.dailyLogs || typeof st.dailyLogs !== 'object') st.dailyLogs = {};
    if (!st.dailyLogs[todayKey]) st.dailyLogs[todayKey] = {};
    const subj = st.subject || '수학';
    st.dailyLogs[todayKey][subj] = (Number(st.dailyLogs[todayKey][subj]) || 0) + recordedSec;
    st.running = false;
    st.startedAt = 0;
    st.accumulatedMs = 0;
    saveStudyTimerState();
    renderFeed();
  }

  function resetStudyTimer() {
    state.studyTimer.running = false;
    state.studyTimer.startedAt = 0;
    state.studyTimer.accumulatedMs = 0;
    saveStudyTimerState();
    renderFeed();
  }

  function setStudySubject(subj) {
    state.studyTimer.subject = subj;
    saveStudyTimerState();
    renderFeed();
  }

  function setStudyMode(mode) {
    state.studyTimer.mode = mode === 'pomodoro' ? 'pomodoro' : 'stopwatch';
    state.studyTimer.running = false;
    state.studyTimer.startedAt = 0;
    state.studyTimer.accumulatedMs = 0;
    saveStudyTimerState();
    renderFeed();
  }

  function openStudyFocusSheet(pomoSec = 1500) {
    const formatHms = (sec) => {
      const s = Math.max(0, Math.floor(sec));
      return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
        .map((n) => String(n).padStart(2, '0')).join(':');
    };
    const formatKo = (sec) => {
      const m = Math.floor(Math.max(0, sec) / 60);
      const h = Math.floor(m / 60);
      const rm = m % 60;
      if (h > 0) return `${h}시간 ${rm}분`;
      if (m > 0) return `${m}분`;
      return `${Math.floor(Math.max(0, sec))}초`;
    };

    const renderFocus = () => {
      const st = state.studyTimer;
      const clockEl = el('div', { className: 'study-focus-clock' }, '00:00:00');
      const sync = () => {
        const elapsedSec = getStudyElapsedMs() / 1000;
        clockEl.textContent = st.mode === 'pomodoro'
          ? formatHms(Math.max(0, pomoSec - elapsedSec))
          : formatHms(elapsedSec);
      };
      sync();
      if (st.running) state.timers.push(setInterval(sync, 1000));

      const todayKey = new Date().toISOString().slice(0, 10);
      const todayLogs = (st.dailyLogs && st.dailyLogs[todayKey]) || {};
      const entries = Object.entries(todayLogs).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);

      const weekDays = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000);
        const key = d.toISOString().slice(0, 10);
        const sec = Object.values((st.dailyLogs && st.dailyLogs[key]) || {}).reduce((a, b) => a + (Number(b) || 0), 0);
        weekDays.push({ label: `${d.getMonth() + 1}/${d.getDate()}`, sec });
      }
      const maxWeekSec = Math.max(...weekDays.map((w) => w.sec), 60);

      return el('div', { className: 'study-focus-wrap' },
        el('div', { className: 'study-focus-hero' },
          el('div', { className: 'study-mode-row', style: { justifyContent: 'center' } },
            [
              { id: 'stopwatch', label: '스톱워치' },
              { id: 'pomodoro', label: '뽀모도로 타이머' }
            ].map((m) =>
              el('button', {
                type: 'button',
                className: `study-mode-btn ${st.mode === m.id ? 'is-active' : ''}`.trim(),
                onClick: () => { setStudyMode(m.id); openStudyFocusSheet(pomoSec); }
              }, m.label)
            )
          ),
          el('div', { className: 'study-subj-row', style: { justifyContent: 'center' } },
            ['국어', '수학', '영어', '탐구', '기타'].map((subj) =>
              el('button', {
                type: 'button',
                className: `study-subj-chip ${st.subject === subj ? 'is-active' : ''}`.trim(),
                onClick: () => { setStudySubject(subj); openStudyFocusSheet(pomoSec); }
              }, subj)
            )
          ),
          clockEl,
          el('div', { className: 'study-controls-row', style: { justifyContent: 'center' } },
            el('button', {
              type: 'button',
              className: `planner-mini-btn ${st.running ? '' : 'is-primary'}`.trim(),
              onClick: () => { toggleStudyTimer(); openStudyFocusSheet(pomoSec); }
            }, st.running ? '일시정지' : '시작'),
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: () => { saveStudySession(pomoSec); openStudyFocusSheet(pomoSec); }
            }, '기록 저장'),
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: () => { resetStudyTimer(); openStudyFocusSheet(pomoSec); }
            }, '초기화')
          )
        ),
        el('div', { className: 'article-sec' },
          el('h4', null, '최근 7일 공부 기록'),
          el('div', { className: 'study-week-grid' },
            weekDays.map((w) =>
              el('div', { className: 'study-week-col' },
                el('div', { className: 'study-week-bar-wrap' },
                  el('div', { className: 'study-week-bar', style: { height: `${w.sec > 0 ? Math.max(10, Math.round((w.sec / maxWeekSec) * 100)) : 4}%`, opacity: w.sec > 0 ? 1 : 0.25 } })
                ),
                el('span', { className: 'study-week-val' }, w.sec > 0 ? `${Math.round(w.sec / 60)}m` : '-'),
                el('span', { className: 'study-week-day' }, w.label)
              )
            )
          )
        ),
        entries.length > 0 ? el('div', { className: 'article-sec' },
          el('h4', null, '오늘 과목별 누적'),
          el('div', { className: 'article-facts' },
            entries.map(([subj, sec]) =>
              el('div', { className: 'article-fact-row' },
                el('span', { style: { fontWeight: 700 } }, subj),
                el('span', { style: { fontWeight: 700, color: 'var(--accent)' } }, formatKo(sec))
              )
            )
          )
        ) : null
      );
    };

    openFullSheet('학습 집중 타이머', `${state.studyTimer.subject || '수학'} 집중 모드`, renderFocus);
  }

  function saveUserPrefs() {
    try {
      localStorage.setItem('teum_user_prefs', JSON.stringify({
        grade: state.grade,
        classNum: state.classNum,
        allergens: state.allergens
      }));
      notifyLocalChange();
    } catch (e) {}
  }

  function saveReactions() {
    try {
      localStorage.setItem('teum_bookmarks', JSON.stringify(state.bookmarks));
      localStorage.setItem('teum_likes', JSON.stringify(state.likes));
      notifyLocalChange();
    } catch (e) {}
  }

  function isBookmarked(id) {
    return state.bookmarks.includes(id);
  }

  function isLiked(id) {
    return Boolean(state.likes[id]);
  }

  function toggleBookmark(post) {
    if (isBookmarked(post.id)) {
      state.bookmarks = state.bookmarks.filter((x) => x !== post.id);
    } else {
      state.bookmarks = [post.id, ...state.bookmarks];
    }
    saveReactions();
    renderFeed();
  }

  function toggleLike(post) {
    state.likes[post.id] = !state.likes[post.id];
    saveReactions();
    renderFeed();
  }

  function savePersonalTasks() {
    try {
      localStorage.setItem('teum_personal_tasks', JSON.stringify(state.personalTasks));
      notifyLocalChange();
      if (window.TEUM_SYNC && typeof window.TEUM_SYNC.syncPushReminders === 'function') {
        window.TEUM_SYNC.syncPushReminders(state.personalTasks, `${state.grade}-${state.classNum}`);
      }
    } catch (e) {
      console.warn('[Teum] savePersonalTasks failed:', e);
    }
  }

  function saveStudyLogs() {
    try {
      localStorage.setItem('teum_study_logs_v1', JSON.stringify(state.studyLogs || []));
      notifyLocalChange();
    } catch (e) {
      console.warn('[Teum] saveStudyLogs failed:', e);
    }
  }

  function getStudentSubjects() {
    const classKey = `${state.grade}-${state.classNum}`;
    const ttMap = state.data.sources?.timetable || {};
    const rawEntry = ttMap[classKey] || ttMap.default || [];
    const customMap = state.customTimetable && typeof state.customTimetable === 'object' ? state.customTimetable : {};
    const found = new Set();
    const resolved = typeof resolveWeekTimetable === 'function' ? resolveWeekTimetable(rawEntry) : { week: {} };
    const week = resolved.week || {};
    Object.values(week).forEach((arr) => {
      if (Array.isArray(arr)) {
        arr.forEach((s) => {
          const v = String(s || '').trim();
          if (v && v !== '-') found.add(v);
        });
      }
    });
    Object.values(customMap).forEach((s) => {
      const v = String(s || '').trim();
      if (v && v !== '-') found.add(v);
    });
    ['직접', '국어', '수학', '영어', '독서', '동아리', '진로', '기타'].forEach((d) => found.add(d));
    return ['직접', ...Array.from(found).filter((x) => x !== '직접')];
  }

  let toastTimer = null;
  function showUndoToast(message, onUndo) {
    let toast = document.getElementById('teumToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'teumToast';
      toast.className = 'teum-toast';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    const toastChildren = [el('span', { className: 'teum-toast-msg' }, message)];
    if (onUndo) {
      toastChildren.push(
        el('button', {
          type: 'button',
          className: 'teum-toast-undo',
          onClick: () => {
            if (toastTimer) clearTimeout(toastTimer);
            toast.classList.remove('is-visible');
            onUndo();
          }
        }, '실행 취소')
      );
    }
    toast.replaceChildren(...toastChildren);
    toast.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 5000);
  }

  function hasTaskId(id) {
    return state.personalTasks.some((t) => t.id === id);
  }

  function isPostScheduled(postId) {
    return hasTaskId(`post-${postId}`);
  }

  function toggleSchedulePost(post) {
    const taskId = `post-${post.id}`;
    if (hasTaskId(taskId)) {
      state.personalTasks = state.personalTasks.filter((t) => t.id !== taskId);
    } else {
      state.personalTasks = [
        {
          id: taskId,
          title: post.title || '공지 일정',
          dueDate: post.dueDate || post.date || '',
          subject: '공지',
          source: post.dept || '공지',
          done: false
        },
        ...state.personalTasks
      ];
    }
    savePersonalTasks();
    renderFeed();
  }

  function addClubEventToSchedule(club, ev) {
    const title = String(ev?.title || '').trim() || '동아리 일정';
    const dueDate = String(ev?.date || '').trim();
    const taskId = `club-${club.id}-${title}-${dueDate}`;
    if (hasTaskId(taskId)) {
      showUndoToast('이미 내 일정에 담겨 있습니다.');
      return;
    }
    state.personalTasks = [
      {
        id: taskId,
        title: `[${club.name}] ${title}`,
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : '',
        subject: club.name,
        category: '동아리',
        memo: String(ev?.note || ''),
        source: `서전고 동아리 · ${club.name}`,
        done: false,
        status: 'todo'
      },
      ...state.personalTasks
    ];
    savePersonalTasks();
    renderFeed();
    showUndoToast(`${club.name} 일정을 내 일정에 담았습니다.`);
  }

  function toggleTaskDone(id) {
    const prevSnapshot = JSON.parse(JSON.stringify(state.personalTasks));
    const target = state.personalTasks.find((t) => t.id === id);
    if (!target) return;
    const nextDone = !target.done;
    let recurringSpawned = false;
    state.personalTasks = state.personalTasks.map((t) => {
      if (t.id !== id) return t;
      return Object.assign({}, t, {
        done: nextDone,
        status: nextDone ? 'done' : 'todo',
        completedAt: nextDone ? Date.now() : null,
        archived: nextDone ? Boolean(t.archived) : false
      });
    });

    if (nextDone && target.recurrence && target.recurrence !== 'none' && window.TEUM_SCHEDULE) {
      const nextDue = window.TEUM_SCHEDULE.computeNextDueDate(target.dueDate, target.recurrence);
      const nextCopy = window.TEUM_SCHEDULE.normalizeTask({
        ...target,
        id: `task-${Date.now().toString(36)}r`,
        dueDate: nextDue,
        status: 'todo',
        done: false,
        completedAt: null,
        createdAt: Date.now(),
        subtasks: Array.isArray(target.subtasks)
          ? target.subtasks.map((s) => ({ ...s, done: false }))
          : []
      });
      state.personalTasks = [nextCopy, ...state.personalTasks];
      recurringSpawned = true;
    }

    savePersonalTasks();
    renderFeed();
    showUndoToast(
      recurringSpawned
        ? '완료 처리됨 · 다음 반복 일정이 생성되었습니다.'
        : (nextDone ? '일정을 완료했습니다.' : '완료 처리를 해제했습니다.'),
      () => {
        state.personalTasks = prevSnapshot;
        savePersonalTasks();
        renderFeed();
      }
    );
  }

  function deleteTask(id) {
    const prevSnapshot = JSON.parse(JSON.stringify(state.personalTasks));
    const target = state.personalTasks.find((t) => t.id === id);
    if (!target) return;
    state.personalTasks = state.personalTasks.filter((t) => t.id !== id);
    savePersonalTasks();
    renderFeed();
    showUndoToast(`"${target.title}" 삭제됨`, () => {
      state.personalTasks = prevSnapshot;
      savePersonalTasks();
      renderFeed();
    });
  }

  function upsertTask(taskObj) {
    const idx = state.personalTasks.findIndex((t) => t.id === taskObj.id);
    if (idx >= 0) {
      state.personalTasks = state.personalTasks.map((t, i) => (i === idx ? taskObj : t));
    } else {
      state.personalTasks = [taskObj, ...state.personalTasks];
    }
    savePersonalTasks();
    renderFeed();
  }

  function toggleTaskImportant(id) {
    state.personalTasks = state.personalTasks.map((t) =>
      t.id === id ? Object.assign({}, t, { important: !t.important }) : t
    );
    savePersonalTasks();
    renderFeed();
  }

  function setTaskStatus(id, nextStatus) {
    const prevSnapshot = JSON.parse(JSON.stringify(state.personalTasks));
    const target = state.personalTasks.find((t) => t.id === id);
    if (!target) return;
    const done = nextStatus === 'done';
    state.personalTasks = state.personalTasks.map((t) =>
      t.id === id
        ? Object.assign({}, t, {
            status: nextStatus,
            done,
            completedAt: done ? Date.now() : null,
            archived: done ? Boolean(t.archived) : false
          })
        : t
    );
    if (done && !target.done && target.recurrence && target.recurrence !== 'none' && window.TEUM_SCHEDULE) {
      const nextDue = window.TEUM_SCHEDULE.computeNextDueDate(target.dueDate, target.recurrence);
      const nextCopy = window.TEUM_SCHEDULE.normalizeTask({
        ...target,
        id: `task-${Date.now().toString(36)}r`,
        dueDate: nextDue,
        status: 'todo',
        done: false,
        completedAt: null,
        createdAt: Date.now(),
        subtasks: Array.isArray(target.subtasks)
          ? target.subtasks.map((s) => ({ ...s, done: false }))
          : []
      });
      state.personalTasks = [nextCopy, ...state.personalTasks];
    }
    savePersonalTasks();
    renderFeed();
    if (done && !target.done) {
      showUndoToast('일정을 완료했습니다.', () => {
        state.personalTasks = prevSnapshot;
        savePersonalTasks();
        renderFeed();
      });
    }
  }

  function moveTaskDueDate(id, nextDate) {
    state.personalTasks = state.personalTasks.map((t) =>
      t.id === id ? Object.assign({}, t, { dueDate: nextDate }) : t
    );
    state.schedule.selectedDate = nextDate;
    savePersonalTasks();
    renderFeed();
  }

  function reorderTask(draggedId, targetId, insertAfter) {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const fromIdx = state.personalTasks.findIndex((t) => t.id === draggedId);
    const toIdx = state.personalTasks.findIndex((t) => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...state.personalTasks];
    const [moved] = next.splice(fromIdx, 1);
    let targetIdx = next.findIndex((t) => t.id === targetId);
    if (insertAfter) targetIdx += 1;
    next.splice(targetIdx, 0, moved);
    state.personalTasks = next.map((t, idx) => Object.assign({}, t, { order: idx }));
    savePersonalTasks();
    renderFeed();
  }

  function clearCompletedTasks() {
    const doneCount = state.personalTasks.filter((t) => t.done && !t.archived).length;
    if (!doneCount) return;
    const prevSnapshot = JSON.parse(JSON.stringify(state.personalTasks));
    state.personalTasks = state.personalTasks.map((t) =>
      t.done && !t.archived ? Object.assign({}, t, { archived: true }) : t
    );
    savePersonalTasks();
    renderFeed();
    showUndoToast(`완료 일정 ${doneCount}건 정리됨`, () => {
      state.personalTasks = prevSnapshot;
      savePersonalTasks();
      renderFeed();
    });
  }

  function upsertLog(logObj) {
    const idx = state.studyLogs.findIndex((l) => l.id === logObj.id);
    if (idx >= 0) {
      state.studyLogs = state.studyLogs.map((l, i) => (i === idx ? logObj : l));
    } else {
      state.studyLogs = [logObj, ...state.studyLogs];
    }
    saveStudyLogs();
    renderFeed();
  }

  function deleteLog(id) {
    const prev = JSON.parse(JSON.stringify(state.studyLogs));
    const target = state.studyLogs.find((l) => l.id === id);
    if (!target) return;
    state.studyLogs = state.studyLogs.filter((l) => l.id !== id);
    saveStudyLogs();
    renderFeed();
    showUndoToast(`"${target.title}" 기록 삭제됨`, () => {
      state.studyLogs = prev;
      saveStudyLogs();
      renderFeed();
    });
  }

  let subscribedSharedClassKey = '';
  function ensureClassScheduleSubscribed() {
    const classKey = `${state.grade}-${state.classNum}`;
    if (subscribedSharedClassKey === classKey) return;
    if (window.TEUM_SYNC && typeof window.TEUM_SYNC.subscribeClassSchedule === 'function') {
      subscribedSharedClassKey = classKey;
      state.sharedClassKey = classKey;
      state.sharedClassItems = [];
      window.TEUM_SYNC.subscribeClassSchedule(classKey, (items, key) => {
        state.sharedClassKey = key;
        state.sharedClassItems = Array.isArray(items) ? items : [];
        if (state.tab === 'schedule') renderFeed();
      });
    }
  }

  function importSharedTask(sharedItem) {
    if (!sharedItem || !sharedItem.title) return false;
    const titleNorm = String(sharedItem.title).trim();
    const dueNorm = String(sharedItem.dueDate || '').trim();
    const exists = state.personalTasks.some(
      (t) => !t.archived && (
        (sharedItem.id && t.sourceSharedId === sharedItem.id) ||
        (String(t.title || '').trim() === titleNorm && String(t.dueDate || '').trim() === dueNorm)
      )
    );
    if (exists) {
      showUndoToast('이미 내 일정에 있는 항목입니다.');
      return false;
    }
    upsertTask({
      title: titleNorm,
      subject: sharedItem.subject || '기타',
      category: sharedItem.category || '수행',
      dueDate: dueNorm,
      memo: sharedItem.memo || '',
      priority: sharedItem.priority || 'medium',
      sourceSharedId: sharedItem.id || ''
    });
    showUndoToast(`"${titleNorm}" 내 일정에 담았습니다.`);
    return true;
  }

  function publishTaskToClass(task) {
    if (!task || !task.title) return;
    if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.publishClassScheduleItem !== 'function') {
      showUndoToast('클라우드 연결이 필요합니다.');
      return;
    }
    const classKey = `${state.grade}-${state.classNum}`;
    let shareCategory = task.category === '시험' ? '시험' : '수행';
    const meta = [task.subject || '기타', task.dueDate || '날짜 미정'].filter(Boolean).join(' · ');
    const errBox = el('p', { className: 'study-custom-err' });
    const submitBtn = el('button', { type: 'button', className: 'planner-mini-btn is-primary' }, `${classKey}반에 올리기`);
    const cancelBtn = el('button', {
      type: 'button',
      className: 'planner-mini-btn',
      onClick: () => closeTopLayer(halfSheet)
    }, '취소');

    const catBtns = ['수행', '시험'].map((cat) => {
      const btn = el('button', {
        type: 'button',
        className: `seg-btn ${shareCategory === cat ? 'is-active' : ''}`.trim(),
        onClick: () => {
          shareCategory = cat;
          catBtns.forEach((b, i) => b.classList.toggle('is-active', ['수행', '시험'][i] === cat));
        }
      }, cat);
      return btn;
    });

    submitBtn.addEventListener('click', async () => {
      submitBtn.disabled = true;
      submitBtn.textContent = '올리는 중…';
      errBox.textContent = '';
      try {
        await window.TEUM_SYNC.publishClassScheduleItem(classKey, { ...task, category: shareCategory });
        state.schedule.sharedOpen = true;
        closeTopLayer(halfSheet);
        showUndoToast(`${classKey}반 공유 일정에 올렸습니다.`);
      } catch (e) {
        submitBtn.disabled = false;
        submitBtn.textContent = `${classKey}반에 올리기`;
        errBox.textContent = e && e.message ? e.message : '공유에 실패했습니다.';
      }
    });

    const box = el('div', { className: 'sched-share-confirm' },
      el('div', { className: 'sched-share-warn' },
        el('strong', null, `⚠️ ${classKey}반 전체에게 공개됩니다`),
        el('p', null, '수행·시험 일정만 올릴 수 있으며, 개인적인 내용이나 링크·부적절한 표현은 차단됩니다.')
      ),
      el('div', { className: 'sched-share-preview' },
        el('div', { className: 'sched-task-title' }, task.title),
        el('div', { className: 'planner-meta' }, meta),
        task.memo ? el('p', { className: 'sched-muted-hint', style: { marginTop: '6px' } }, task.memo) : null
      ),
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '공유 구분'),
        el('div', { className: 'segmented', role: 'group', 'aria-label': '공유 구분' }, catBtns)
      ),
      errBox,
      el('div', { className: 'sched-share-actions' }, cancelBtn, submitBtn)
    );
    openHalfSheet(`${classKey}반 공유`, '우리 반 일정에 올리기', box);
  }

  async function banSharedTaskAuthor(item) {
    if (!item || !item.deviceId) return;
    const classKey = `${state.grade}-${state.classNum}`;
    if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.banDeviceId !== 'function') return;
    const res = await window.TEUM_SYNC.banDeviceId(item.deviceId);
    if (!res || !res.ok) {
      showUndoToast((res && res.error) || '차단에 실패했습니다.');
      return;
    }
    try {
      if (item.id && typeof window.TEUM_SYNC.deleteClassScheduleItem === 'function') {
        await window.TEUM_SYNC.deleteClassScheduleItem(classKey, item.id);
      }
    } catch (e) {}
    showUndoToast('작성자 기기를 차단하고 일정을 삭제했습니다.');
  }

  async function deleteSharedTask(itemId) {
    const classKey = `${state.grade}-${state.classNum}`;
    if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.deleteClassScheduleItem !== 'function') return;
    try {
      await window.TEUM_SYNC.deleteClassScheduleItem(classKey, itemId);
      showUndoToast('공유 일정을 삭제했습니다.');
    } catch (e) {
      showUndoToast('삭제에 실패했습니다.');
    }
  }

  function getSharedClassUrl() {
    const classKey = `${state.grade}-${state.classNum}`;
    if (window.TEUM_SYNC && typeof window.TEUM_SYNC.getClassScheduleShareUrl === 'function') {
      return window.TEUM_SYNC.getClassScheduleShareUrl(classKey);
    }
    return `${window.location.origin}${window.location.pathname}?shared=${encodeURIComponent(classKey)}`;
  }

  function buildScheduleCtx() {
    const classKey = `${state.grade}-${state.classNum}`;
    return {
      classKey,
      tasks: state.personalTasks,
      getTasks: () => state.personalTasks,
      logs: state.studyLogs,
      neisSchedule: Array.isArray(state.data.sources?.neis_schedule) ? state.data.sources.neis_schedule : [],
      uiState: state.schedule,
      sharedItems: state.sharedClassKey === classKey ? state.sharedClassItems : [],
      myDeviceId: window.TEUM_SYNC?.getStatus?.()?.deviceId || '',
      isAdmin: canEditPortal(),
      ensureSharedClassLoaded: ensureClassScheduleSubscribed,
      importSharedTask,
      publishTaskToClass,
      deleteSharedTask,
      banSharedTaskAuthor,
      getSharedClassUrl,
      getStudentSubjects,
      toggleTaskDone,
      toggleTaskImportant,
      setTaskStatus,
      moveTaskDueDate,
      reorderTask,
      clearCompletedTasks,
      upsertTask,
      deleteTask,
      upsertLog,
      deleteLog,
      openHalfSheet,
      openFullSheet,
      closeFullSheet: closeFullDetail,
      rerender: renderFeed
    };
  }

  // Dark Mode Toggle Helpers
  function getStoredTheme() {
    try {
      const v = localStorage.getItem('color-scheme');
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }

  function applyTheme(mode) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (mode === 'light' || mode === 'dark') {
      try { localStorage.setItem('color-scheme', mode); } catch (e) {}
      if (meta) meta.content = mode;
      document.documentElement.dataset.theme = mode;
    } else {
      try { localStorage.removeItem('color-scheme'); } catch (e) {}
      if (meta) meta.content = 'light dark';
      delete document.documentElement.dataset.theme;
    }
    notifyLocalChange();
  }

  function getLiteMode() {
    try {
      return localStorage.getItem('teum_lite_mode') === '1';
    } catch (e) {
      return false;
    }
  }

  function applyLiteMode(enabled) {
    const on = Boolean(enabled);
    try {
      if (on) localStorage.setItem('teum_lite_mode', '1');
      else localStorage.removeItem('teum_lite_mode');
    } catch (e) {}
    if (on) document.documentElement.dataset.lite = '1';
    else delete document.documentElement.dataset.lite;
  }

  const pendingScripts = new Map();

  function ensureScriptLoaded(src, checkReady) {
    if (checkReady()) return Promise.resolve(true);
    if (pendingScripts.has(src)) return pendingScripts.get(src);
    const p = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve(Boolean(checkReady()));
      s.onerror = () => {
        pendingScripts.delete(src);
        resolve(false);
      };
      document.body.appendChild(s);
    });
    pendingScripts.set(src, p);
    return p;
  }

  function ensureScheduleLoaded() {
    return ensureScriptLoaded('./schedule.js?v=15', () => Boolean(window.TEUM_SCHEDULE)).then((ok) => {
      if (ok && window.TEUM_SCHEDULE) {
        if (Array.isArray(state.personalTasks)) {
          state.personalTasks = state.personalTasks.map((t) => window.TEUM_SCHEDULE.normalizeTask(t));
        }
        if (Array.isArray(state.studyLogs)) {
          state.studyLogs = state.studyLogs.map((l) => window.TEUM_SCHEDULE.normalizeLog(l));
        }
      }
      return ok;
    });
  }

  function ensureClubsLoaded() {
    if (window.TEUM_SYNC && typeof window.TEUM_SYNC.subscribeClubs === 'function') {
      window.TEUM_SYNC.subscribeClubs();
    }
    return ensureScriptLoaded('./clubs.js?v=5', () => Boolean(window.TEUM_CLUBS));
  }

  function collectStudyLinksPrefs() {
    const out = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('teum_study_links_v1_')) {
          out[k] = JSON.parse(localStorage.getItem(k) || '{}');
        }
      }
    } catch (e) {}
    return out;
  }

  function applyStudyLinksPrefs(map) {
    if (!map || typeof map !== 'object') return;
    try {
      for (const [k, val] of Object.entries(map)) {
        if (k.startsWith('teum_study_links_v1_') && val && typeof val === 'object') {
          localStorage.setItem(k, JSON.stringify(val));
        }
      }
    } catch (e) {}
  }

  function collectSyncSnapshot() {
    return {
      v: 1,
      grade: state.grade,
      classNum: state.classNum,
      allergens: state.allergens,
      bookmarks: state.bookmarks,
      likes: state.likes,
      personalTasks: state.personalTasks,
      studyLogs: state.studyLogs,
      studyTimer: state.studyTimer,
      homeLayout: state.homeLayout,
      customTimetable: state.customTimetable,
      theme: getStoredTheme(),
      studyLinks: collectStudyLinksPrefs()
    };
  }

  function applySyncSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    if (snap.grade >= 1 && snap.grade <= 3) state.grade = Number(snap.grade);
    if (snap.classNum >= 1 && snap.classNum <= 10) state.classNum = Number(snap.classNum);
    if (Array.isArray(snap.allergens)) state.allergens = snap.allergens.map(Number);
    if (Array.isArray(snap.bookmarks)) state.bookmarks = snap.bookmarks;
    if (snap.likes && typeof snap.likes === 'object') state.likes = snap.likes;
    if (Array.isArray(snap.personalTasks)) {
      state.personalTasks = window.TEUM_SCHEDULE
        ? snap.personalTasks.map((t) => window.TEUM_SCHEDULE.normalizeTask(t))
        : snap.personalTasks;
    }
    if (Array.isArray(snap.studyLogs)) {
      state.studyLogs = window.TEUM_SCHEDULE
        ? snap.studyLogs.map((l) => window.TEUM_SCHEDULE.normalizeLog(l))
        : snap.studyLogs;
    }
    if (snap.studyTimer && typeof snap.studyTimer === 'object') {
      state.studyTimer = { ...state.studyTimer, ...snap.studyTimer };
    }
    if (snap.homeLayout && typeof snap.homeLayout === 'object') {
      state.homeLayout = {
        items: snap.homeLayout.items && typeof snap.homeLayout.items === 'object' ? snap.homeLayout.items : {},
        mobileItems: snap.homeLayout.mobileItems && typeof snap.homeLayout.mobileItems === 'object' ? snap.homeLayout.mobileItems : {},
        hidden: Array.isArray(snap.homeLayout.hidden) ? snap.homeLayout.hidden : []
      };
    }
    if (snap.customTimetable && typeof snap.customTimetable === 'object' && !Array.isArray(snap.customTimetable)) {
      state.customTimetable = snap.customTimetable;
    }

    try {
      localStorage.setItem('teum_user_prefs', JSON.stringify({
        grade: state.grade,
        classNum: state.classNum,
        allergens: state.allergens
      }));
      localStorage.setItem('teum_bookmarks', JSON.stringify(state.bookmarks));
      localStorage.setItem('teum_likes', JSON.stringify(state.likes));
      localStorage.setItem('teum_personal_tasks', JSON.stringify(state.personalTasks));
      localStorage.setItem('teum_study_logs_v1', JSON.stringify(state.studyLogs || []));
      localStorage.setItem('teum_study_timer_v1', JSON.stringify(state.studyTimer));
      localStorage.setItem('teum_bento_v2', JSON.stringify(state.homeLayout));
      localStorage.setItem('teum_custom_tt_v1', JSON.stringify(state.customTimetable || {}));
    } catch (e) {
      console.warn('[Teum] applySyncSnapshot persist failed:', e);
    }

    if (snap.studyLinks) applyStudyLinksPrefs(snap.studyLinks);

    if (snap.theme === 'light' || snap.theme === 'dark') {
      try { localStorage.setItem('color-scheme', snap.theme); } catch (e) {}
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = snap.theme;
      document.documentElement.dataset.theme = snap.theme;
    } else if (snap.theme === 'system') {
      try { localStorage.removeItem('color-scheme'); } catch (e) {}
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = 'light dark';
      delete document.documentElement.dataset.theme;
    }

    renderHeader();
    renderFeed();
  }

  function notifyLocalChange() {
    if (isAdminPreview) return;
    if (window.TEUM_SYNC && typeof window.TEUM_SYNC.schedulePush === 'function') {
      window.TEUM_SYNC.schedulePush();
    }
  }

  window.addEventListener('teum:local-change', () => {
    notifyLocalChange();
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = e.newValue || 'light dark';
      if (e.newValue === 'light' || e.newValue === 'dark') document.documentElement.dataset.theme = e.newValue;
      else delete document.documentElement.dataset.theme;
      if (state.tab === 'my') renderFeed();
    }
  });

  // --- Dual Top-Layer Dialogs (Half Sheet + Full Sheet) ---
  const halfSheet = document.getElementById('halfSheet');
  const fullSheet = document.getElementById('fullSheet');

  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
  }

  function syncBodySheetState() {
    const halfOpen = Boolean(halfSheet.open && !halfSheet.hasAttribute('data-closing'));
    const fullOpen = Boolean(fullSheet.open && !fullSheet.hasAttribute('data-closing'));
    document.body.classList.toggle('is-sheet-open', halfOpen || fullOpen);
  }

  async function closeTopLayer(dialog) {
    if (!dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      syncBodySheetState();
      const animations = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400))
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }
    dialog.close();
    syncBodySheetState();
  }

  function wireSheetDialog(dialog, closeBtn) {
    closeBtn.addEventListener('click', () => closeTopLayer(dialog));
    dialog.addEventListener('close', syncBodySheetState);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeTopLayer(dialog);
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const isInside = (
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width
        );
        if (!isInside) closeTopLayer(dialog);
      });
    }
  }

  wireSheetDialog(halfSheet, document.getElementById('halfCloseBtn'));
  wireSheetDialog(fullSheet, document.getElementById('fullCloseBtn'));

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (fullSheet.open && !fullSheet.matches(':modal')) {
      closeTopLayer(fullSheet);
    } else if (halfSheet.open && !halfSheet.matches(':modal')) {
      closeTopLayer(halfSheet);
    }
  });

  function isDesktopLayout() {
    return window.matchMedia && window.matchMedia('(min-width: 1024px)').matches;
  }

  function showSheetForViewport(dialog) {
    const desktop = isDesktopLayout();
    dialog.setAttribute('closedby', desktop ? 'none' : 'any');
    if (desktop) {
      if (dialog.open && dialog.matches(':modal')) dialog.close();
      if (!dialog.open) dialog.show();
    } else {
      if (dialog.open && !dialog.matches(':modal')) dialog.close();
      if (!dialog.open) dialog.showModal();
    }
    syncBodySheetState();
  }

  function openHalfSheet(kicker, title, bodyNode) {
    if (fullSheet.open) {
      fullSheet.removeAttribute('data-closing');
      fullSheet.close();
    }
    halfSheet.removeAttribute('data-closing');
    document.getElementById('halfKicker').textContent = kicker || '';
    document.getElementById('halfTitle').textContent = title || '빠른 확인';
    const bodyEl = document.getElementById('halfBody');
    if (typeof bodyNode === 'string') {
      bodyEl.textContent = bodyNode;
    } else {
      bodyEl.replaceChildren(bodyNode);
    }
    bodyEl.scrollTop = 0;
    showSheetForViewport(halfSheet);
  }

  function closeFullDetail() {
    if (state.inlineDetail) {
      state.inlineDetail = null;
      renderFeed();
    }
    if (fullSheet.open) closeTopLayer(fullSheet);
  }

  function openFullSheet(kicker, title, bodyNode) {
    const renderFn = typeof bodyNode === 'function'
      ? bodyNode
      : () => (typeof bodyNode === 'string' ? el('div', null, bodyNode) : bodyNode);

    if (halfSheet.open) {
      halfSheet.removeAttribute('data-closing');
      halfSheet.close();
    }
    fullSheet.removeAttribute('data-closing');

    document.getElementById('fullKicker').textContent = kicker || '';
    document.getElementById('fullTitle').textContent = title || '상세 보기';
    const bodyEl = document.getElementById('fullBody');
    const rendered = renderFn();
    if (typeof rendered === 'string') {
      bodyEl.textContent = rendered;
    } else {
      bodyEl.replaceChildren(rendered);
    }
    bodyEl.scrollTop = 0;
    showSheetForViewport(fullSheet);
  }

  function openFullArticle(post) {
    const renderBody = () => buildArticleContent(post, {
      isLiked,
      isBookmarked,
      isScheduled: isPostScheduled,
      onToggleLike: (p) => {
        toggleLike(p);
        if (state.inlineDetail) renderFeed();
        else if (fullSheet.open) document.getElementById('fullBody').replaceChildren(renderBody());
      },
      onToggleBookmark: (p) => {
        toggleBookmark(p);
        if (state.inlineDetail) renderFeed();
        else if (fullSheet.open) document.getElementById('fullBody').replaceChildren(renderBody());
      },
      onToggleSchedule: (p) => {
        toggleSchedulePost(p);
        if (state.inlineDetail) renderFeed();
        else if (fullSheet.open) document.getElementById('fullBody').replaceChildren(renderBody());
      },
      onEditPost: canEditPortal() ? (p) => {
        closeFullDetail();
        if (isAdminPreview) sendAdminAction('editPost', { postId: p.id });
        else openPostEditorSheet(p);
      } : null
    });
    openFullSheet(`${post.dept || '학생자치회'} · ${post.date || ''}`, post.title || '블로그 포스트', renderBody);
  }

  function postToEditorMarkup(post) {
    const blocks = Array.isArray(post?.article?.blocks) ? post.article.blocks : [];
    if (blocks.length > 0) {
      return blocks.map((blk) => {
        if (!blk || typeof blk !== 'object') return '';
        if (blk.type === 'quote' && blk.text) {
          return String(blk.text).split('\n').map((l) => `> ${l}`).join('\n');
        }
        if (blk.type === 'facts' && Array.isArray(blk.items)) {
          return blk.items.map((f) => `${f.label || ''} | ${f.value || ''}`).join('\n');
        }
        if (blk.type === 'cta' && blk.label && blk.url) {
          return `[${blk.label}](${blk.url})`;
        }
        if (blk.type === 'paragraph') {
          return `${blk.heading ? `## ${blk.heading}\n` : ''}${blk.body || ''}`.trim();
        }
        return '';
      }).filter(Boolean).join('\n\n');
    }
    const parts = [];
    if (post?.article?.quote) {
      parts.push(String(post.article.quote).split('\n').map((l) => `> ${l}`).join('\n'));
    }
    const secs = Array.isArray(post?.article?.sections) ? post.article.sections : [];
    secs.forEach((s) => {
      const chunk = `${s.heading ? `## ${s.heading}\n` : ''}${s.body || ''}`.trim();
      if (chunk) parts.push(chunk);
    });
    const facts = Array.isArray(post?.article?.facts) ? post.article.facts : [];
    if (facts.length > 0) {
      parts.push(facts.map((f) => `${f.label || ''} | ${f.value || ''}`).join('\n'));
    }
    if (parts.length > 0) return parts.join('\n\n');
    const rawHtml = String(post?.article?.bodyHtml || post?.article?.html || '');
    if (rawHtml) {
      return rawHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').trim();
    }
    return '';
  }

  function markupToArticleContent(text) {
    const chunks = String(text || '').split(/\n\s*\n/).map((c) => c.trim()).filter(Boolean);
    const blocks = [];
    const sections = [];

    chunks.forEach((chunk) => {
      const lines = chunk.split('\n').map((l) => l.trimEnd());
      if (lines.length > 0 && lines.every((l) => l.trim().startsWith('>'))) {
        const quoteText = lines.map((l) => l.trim().replace(/^>\s?/, '')).join('\n').trim();
        if (quoteText) blocks.push({ type: 'quote', text: quoteText });
        return;
      }
      const ctaMatch = lines.length === 1 && lines[0].trim().match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (ctaMatch) {
        blocks.push({ type: 'cta', label: ctaMatch[1].trim(), url: ctaMatch[2].trim() });
        return;
      }
      const nonEmptyLines = lines.filter((l) => l.trim());
      if (nonEmptyLines.length > 0 && nonEmptyLines.every((l) => l.includes('|'))) {
        const items = nonEmptyLines.map((l) => {
          const idx = l.indexOf('|');
          return {
            label: l.slice(0, idx).trim(),
            value: l.slice(idx + 1).trim()
          };
        }).filter((it) => it.label || it.value);
        if (items.length > 0) blocks.push({ type: 'facts', items });
        return;
      }
      if (lines[0].startsWith('## ')) {
        const heading = lines[0].slice(3).trim();
        const body = lines.slice(1).join('\n').trim();
        blocks.push({ type: 'paragraph', heading, body });
        sections.push({ heading, body });
        return;
      }
      blocks.push({ type: 'paragraph', heading: '', body: chunk });
      sections.push({ heading: '', body: chunk });
    });

    return { blocks, sections };
  }

  function insertSnippetAtCursor(textarea, snippet) {
    const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
    const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : textarea.value.length;
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    const prefix = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
    const suffix = after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
    const inserted = `${prefix}${snippet}${suffix}`;
    textarea.value = before + inserted + after;
    const caret = (before + inserted).length;
    textarea.focus();
    try { textarea.setSelectionRange(caret, caret); } catch (e) {}
  }

  function compressCoverImage(file) {
    return new Promise((resolve, reject) => {
      if (!file) { reject(new Error('파일이 없습니다.')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
        img.onload = () => {
          const maxW = 720;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL('image/webp', 0.72);
          if (!out.startsWith('data:image/webp')) {
            out = canvas.toDataURL('image/jpeg', 0.72);
          }
          resolve(out);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function savePortalPostOverride(postObj, isDelete) {
    if (!window.TEUM_SYNC) return { ok: false, error: '동기화 모듈이 없습니다.' };
    const cur = state.publicOverrides || { posts: [], deletedPostIds: [], forest: [], deletedForestIds: [] };
    const nextPosts = (cur.posts || []).filter((p) => p && p.id !== postObj.id);
    const nextDeleted = (cur.deletedPostIds || []).filter((id) => id !== postObj.id);
    if (isDelete) nextDeleted.push(postObj.id);
    else nextPosts.unshift(postObj);
    return window.TEUM_SYNC.savePublicOverrides({
      ...cur,
      posts: nextPosts,
      deletedPostIds: nextDeleted
    });
  }

  async function savePortalForestOverride(recObj, isDelete) {
    if (!window.TEUM_SYNC) return { ok: false, error: '동기화 모듈이 없습니다.' };
    const cur = state.publicOverrides || { posts: [], deletedPostIds: [], forest: [], deletedForestIds: [] };
    const nextForest = (cur.forest || []).filter((r) => r && r.id !== recObj.id);
    const nextDeleted = (cur.deletedForestIds || []).filter((id) => id !== recObj.id);
    if (isDelete) nextDeleted.push(recObj.id);
    else nextForest.unshift(recObj);
    return window.TEUM_SYNC.savePublicOverrides({
      ...cur,
      forest: nextForest,
      deletedForestIds: nextDeleted
    });
  }

  function createAttachmentUploaderRow(opts) {
    const cfg = opts || {};
    let currentFile = cfg.initialFile && cfg.initialFile.id ? { ...cfg.initialFile } : null;
    const legacyInput = el('input', {
      type: 'text',
      className: 'planner-input',
      style: { flex: '1', minWidth: '140px' },
      placeholder: cfg.placeholder || '예: 안내문.pdf (직접 파일 첨부 가능)',
      value: currentFile ? currentFile.name : (cfg.initialLabel || '')
    });
    const chipHost = el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flex: '1', minWidth: '0' } });
    const uploadBtn = el('button', {
      type: 'button',
      className: 'planner-mini-btn',
      onClick: () => hiddenInput.click()
    }, '파일 첨부');
    const hiddenInput = el('input', {
      type: 'file',
      accept: '.jpg,.jpeg,.png,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.hwp,.hwpx,.zip,.txt,.csv,image/*',
      style: { display: 'none' },
      onChange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.uploadFile !== 'function') return;
        const statusEl = cfg.statusEl;
        uploadBtn.disabled = true;
        uploadBtn.textContent = '업로드 중...';
        if (statusEl) {
          statusEl.classList.remove('is-error');
          statusEl.textContent = '파일 업로드 중...';
        }
        const res = await window.TEUM_SYNC.uploadFile(file, {
          scope: cfg.scope || 'portal',
          kind: 'attachment',
          compress: 'auto',
          onProgress: (pct) => {
            if (statusEl) statusEl.textContent = `파일 업로드 중... (${pct}%)`;
          }
        });
        hiddenInput.value = '';
        uploadBtn.disabled = false;
        uploadBtn.textContent = '파일 첨부';
        if (!res || !res.ok) {
          if (statusEl) {
            statusEl.classList.add('is-error');
            statusEl.textContent = (res && res.error) || '파일 업로드에 실패했습니다.';
          }
          return;
        }
        currentFile = res.file;
        legacyInput.value = res.file.name;
        if (typeof cfg.onFileChange === 'function') cfg.onFileChange(currentFile, file);
        if (statusEl) {
          statusEl.classList.remove('is-error');
          statusEl.textContent = `첨부 완료: ${res.file.name}`;
        }
        renderAttachUI();
      }
    });

    function renderAttachUI() {
      if (currentFile && currentFile.id) {
        const sizeLabel = window.TEUM_SYNC && typeof window.TEUM_SYNC.formatFileSize === 'function'
          ? window.TEUM_SYNC.formatFileSize(currentFile.size || 0)
          : '';
        chipHost.replaceChildren(
          el('div', { className: 'editor-attach-chip' },
            el('span', null, sizeLabel ? `${currentFile.name} (${sizeLabel})` : currentFile.name),
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: () => {
                currentFile = null;
                legacyInput.value = '';
                if (typeof cfg.onFileChange === 'function') cfg.onFileChange(null, null);
                renderAttachUI();
              }
            }, '삭제')
          )
        );
      } else {
        chipHost.replaceChildren(legacyInput);
      }
    }
    renderAttachUI();

    return {
      node: el('div', { className: 'editor-attach-row' }, hiddenInput, uploadBtn, chipHost),
      getAttachmentText: () => (currentFile ? currentFile.name : legacyInput.value.trim()),
      getAttachmentFile: () => (currentFile ? { ...currentFile } : null)
    };
  }

  function openPostEditorSheet(existingPost) {
    const isEdit = Boolean(existingPost && existingPost.id);
    const today = new Date().toISOString().slice(0, 10);
    let currentThumbUrl = existingPost?.thumbUrl || '';
    let activeMode = 'edit'; // 'edit' | 'preview'

    const titleInput = el('input', { type: 'text', className: 'planner-input', placeholder: '공지 · 글 제목', value: existingPost?.title || '' });
    const dateInput = el('input', { type: 'date', className: 'planner-input', value: existingPost?.date || today });
    const deptInput = el('input', { type: 'text', className: 'planner-input', placeholder: '학생자치회', value: existingPost?.dept || '학생자치회' });
    const themeSelect = el('select', { className: 'planner-input' }, [
      el('option', { value: 'forest', selected: (existingPost?.thumbTheme || 'forest') === 'forest' }, '서전 그린'),
      el('option', { value: 'ocean', selected: existingPost?.thumbTheme === 'ocean' }, '오션 블루'),
      el('option', { value: 'amber', selected: existingPost?.thumbTheme === 'amber' }, '앰버 오렌지'),
      el('option', { value: 'rose', selected: existingPost?.thumbTheme === 'rose' }, '로즈 레드'),
      el('option', { value: 'slate', selected: existingPost?.thumbTheme === 'slate' }, '다크 슬레이트')
    ]);
    const tagsInput = el('input', {
      type: 'text',
      className: 'planner-input',
      placeholder: '#공지 #행사 (띄어쓰기/쉼표 구분)',
      value: Array.isArray(existingPost?.tags) ? existingPost.tags.join(' ') : '#공지'
    });
    const excerptInput = el('input', { type: 'text', className: 'planner-input', placeholder: '목록에 보일 한 줄 요약', value: existingPost?.excerpt || '' });
    const bodyArea = el('textarea', {
      className: 'planner-input editor-textarea',
      placeholder: '본문을 입력하세요. 위 버튼을 누르면 소제목 · 인용구 · 정보 표 · 링크 버튼이 바로 들어갑니다.'
    }, postToEditorMarkup(existingPost));
    const pinnedCheck = el('input', { type: 'checkbox', checked: Boolean(existingPost?.pinned) });
    const statusMsg = el('p', { className: 'sync-feedback', role: 'status' }, '');
    const attachUploader = createAttachmentUploaderRow({
      scope: 'portal',
      initialFile: existingPost?.article?.attachmentFile || null,
      initialLabel: existingPost?.article?.attachment || '',
      statusEl: statusMsg,
      placeholder: '안내문.pdf 또는 오른쪽 파일 첨부'
    });

    const coverPreviewWrap = el('div', { className: 'editor-cover-preview' });
    const fileInput = el('input', {
      type: 'file',
      accept: 'image/*',
      style: { display: 'none' },
      onChange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        statusMsg.classList.remove('is-error');
        statusMsg.textContent = '이미지 최적화 중...';
        try {
          currentThumbUrl = await compressCoverImage(file);
          statusMsg.textContent = '커버 사진을 첨부했습니다.';
          renderCoverPreview();
        } catch (err) {
          statusMsg.classList.add('is-error');
          statusMsg.textContent = err.message || '이미지 처리에 실패했습니다.';
        }
        fileInput.value = '';
      }
    });

    function renderCoverPreview() {
      if (!currentThumbUrl) {
        coverPreviewWrap.replaceChildren();
        return;
      }
      coverPreviewWrap.replaceChildren(
        el('img', { src: currentThumbUrl, alt: '커버 미리보기', className: 'editor-cover-thumb' }),
        el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: () => {
            currentThumbUrl = '';
            renderCoverPreview();
          }
        }, '사진 삭제')
      );
    }
    renderCoverPreview();

    function buildDraftPost() {
      const parsedTags = tagsInput.value
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`));
      const bodyText = bodyArea.value.trim();
      const { blocks, sections } = markupToArticleContent(bodyText);
      return {
        ...(existingPost || {}),
        id: isEdit ? existingPost.id : `post-${Date.now().toString(36)}`,
        title: titleInput.value.trim() || '(제목 없음)',
        date: dateInput.value || today,
        dept: deptInput.value.trim() || '학생자치회',
        tags: parsedTags.length ? parsedTags : ['#공지'],
        excerpt: excerptInput.value.trim() || bodyText.split('\n')[0].replace(/^[>#\s]+/, '').slice(0, 70),
        pinned: Boolean(pinnedCheck.checked),
        thumbUrl: currentThumbUrl,
        thumbTheme: themeSelect.value || 'forest',
        thumbIcon: existingPost?.thumbIcon || '공지',
        article: {
          ...(existingPost?.article || {}),
          blocks,
          sections,
          quote: '',
          facts: [],
          bodyHtml: '',
          html: '',
          attachment: attachUploader.getAttachmentText(),
          attachmentFile: attachUploader.getAttachmentFile()
        }
      };
    }

    const toolbar = el('div', { className: 'editor-toolbar' },
      el('button', {
        type: 'button',
        className: 'editor-tool-btn',
        onClick: () => insertSnippetAtCursor(bodyArea, '## 소제목\n여기에 본문을 입력하세요.')
      }, '+ 소제목'),
      el('button', {
        type: 'button',
        className: 'editor-tool-btn',
        onClick: () => insertSnippetAtCursor(bodyArea, '> 한 줄로 강조할 핵심 문장을 입력하세요.')
      }, '+ 인용구'),
      el('button', {
        type: 'button',
        className: 'editor-tool-btn',
        onClick: () => insertSnippetAtCursor(bodyArea, '일시 | 2026-12-00\n장소 | 강당\n대상 | 전교생')
      }, '+ 정보 표'),
      el('button', {
        type: 'button',
        className: 'editor-tool-btn',
        onClick: () => insertSnippetAtCursor(bodyArea, '[자세히 보기](https://jjunsseo0219.github.io/teum-portal/)')
      }, '+ 링크 버튼')
    );

    const editSection = el('div', { className: 'editor-form' },
      el('label', { className: 'planner-field-label' }, '제목 *', titleInput),
      el('div', { className: 'editor-row-2' },
        el('label', { className: 'planner-field-label' }, '날짜', dateInput),
        el('label', { className: 'planner-field-label' }, '담당 부서', deptInput)
      ),
      el('label', { className: 'planner-field-label' }, '태그', tagsInput),
      el('div', { className: 'planner-field-label' },
        el('span', null, '첨부파일 (선택 · 최대 4MB)'),
        attachUploader.node
      ),
      el('div', { className: 'editor-cover-row' },
        el('label', { className: 'planner-field-label', style: { flex: '1' } }, '배경 테마', themeSelect),
        el('div', { className: 'editor-cover-btns' },
          fileInput,
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: () => fileInput.click()
          }, '커버 사진 첨부'),
          coverPreviewWrap
        )
      ),
      el('label', { className: 'planner-field-label' }, '한 줄 요약', excerptInput),
      el('div', { className: 'planner-field-label' },
        '본문 · 꾸미기 블록',
        toolbar,
        bodyArea
      ),
      el('label', { className: 'editor-check-row' }, pinnedCheck, '홈 화면 중요 공지 캐러셀에 고정')
    );

    const previewBox = el('div', { className: 'editor-preview-box', style: { display: 'none' } });
    const editTabBtn = el('button', { type: 'button', className: 'seg-btn is-active' }, '편집');
    const previewTabBtn = el('button', { type: 'button', className: 'seg-btn' }, '미리보기');

    function setEditorMode(mode) {
      activeMode = mode;
      editTabBtn.classList.toggle('is-active', mode === 'edit');
      previewTabBtn.classList.toggle('is-active', mode === 'preview');
      if (mode === 'preview') {
        editSection.style.display = 'none';
        previewBox.style.display = 'block';
        const draft = buildDraftPost();
        previewBox.replaceChildren(
          el('h3', { className: 'editor-preview-title' }, draft.title),
          buildArticleContent(draft, {
            isLiked,
            isBookmarked,
            isScheduled: isPostScheduled,
            onToggleLike: null,
            onToggleBookmark: null,
            onToggleSchedule: null,
            onEditPost: null
          })
        );
      } else {
        previewBox.style.display = 'none';
        editSection.style.display = 'flex';
      }
    }
    editTabBtn.addEventListener('click', () => setEditorMode('edit'));
    previewTabBtn.addEventListener('click', () => setEditorMode('preview'));

    const saveBtn = el('button', { type: 'submit', className: 'cta-btn', style: { flex: '1', backgroundColor: 'var(--accent)' } }, '저장 후 바로 반영');
    const delBtn = isEdit ? el('button', {
      type: 'button',
      className: 'planner-mini-btn is-danger',
      onClick: async () => {
        saveBtn.disabled = true;
        delBtn.disabled = true;
        statusMsg.textContent = '삭제 중...';
        const res = await savePortalPostOverride(existingPost, true);
        if (!res.ok) {
          statusMsg.textContent = res.error || '삭제에 실패했습니다.';
          statusMsg.classList.add('is-error');
          saveBtn.disabled = false;
          delBtn.disabled = false;
          return;
        }
        closeFullDetail();
      }
    }, '삭제') : null;

    const form = el('form', {
      className: 'editor-form',
      onSubmit: async (e) => {
        e.preventDefault();
        const title = titleInput.value.trim();
        if (!title) {
          if (activeMode !== 'edit') setEditorMode('edit');
          titleInput.focus();
          statusMsg.textContent = '제목을 입력해 주세요.';
          statusMsg.classList.add('is-error');
          return;
        }
        const postObj = buildDraftPost();
        saveBtn.disabled = true;
        if (delBtn) delBtn.disabled = true;
        statusMsg.classList.remove('is-error');
        statusMsg.textContent = '전교생 포털에 반영 중...';
        const res = await savePortalPostOverride(postObj, false);
        if (!res.ok) {
          statusMsg.textContent = res.error || '저장에 실패했습니다.';
          statusMsg.classList.add('is-error');
          saveBtn.disabled = false;
          if (delBtn) delBtn.disabled = false;
          return;
        }
        closeFullDetail();
      }
    },
      el('div', { className: 'segmented editor-mode-bar', role: 'group', 'aria-label': '편집 모드' },
        editTabBtn,
        previewTabBtn
      ),
      editSection,
      previewBox,
      statusMsg,
      el('div', { className: 'editor-actions-row' }, saveBtn, delBtn)
    );

    openFullSheet('관리자 바로 편집 · 실시간 반영', isEdit ? '공지 · 글 수정' : '새 공지 · 글 쓰기', form);
  }

  function openForestEditorSheet(existingRec) {
    const isEdit = Boolean(existingRec && existingRec.id);
    const today = new Date().toISOString().slice(0, 10);
    const typeSelect = el('select', { className: 'planner-input' }, [
      el('option', { value: 'accounting', selected: (existingRec?.type || 'accounting') === 'accounting' }, '회계 (수입/지출)'),
      el('option', { value: 'minutes', selected: existingRec?.type === 'minutes' }, '회의록'),
      el('option', { value: 'notice', selected: existingRec?.type === 'notice' }, '공지'),
      el('option', { value: 'docs', selected: existingRec?.type === 'docs' }, '자료 · 데이터')
    ]);
    const dateInput = el('input', { type: 'date', className: 'planner-input', value: existingRec?.date || today });
    const termInput = el('input', { type: 'text', className: 'planner-input', placeholder: '10대 (2026)', value: existingRec?.term || '10대 (2026)' });
    const deptInput = el('input', { type: 'text', className: 'planner-input', placeholder: '학생자치회', value: existingRec?.dept || '학생자치회' });
    const titleInput = el('input', { type: 'text', className: 'planner-input', placeholder: '기록 제목', value: existingRec?.title || '' });
    const detailArea = el('textarea', { className: 'planner-input editor-textarea', placeholder: '상세 내용이나 영수증·안건 설명을 입력하세요' }, existingRec?.detail || '');
    const statusMsg = el('p', { className: 'sync-feedback', role: 'status' }, '');

    const flowSelect = el('select', { className: 'planner-input' }, [
      el('option', { value: 'expense', selected: (existingRec?.flow || 'expense') === 'expense' }, '지출 (-)'),
      el('option', { value: 'income', selected: existingRec?.flow === 'income' }, '수입 (+)')
    ]);
    const amountInput = el('input', { type: 'number', className: 'planner-input', min: '0', step: '100', placeholder: '금액 (원)', value: existingRec?.amount ?? '' });
    const sessionInput = el('input', { type: 'text', className: 'planner-input', placeholder: '예: 정기 3차', value: existingRec?.session || '' });
    const agendaInput = el('input', { type: 'number', className: 'planner-input', min: '1', placeholder: '안건 수', value: existingRec?.agendaCount ?? 1 });
    const fileTypeInput = el('input', { type: 'text', className: 'planner-input', placeholder: '예: PDF', value: existingRec?.fileType || 'PDF' });
    const fileNameInput = el('input', { type: 'text', className: 'planner-input', placeholder: '예: 자료.pdf', value: existingRec?.fileName || '' });

    const attachUploader = createAttachmentUploaderRow({
      scope: 'portal',
      initialFile: existingRec?.attachmentFile || null,
      initialLabel: existingRec?.attachment || '',
      statusEl: statusMsg,
      placeholder: '영수증/회의자료 또는 오른쪽 파일 첨부',
      onFileChange: (uploaded) => {
        if (!uploaded) return;
        if (typeSelect.value === 'docs') {
          fileNameInput.value = uploaded.name;
          const dotIdx = uploaded.name.lastIndexOf('.');
          if (dotIdx > 0) {
            fileTypeInput.value = uploaded.name.slice(dotIdx + 1).toUpperCase().slice(0, 12);
          }
        }
      }
    });

    const extraSlot = el('div', { className: 'editor-row-2' });
    function renderExtraFields() {
      const t = typeSelect.value;
      if (t === 'accounting') {
        extraSlot.style.display = 'grid';
        extraSlot.replaceChildren(
          el('label', { className: 'planner-field-label' }, '수입/지출 구분', flowSelect),
          el('label', { className: 'planner-field-label' }, '금액 (원)', amountInput)
        );
      } else if (t === 'minutes') {
        extraSlot.style.display = 'grid';
        extraSlot.replaceChildren(
          el('label', { className: 'planner-field-label' }, '회차', sessionInput),
          el('label', { className: 'planner-field-label' }, '안건 수', agendaInput)
        );
      } else if (t === 'docs') {
        extraSlot.style.display = 'grid';
        extraSlot.replaceChildren(
          el('label', { className: 'planner-field-label' }, '파일 형식', fileTypeInput),
          el('label', { className: 'planner-field-label' }, '파일명', fileNameInput)
        );
      } else {
        extraSlot.style.display = 'none';
        extraSlot.replaceChildren();
      }
    }
    typeSelect.addEventListener('change', renderExtraFields);
    renderExtraFields();

    const saveBtn = el('button', { type: 'submit', className: 'cta-btn', style: { flex: '1', backgroundColor: 'var(--accent)' } }, '저장 후 바로 반영');
    const delBtn = isEdit ? el('button', {
      type: 'button',
      className: 'planner-mini-btn is-danger',
      onClick: async () => {
        saveBtn.disabled = true;
        delBtn.disabled = true;
        statusMsg.textContent = '삭제 중...';
        const res = await savePortalForestOverride(existingRec, true);
        if (!res.ok) {
          statusMsg.textContent = res.error || '삭제에 실패했습니다.';
          statusMsg.classList.add('is-error');
          saveBtn.disabled = false;
          delBtn.disabled = false;
          return;
        }
        closeFullDetail();
      }
    }, '삭제') : null;

    const form = el('form', {
      className: 'editor-form',
      onSubmit: async (e) => {
        e.preventDefault();
        const title = titleInput.value.trim();
        if (!title) {
          titleInput.focus();
          statusMsg.textContent = '제목을 입력해 주세요.';
          statusMsg.classList.add('is-error');
          return;
        }
        const t = typeSelect.value;
        const recObj = {
          ...(existingRec || {}),
          id: isEdit ? existingRec.id : `f-${t.slice(0, 3)}-${Date.now().toString(36)}`,
          type: t,
          date: dateInput.value || today,
          term: termInput.value.trim() || '10대 (2026)',
          dept: deptInput.value.trim() || '학생자치회',
          title,
          detail: detailArea.value.trim(),
          attachment: attachUploader.getAttachmentText(),
          attachmentFile: attachUploader.getAttachmentFile()
        };
        if (t === 'accounting') {
          recObj.flow = flowSelect.value === 'income' ? 'income' : 'expense';
          recObj.amount = Math.max(0, Number(amountInput.value) || 0);
        } else if (t === 'minutes') {
          recObj.session = sessionInput.value.trim() || '정기 회의';
          recObj.agendaCount = Math.max(1, Number(agendaInput.value) || 1);
        } else if (t === 'docs') {
          recObj.fileType = fileTypeInput.value.trim() || 'PDF';
          recObj.fileName = fileNameInput.value.trim() || attachUploader.getAttachmentText();
        }
        saveBtn.disabled = true;
        if (delBtn) delBtn.disabled = true;
        statusMsg.classList.remove('is-error');
        statusMsg.textContent = '전교생 기록실에 반영 중...';
        const res = await savePortalForestOverride(recObj, false);
        if (!res.ok) {
          statusMsg.textContent = res.error || '저장에 실패했습니다.';
          statusMsg.classList.add('is-error');
          saveBtn.disabled = false;
          if (delBtn) delBtn.disabled = false;
          return;
        }
        closeFullDetail();
      }
    },
      el('div', { className: 'editor-row-2' },
        el('label', { className: 'planner-field-label' }, '유형', typeSelect),
        el('label', { className: 'planner-field-label' }, '날짜', dateInput)
      ),
      el('div', { className: 'editor-row-2' },
        el('label', { className: 'planner-field-label' }, '대수', termInput),
        el('label', { className: 'planner-field-label' }, '담당 부서', deptInput)
      ),
      el('label', { className: 'planner-field-label' }, '제목 *', titleInput),
      extraSlot,
      el('label', { className: 'planner-field-label' }, '상세 기록', detailArea),
      el('div', { className: 'planner-field-label' },
        el('span', null, '첨부파일 (선택 · 최대 4MB)'),
        attachUploader.node
      ),
      statusMsg,
      el('div', { className: 'editor-actions-row' }, saveBtn, delBtn)
    );

    openFullSheet('관리자 바로 편집 · 실시간 반영', isEdit ? '숲 기록 수정' : '새 숲 기록 추가', form);
  }

  function openAddTaskSheet() {
    const SUBJECTS = ['직접', '국어', '수학', '영어', '통합사회', '통합과학', '물리학Ⅰ', '화학Ⅰ', '문학', '미적분', '공지', '기타'];
    const titleInput = el('input', {
      type: 'text',
      className: 'planner-input',
      placeholder: '할 일 또는 마감 일정 (예: 물리 보고서 제출)'
    });
    const dateInput = el('input', {
      type: 'date',
      className: 'planner-input',
      value: new Date().toISOString().slice(0, 10)
    });
    const subjectSelect = el('select', { className: 'planner-input' },
      SUBJECTS.map((s) => el('option', { value: s }, s))
    );

    const form = el('form', {
      className: 'planner-form',
      onSubmit: (e) => {
        e.preventDefault();
        const title = titleInput.value.trim();
        if (!title) {
          titleInput.focus();
          return;
        }
        state.personalTasks = [
          {
            id: `custom-${Date.now().toString(36)}`,
            title,
            dueDate: dateInput.value || '',
            subject: subjectSelect.value || '직접',
            source: '직접',
            done: false
          },
          ...state.personalTasks
        ];
        savePersonalTasks();
        renderFeed();
        closeTopLayer(halfSheet);
      }
    },
      el('label', { className: 'planner-field-label' }, '일정 / 할 일 제목', titleInput),
      el('div', { className: 'planner-form-grid' },
        el('label', { className: 'planner-field-label' }, '마감 날짜', dateInput),
        el('label', { className: 'planner-field-label' }, '과목 · 분류', subjectSelect)
      ),
      el('button', { type: 'submit', className: 'cta-btn', style: { width: '100%', backgroundColor: 'var(--accent)' } }, '내 일정에 추가')
    );

    openHalfSheet('빠른 일정 추가', '새 개인 일정 추가', form);
  }

  function openAssessmentPicker(assessments) {
    let showAllGrades = false;
    const bodyWrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });

    function renderPicker() {
      const list = showAllGrades
        ? assessments
        : assessments.filter((a) => Number(a.grade) === state.grade);

      const toggleBtn = el('button', {
        type: 'button',
        className: 'planner-mini-btn',
        onClick: () => {
          showAllGrades = !showAllGrades;
          renderPicker();
        }
      }, showAllGrades ? `${state.grade}학년만 보기` : '전체 학년 보기');

      const headerRow = el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        el('span', { style: { fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700 } },
          showAllGrades ? `전체 학년 (${list.length}건)` : `${state.grade}학년 수행평가 (${list.length}건)`
        ),
        toggleBtn
      );

      const rows = list.map((item) => {
        const added = hasTaskId(item.id);
        return el('div', { className: 'assess-row' },
          el('div', { className: 'assess-info' },
            el('p', { className: 'assess-title' }, `[${item.subject}] ${item.title}`),
            el('p', { className: 'assess-sub' }, `${item.grade}학년 · 마감 ${item.dueDate}${item.note ? ' · ' + item.note : ''}`)
          ),
          el('button', {
            type: 'button',
            className: `planner-mini-btn ${added ? 'is-primary' : ''}`.trim(),
            onClick: () => {
              if (added) {
                state.personalTasks = state.personalTasks.filter((t) => t.id !== item.id);
              } else {
                state.personalTasks = [
                  {
                    id: item.id,
                    title: item.title,
                    dueDate: item.dueDate || '',
                    subject: item.subject || '수행',
                    source: '수행',
                    done: false
                  },
                  ...state.personalTasks
                ];
              }
              savePersonalTasks();
              renderFeed();
              renderPicker();
            }
          }, added ? '담김' : '+ 담기')
        );
      });

      bodyWrap.replaceChildren(
        headerRow,
        ...(rows.length ? rows : [el('p', { className: 'card-subtitle' }, '등록된 수행평가 항목이 없습니다.')])
      );
    }

    renderPicker();
    openHalfSheet('수행평가 · 학급 일정 보드', '내 일정에 담기', bodyWrap);
  }

  function openAllTasksSheet() {
    const wrap = el('div', { className: 'planner-list' });
    function renderAll() {
      const sorted = state.personalTasks.filter((t) => t && !t.archived).sort((a, b) => {
        if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
        return String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999'));
      });
      wrap.replaceChildren(
        ...sorted.map((task) =>
          el('div', { className: `planner-row ${task.done ? 'is-done' : ''}`.trim() },
            el('input', {
              type: 'checkbox',
              className: 'planner-check',
              checked: Boolean(task.done),
              onChange: () => { toggleTaskDone(task.id); renderAll(); }
            }),
            el('div', { className: 'planner-main' },
              el('span', { className: 'planner-title' }, task.title),
              el('span', { className: 'planner-meta' }, `${task.subject || '일정'} · ${task.dueDate || '날짜 미정'}`)
            ),
            el('button', {
              type: 'button',
              className: 'planner-del-btn',
              onClick: () => { deleteTask(task.id); renderAll(); }
            }, '✕')
          )
        )
      );
    }
    renderAll();
    openHalfSheet('개인 일정 전체 보기', `내 일정 (${state.personalTasks.length}건)`, wrap);
  }

  function openBackupRestoreSheet() {
    const area = el('textarea', {
      className: 'planner-input',
      style: { minHeight: '120px', fontFamily: 'monospace', fontSize: '0.78rem' },
      placeholder: '백업해 둔 JSON 배열을 여기에 붙여넣으세요...'
    }, JSON.stringify(state.personalTasks, null, 2));
    const msgEl = el('p', { className: 'card-subtitle', style: { margin: 0 } }, '');

    const node = el('div', { className: 'planner-form' },
      area,
      msgEl,
      el('div', { className: 'backup-row' },
        el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(JSON.stringify(state.personalTasks));
              msgEl.textContent = '클립보드에 백업 JSON을 복사했습니다.';
            } catch (e) {
              area.select();
              msgEl.textContent = '위 입력창의 텍스트를 전체 복사(Ctrl+C)해 보관하세요.';
            }
          }
        }, '백업 복사'),
        el('button', {
          type: 'button',
          className: 'planner-mini-btn is-primary',
          onClick: () => {
            try {
              const parsed = JSON.parse(area.value);
              if (!Array.isArray(parsed)) throw new Error('배열 형식이어야 합니다.');
              state.personalTasks = parsed.filter((t) => t && typeof t === 'object' && t.title);
              savePersonalTasks();
              renderFeed();
              closeTopLayer(halfSheet);
            } catch (err) {
              msgEl.textContent = `복원 실패: ${err.message}`;
            }
          }
        }, '이 내용으로 복원')
      )
    );
    openHalfSheet('로컬 저장 백업 · 기기 이동 시 활용', '개인 일정 백업 / 복원', node);
  }

  function getLunchStatusText() {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    const lunchStart = 12 * 60 + 30;
    const lunchEnd = 13 * 60 + 30;
    if (mins < lunchStart) {
      const diff = lunchStart - mins;
      const h = Math.floor(diff / 60);
      const m = diff % 60;
      return h > 0 ? `점심까지 ${h}시간 ${m}분` : `점심까지 ${m}분`;
    }
    if (mins < lunchEnd) return '점심시간 진행 중';
    return '방과 후 · 다음 급식 보기';
  }

  function clearTimers() {
    for (const id of state.timers) window.clearInterval(id);
    state.timers = [];
  }

  function renderHeader() {
    const cfg = state.data.config || {};
    const accent = String(cfg.accentColor || '#257A54').trim();
    if (accent.toUpperCase() === '#257A54') {
      document.documentElement.style.removeProperty('--accent');
      document.documentElement.style.removeProperty('--accent-weak');
    } else {
      document.documentElement.style.setProperty('--accent', accent);
      document.documentElement.style.setProperty('--accent-weak', `color-mix(in srgb, ${accent} 14%, transparent)`);
    }
    const brandEl = document.getElementById('brandTitle');
    const classEl = document.getElementById('schoolClassPill');
    const clockEl = document.getElementById('liveClockPill');
    const barEl = document.getElementById('liveBarText');

    if (brandEl) brandEl.textContent = cfg.siteTitle || '틈.';
    if (classEl) classEl.textContent = `${cfg.schoolName || '서전고'} ${state.grade}-${state.classNum}`;
    if (clockEl) clockEl.textContent = getLunchStatusText();
    if (barEl) barEl.textContent = cfg.liveBarText || '서전고 일상 허브';
  }

  function stripHtmlText(html) {
    return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function matchesSearchTokens(haystack, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    const tokens = q.split(/\s+/).filter(Boolean);
    const text = String(haystack || '').toLowerCase();
    return tokens.every((tk) => text.includes(tk));
  }

  async function createAdminClub(rawClub) {
    if (!canEditPortal()) return { ok: false, error: '관리자 권한이 필요합니다.' };
    const id = String(rawClub?.id || '').trim().toLowerCase();
    const name = String(rawClub?.name || '').trim().slice(0, 40);
    const allowedCats = ['학술', '미디어', '예체능', '실습·노작'];
    const category = allowedCats.includes(rawClub?.category) ? rawClub.category : '학술';
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) {
      return { ok: false, error: '동아리 ID는 영문 소문자·숫자·하이픈(-)만 1~40자로 입력해 주세요.' };
    }
    if (!name) {
      return { ok: false, error: '동아리 이름을 입력해 주세요.' };
    }
    const activeClubs = Array.isArray(state.data.sources?.clubs) ? state.data.sources.clubs : [];
    if (activeClubs.some((c) => c && c.id === id)) {
      return { ok: false, error: '이미 등록된 동아리 ID입니다.' };
    }
    const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(rawClub?.accentColor || '').trim())
      ? String(rawClub.accentColor).trim()
      : '#007AFF';
    const cleanClub = {
      id,
      name,
      category,
      subCategory: String(rawClub?.subCategory || '').trim().slice(0, 30) || category,
      tagline: String(rawClub?.tagline || '').trim().slice(0, 100),
      accentColor,
      bannerStyle: 'mesh',
      logoEmoji: String(rawClub?.logoEmoji || '').trim().slice(0, 12) || '✨',
      recruitStatus: 'preparing',
      schedule: '',
      recruitNote: '',
      tags: [category],
      stats: [],
      blocks: []
    };
    const cur = state.publicOverrides || { posts: [], deletedPostIds: [], forest: [], deletedForestIds: [], clubs: [], deletedClubIds: [] };
    const nextOverrides = {
      ...cur,
      clubs: [cleanClub, ...(cur.clubs || []).filter((c) => c && c.id !== id)],
      deletedClubIds: (cur.deletedClubIds || []).filter((cid) => cid !== id)
    };
    if (isAdminPreview) {
      applyPublicOverrides(nextOverrides);
      return { ok: true, club: cleanClub };
    }
    if (!window.TEUM_SYNC) return { ok: false, error: '동기화 모듈이 없습니다.' };
    const res = await window.TEUM_SYNC.savePublicOverrides(nextOverrides);
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || '저장에 실패했습니다.' };
    applyPublicOverrides(res.data);
    return { ok: true, club: cleanClub };
  }

  async function deleteAdminClub(clubId) {
    if (!canEditPortal()) return { ok: false, error: '관리자 권한이 필요합니다.' };
    const id = String(clubId || '').trim();
    if (!id) return { ok: false, error: '잘못된 동아리 ID입니다.' };
    const cur = state.publicOverrides || { posts: [], deletedPostIds: [], forest: [], deletedForestIds: [], clubs: [], deletedClubIds: [] };
    const nextDeleted = Array.from(new Set([...(cur.deletedClubIds || []), id]));
    const nextOverrides = {
      ...cur,
      clubs: (cur.clubs || []).filter((c) => c && c.id !== id),
      deletedClubIds: nextDeleted
    };
    if (isAdminPreview) {
      applyPublicOverrides(nextOverrides);
      closeFullDetail();
      showUndoToast('동아리를 목록에서 숨겼습니다.');
      return { ok: true };
    }
    if (!window.TEUM_SYNC) return { ok: false, error: '동기화 모듈이 없습니다.' };
    const res = await window.TEUM_SYNC.savePublicOverrides(nextOverrides);
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || '숨김 처리에 실패했습니다.' };
    applyPublicOverrides(res.data);
    closeFullDetail();
    showUndoToast('동아리를 목록에서 숨겼습니다.');
    return { ok: true };
  }

  function getClubsCtx() {
    const baseClubs = Array.isArray(state.data.sources?.clubs) ? state.data.sources.clubs : [];
    const clubOverrides = (window.TEUM_SYNC && typeof window.TEUM_SYNC.getClubOverrides === 'function')
      ? window.TEUM_SYNC.getClubOverrides()
      : (state.clubOverrides || {});
    return {
      baseClubs,
      clubOverrides,
      exploreState: state.explore,
      openFullSheet,
      closeFullDetail,
      showToast: (msg) => showUndoToast(msg),
      isAdmin: canEditPortal(),
      createClub: createAdminClub,
      deleteClub: deleteAdminClub,
      canEditClub: (clubId) => Boolean(isAdminPreview || (window.TEUM_SYNC && typeof window.TEUM_SYNC.canEditClub === 'function' && window.TEUM_SYNC.canEditClub(clubId))),
      addClubEventToSchedule
    };
  }

  // --- Built-in Explore Tab: Editorial Blog Archive & 49 Clubs ---
  function renderExploreArchive(container) {
    const activeClubs = Array.isArray(state.data.sources?.clubs) ? state.data.sources.clubs : [];
    const curSub = state.explore.subTab === 'clubs'
      ? 'clubs'
      : state.explore.subTab === 'forest'
        ? 'forest'
        : 'posts';
    const segBar = el('div', { className: 'explore-seg-bar', role: 'tablist', 'aria-label': '탐색 영역 전환' },
      el('button', {
        type: 'button',
        role: 'tab',
        className: `explore-seg-btn ${curSub === 'posts' ? 'is-active' : ''}`.trim(),
        'aria-selected': curSub === 'posts' ? 'true' : 'false',
        onClick: () => {
          state.explore.subTab = 'posts';
          renderFeed();
        }
      }, '소식'),
      el('button', {
        type: 'button',
        role: 'tab',
        className: `explore-seg-btn ${curSub === 'clubs' ? 'is-active' : ''}`.trim(),
        'aria-selected': curSub === 'clubs' ? 'true' : 'false',
        onClick: () => {
          state.explore.subTab = 'clubs';
          renderFeed();
        }
      }, '동아리'),
      el('button', {
        type: 'button',
        role: 'tab',
        className: `explore-seg-btn ${curSub === 'forest' ? 'is-active' : ''}`.trim(),
        'aria-selected': curSub === 'forest' ? 'true' : 'false',
        onClick: () => {
          state.explore.subTab = 'forest';
          renderFeed();
        }
      }, '숲')
    );
    container.appendChild(segBar);

    if (curSub === 'clubs') {
      if (window.TEUM_CLUBS) {
        window.TEUM_CLUBS.renderClubsView(container, getClubsCtx());
      } else {
        container.appendChild(el('div', { className: 'empty-state' }, '불러오는 중…'));
        ensureClubsLoaded().then((ok) => {
          if (ok && state.tab === 'explore' && state.explore.subTab === 'clubs') renderFeed();
        });
      }
      return;
    }
    if (curSub === 'forest') {
      renderForestFunnel(container);
      return;
    }

    const rawPosts = Array.isArray(state.data.sources?.archive_posts) ? state.data.sources.archive_posts : [];
    const seenPostKeys = new Set();
    const posts = rawPosts.filter((p) => {
      if (!p) return false;
      const key = `${String(p.date || '')}|${String(p.dept || '')}|${String(p.title || '').trim()}`;
      if (seenPostKeys.has(key)) return false;
      seenPostKeys.add(key);
      return true;
    });
    const months = Array.from(new Set(posts.map((p) => String(p.date || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)))).sort().reverse();
    const tagCounts = new Map();
    posts.forEach((p) => {
      (Array.isArray(p.tags) ? p.tags : []).forEach((t) => {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      });
    });
    const sortedTags = Array.from(tagCounts.keys()).sort((a, b) => (tagCounts.get(b) || 0) - (tagCounts.get(a) || 0));
    const allTags = ['전체', ...sortedTags];
    const chipTags = ['전체', ...sortedTags.slice(0, 5)];
    if (state.explore.tag !== '전체' && !chipTags.includes(state.explore.tag) && allTags.includes(state.explore.tag)) {
      chipTags.push(state.explore.tag);
    }

    const controls = el('section', { className: 'archive-controls' });
    const countBadge = el('span', { className: 'badge-pill' }, '');
    const writeBtn = canEditPortal() ? el('button', {
      type: 'button',
      className: 'planner-mini-btn is-primary',
      onClick: () => {
        if (isAdminPreview) sendAdminAction('newPost');
        else openPostEditorSheet(null);
      }
    }, '+ 글쓰기') : null;
    controls.appendChild(
      el('div', { className: 'archive-head-row' },
        el('h2', { className: 'section-heading' }, '소식'),
        el('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, writeBtn, countBadge)
      )
    );

    const searchInput = el('input', {
      type: 'search',
      className: 'search-input',
      placeholder: '소식 찾기',
      value: state.explore.query,
      onInput: (e) => {
        state.explore.query = e.target.value;
        updateList();
      }
    });

    const monthSelect = el('select', {
      className: 'filter-select',
      'aria-label': '날짜 월별 선택',
      onChange: (e) => {
        state.explore.month = e.target.value;
        updateList();
      }
    }, [
      el('option', { value: 'all', selected: state.explore.month === 'all' }, '전체 날짜'),
      ...months.map((ym) => el('option', { value: ym, selected: state.explore.month === ym }, `${ym.slice(0, 4)}년 ${ym.slice(5)}월`))
    ]);

    const tagSelect = el('select', {
      className: 'filter-select',
      'aria-label': '전체 태그 선택',
      onChange: (e) => {
        state.explore.tag = e.target.value;
        renderTagChips();
        updateList();
      }
    }, [
      el('option', { value: '전체', selected: state.explore.tag === '전체' }, '전체 태그'),
      ...sortedTags.map((t) => el('option', { value: t, selected: state.explore.tag === t }, `${t} (${tagCounts.get(t) || 0})`))
    ]);

    controls.appendChild(el('div', { className: 'search-row', style: { flexWrap: 'wrap' } }, searchInput, monthSelect, tagSelect));

    const tagRow = el('div', { className: 'chip-scroll-row' });
    function renderTagChips() {
      tagSelect.value = allTags.includes(state.explore.tag) ? state.explore.tag : '전체';
      const visibleChips = state.explore.tag !== '전체' && !chipTags.includes(state.explore.tag)
        ? [...chipTags, state.explore.tag]
        : chipTags;
      tagRow.replaceChildren(
        ...visibleChips.map((tag) =>
          el('button', {
            type: 'button',
            className: `filter-chip ${state.explore.tag === tag ? 'is-active' : ''}`.trim(),
            onClick: () => {
              state.explore.tag = tag;
              renderTagChips();
              updateList();
            }
          }, tag)
        )
      );
    }
    renderTagChips();
    controls.appendChild(tagRow);

    const resetExploreBtn = el('button', {
      type: 'button',
      className: 'reset-link-btn',
      onClick: () => {
        state.explore = { query: '', month: 'all', tag: '전체' };
        renderFeed();
      }
    }, '필터 초기화');
    const filterSummary = el('span', null, '');
    controls.appendChild(el('div', { className: 'funnel-summary-row', style: { marginTop: '8px' } }, filterSummary, resetExploreBtn));

    const listWrap = el('div', { className: 'blog-list' });

    function updateList() {
      const filtered = posts.filter((p) => {
        if (state.explore.month !== 'all' && !String(p.date || '').startsWith(state.explore.month)) return false;
        if (state.explore.tag !== '전체' && !(Array.isArray(p.tags) && p.tags.includes(state.explore.tag))) return false;
        if (state.explore.query.trim()) {
          const secText = Array.isArray(p.article?.sections)
            ? p.article.sections.map((s) => `${s.heading || ''} ${s.body || ''}`).join(' ')
            : '';
          const hay = [
            p.title || '',
            p.excerpt || '',
            p.dept || '',
            (p.tags || []).join(' '),
            p.article?.quote || '',
            secText,
            stripHtmlText(p.article?.bodyHtml || ''),
            p.article?.attachment || ''
          ].join(' ');
          if (!matchesSearchTokens(hay, state.explore.query)) return false;
        }
        return true;
      }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

      const hasFilter = state.explore.query.trim() || state.explore.month !== 'all' || state.explore.tag !== '전체';
      filterSummary.textContent = hasFilter ? `검색 결과: ${filtered.length}건` : `최신순 전체 ${filtered.length}건`;
      resetExploreBtn.style.visibility = hasFilter ? 'visible' : 'hidden';
      countBadge.textContent = `${filtered.length}건`;
      listWrap.replaceChildren();
      if (filtered.length === 0) {
        listWrap.appendChild(el('div', { className: 'empty-state' }, '조건에 맞는 블로그 글이 없습니다.'));
        return;
      }

      filtered.forEach((post) => {
        listWrap.appendChild(
          buildBlogRow(post, {
            isBookmarked,
            onOpen: openFullArticle,
            onToggleBookmark: toggleBookmark,
            onEditPost: canEditPortal() ? (p) => {
              if (isAdminPreview) sendAdminAction('editPost', { postId: p.id });
              else openPostEditorSheet(p);
            } : null,
            onClickTag: (tag) => {
              state.explore.tag = tag;
              renderTagChips();
              updateList();
            }
          })
        );
      });
    }

    container.appendChild(controls);
    container.appendChild(listWrap);
    updateList();
  }

  // --- Built-in Forest Tab: Unified Free-Combination Funnel Archive ---
  let schoolBoardIndexCache = null;
  let schoolBoardIndexPromise = null;

  function loadSchoolBoardIndex() {
    if (Array.isArray(schoolBoardIndexCache)) return Promise.resolve(schoolBoardIndexCache);
    if (schoolBoardIndexPromise) return schoolBoardIndexPromise;
    schoolBoardIndexPromise = fetch('./data/school_board_index.json')
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((json) => {
        const raw = json && Array.isArray(json.items) ? json.items : [];
        schoolBoardIndexCache = raw
          .filter((it) => Array.isArray(it) && it.length >= 4)
          .map(([code, postId, dateStr, title]) => {
            const c = String(code || '').trim();
            const pid = String(postId || '').trim();
            const d = String(dateStr || '').trim();
            const t = String(title || '').trim();
            const yr = /^\d{4}/.test(d) ? `${d.slice(0, 4)}년` : '';
            const isNotice = c === 'M010501';
            return {
              id: `idx-school-${c}-${pid}`,
              _postKey: `school-${c}-${pid}`,
              type: 'notice',
              date: d,
              term: yr,
              dept: isNotice ? '서전고 공지사항' : '서전고 가정통신문',
              title: t,
              tags: [isNotice ? '#학교공지' : '#가정통신문'],
              detail: '서전고등학교 공식 홈페이지에 게시된 공지 링크입니다. 위 원문 보기 버튼에서 전체 내용과 첨부파일을 확인할 수 있습니다.',
              sourceUrl: `https://school.cbe.go.kr/seojeon-h/${encodeURIComponent(c)}/view/${encodeURIComponent(pid)}`,
              isExternalIndex: true
            };
          });
        return schoolBoardIndexCache;
      })
      .catch(() => [])
      .finally(() => {
        schoolBoardIndexPromise = null;
      });
    return schoolBoardIndexPromise;
  }

  function openForestRecordSheet(rec) {
    if (rec.type === 'notice' && rec.linkedPostId) {
      const posts = Array.isArray(state.data.sources?.archive_posts) ? state.data.sources.archive_posts : [];
      const linked = posts.find((p) => p.id === rec.linkedPostId);
      if (linked) {
        openFullArticle(linked);
        return;
      }
    }

    const typeMeta = {
      accounting: { label: '회계', cls: 'is-accounting' },
      minutes: { label: '회의록', cls: 'is-minutes' },
      notice: { label: '공지', cls: 'is-notice' },
      docs: { label: '자료·데이터', cls: 'is-docs' }
    }[rec.type] || { label: '기록', cls: 'is-docs' };

    const facts = [
      { label: '유형', value: typeMeta.label },
      { label: '날짜', value: rec.date || '-' },
      { label: '대수', value: rec.term || '-' },
      { label: '담당 부서', value: rec.dept || '-' }
    ];
    if (rec.type === 'accounting') {
      facts.push({ label: '구분 / 금액', value: `${rec.flow === 'income' ? '+ 수입' : '- 지출'} ${formatKrw(rec.amount)}` });
    }
    if (rec.type === 'minutes') {
      facts.push({ label: '회차 / 안건', value: `${rec.session || '회의'} · 안건 ${rec.agendaCount || 1}건` });
    }
    if (rec.type === 'docs') {
      facts.push({ label: '파일 형식', value: `${rec.fileType || 'FILE'} (${rec.fileName || ''})` });
    }

    const node = el('div', { className: 'article-wrap' },
      el('div', { className: 'article-facts' },
        facts.map((f) =>
          el('div', { className: 'article-fact-row' },
            el('span', { style: { fontWeight: 700, color: 'var(--text-muted)' } }, f.label),
            el('span', { style: { fontWeight: 700, textAlign: 'right' } }, f.value)
          )
        )
      ),
      el('div', { className: 'article-sec' },
        el('h4', null, rec.isExternalIndex ? '안내' : '상세 기록'),
        el('p', null, rec.detail || rec.title || '')
      ),
      (() => {
        const safeSourceUrl = rec.sourceUrl && typeof sanitizeUrl === 'function' ? sanitizeUrl(rec.sourceUrl) : '';
        return safeSourceUrl ? el('a', {
          className: 'article-cta-btn',
          href: safeSourceUrl,
          target: '_blank',
          rel: 'noopener noreferrer'
        }, '서전고 홈페이지 원문 보기 ↗') : null;
      })(),
      (() => {
        const attachFile = rec.attachmentFile;
        if (attachFile && attachFile.id) {
          const sizeText = window.TEUM_SYNC && typeof window.TEUM_SYNC.formatFileSize === 'function'
            ? window.TEUM_SYNC.formatFileSize(attachFile.size || 0)
            : '';
          const dlBtn = el('button', {
            type: 'button',
            className: 'planner-mini-btn is-primary',
            onClick: async () => {
              if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.triggerFileDownload !== 'function') return;
              const prev = dlBtn.textContent;
              dlBtn.disabled = true;
              dlBtn.textContent = '불러오는 중...';
              const res = await window.TEUM_SYNC.triggerFileDownload(attachFile.id, attachFile.name);
              dlBtn.disabled = false;
              dlBtn.textContent = res && res.ok ? prev : '다운로드 실패';
              if (!res || !res.ok) setTimeout(() => { dlBtn.textContent = prev; }, 1600);
            }
          }, '다운로드');
          const attachWrap = el('div', { className: 'article-attach-wrap' },
            el('div', { className: 'article-attach' },
              el('div', { className: 'article-attach-meta' },
                el('span', null, `첨부: ${attachFile.name || rec.attachment || rec.fileName || '파일'}`),
                sizeText ? el('span', { className: 'article-attach-size' }, sizeText) : null
              ),
              dlBtn
            )
          );
          if (String(attachFile.mimeType || '').startsWith('image/') && window.TEUM_SYNC && typeof window.TEUM_SYNC.bindImageRef === 'function') {
            const img = el('img', {
              className: 'article-attach-preview',
              alt: attachFile.name || '첨부 이미지',
              loading: 'lazy'
            });
            window.TEUM_SYNC.bindImageRef(img, `teum-file://${attachFile.id}`);
            attachWrap.appendChild(img);
          }
          return attachWrap;
        }
        return (rec.attachment || rec.fileName) ? el('div', { className: 'article-attach' },
          el('span', null, `첨부: ${rec.attachment || rec.fileName}`),
          el('span', { style: { color: 'var(--accent)' } }, '원본 보관됨')
        ) : null;
      })(),
      (canEditPortal() && !rec.isExternalIndex) ? el('div', { style: { display: 'flex', justifyContent: 'flex-end', marginTop: '12px' } },
        el('button', {
          type: 'button',
          className: 'planner-mini-btn is-primary',
          onClick: () => {
            closeFullDetail();
            if (isAdminPreview) sendAdminAction('editForest', { recordId: rec.id });
            else openForestEditorSheet(rec);
          }
        }, '이 기록 수정')
      ) : null
    );

    openFullSheet(`숲 아카이브 · ${rec.term || ''} · ${rec.date || ''}`, rec.title || '상세 기록', node);
  }

  function renderForestFunnel(container) {
    let visibleLimit = 60;

    function getMergedRecords() {
      const base = Array.isArray(state.data.sources?.forest_all) ? state.data.sources.forest_all : [];
      const ext = Array.isArray(schoolBoardIndexCache) ? schoolBoardIndexCache : [];
      if (ext.length === 0) return base;

      const seenLinked = new Set();
      const seenKeys = new Set();
      base.forEach((r) => {
        if (!r) return;
        if (r.linkedPostId) seenLinked.add(String(r.linkedPostId));
        seenKeys.add(`${String(r.date || '')}|${String(r.dept || '')}|${String(r.title || '').trim()}`);
      });

      const merged = [...base];
      for (const item of ext) {
        if (seenLinked.has(item._postKey)) continue;
        const k = `${item.date}|${item.dept}|${item.title}`;
        if (seenKeys.has(k)) continue;
        seenKeys.add(k);
        merged.push(item);
      }
      merged.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      return merged;
    }

    let records = getMergedRecords();
    const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

    const TYPE_TABS = [
      { id: 'all', label: '전체' },
      { id: 'accounting', label: '회계' },
      { id: 'minutes', label: '회의록' },
      { id: 'notice', label: '공지' },
      { id: 'docs', label: '자료' }
    ];

    const totalBadge = el('span', { className: 'badge-pill' }, `총 ${records.length}건`);
    const funnelBox = el('section', { className: 'funnel-box' });
    funnelBox.appendChild(
      el('div', { className: 'archive-head-row' },
        el('h2', { className: 'section-heading' }, '숲'),
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          canEditPortal() ? el('button', {
            type: 'button',
            className: 'planner-mini-btn is-primary',
            onClick: () => {
              if (isAdminPreview) sendAdminAction('newForest');
              else openForestEditorSheet(null);
            }
          }, '+ 기록 추가') : null,
          totalBadge
        )
      )
    );

    const searchInput = el('input', {
      type: 'search',
      className: 'search-input',
      placeholder: '숲 찾기',
      value: state.forest.query,
      onInput: (e) => {
        state.forest.query = e.target.value;
        visibleLimit = 60;
        updateForestView();
      }
    });
    funnelBox.appendChild(searchInput);

    const yearSelect = el('select', {
      className: 'filter-select',
      'aria-label': '연도 선택',
      onChange: (e) => {
        state.forest.year = e.target.value;
        visibleLimit = 60;
        updateForestView();
      }
    });

    const monthSelect = el('select', {
      className: 'filter-select',
      'aria-label': '월 선택',
      onChange: (e) => {
        state.forest.month = e.target.value;
        visibleLimit = 60;
        updateForestView();
      }
    }, [
      el('option', { value: 'all', selected: state.forest.month === 'all' }, '전체 월'),
      ...months.map((m) => el('option', { value: m, selected: state.forest.month === m }, `${Number(m)}월`))
    ]);

    const deptSelect = el('select', {
      className: 'filter-select',
      'aria-label': '부서 선택',
      onChange: (e) => {
        state.forest.dept = e.target.value;
        visibleLimit = 60;
        updateForestView();
      }
    });

    function syncFilterDropdowns() {
      const years = Array.from(new Set(records.map((r) => String(r.date || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))).sort().reverse();
      yearSelect.replaceChildren(
        el('option', { value: 'all', selected: state.forest.year === 'all' }, '언제: 전체 연도'),
        ...years.map((y) => el('option', { value: y, selected: state.forest.year === y }, `${y}년`))
      );
      const depts = Array.from(new Set(records.map((r) => String(r.dept || '').trim()).filter(Boolean))).sort();
      deptSelect.replaceChildren(
        el('option', { value: 'all', selected: state.forest.dept === 'all' }, '전체 부서'),
        ...depts.map((d) => el('option', { value: d, selected: state.forest.dept === d }, d))
      );
      totalBadge.textContent = `총 ${records.length}건`;
    }
    syncFilterDropdowns();

    funnelBox.appendChild(el('div', { className: 'funnel-date-row' }, yearSelect, monthSelect, deptSelect));

    const typeRow = el('div', { className: 'chip-scroll-row' });
    const summaryText = el('span', null, '');
    const resetBtn = el('button', {
      type: 'button',
      className: 'reset-link-btn',
      onClick: () => {
        state.forest = { query: '', year: 'all', month: 'all', dept: 'all', type: 'all' };
        renderFeed();
      }
    }, '필터 초기화');

    funnelBox.appendChild(typeRow);
    funnelBox.appendChild(el('div', { className: 'funnel-summary-row' }, summaryText, resetBtn));

    const accSummarySlot = el('div');
    const resultsSlot = el('div', { className: 'list-items forest-list' });

    function matchDateAndQuery(rec) {
      const d = String(rec.date || '');
      if (state.forest.year !== 'all' && !d.startsWith(state.forest.year)) return false;
      if (state.forest.month !== 'all' && d.slice(5, 7) !== state.forest.month) return false;
      if (state.forest.dept !== 'all' && String(rec.dept || '').trim() !== state.forest.dept) return false;
      if (state.forest.query.trim()) {
        const hay = `${rec.title || ''} ${rec.detail || ''} ${rec.dept || ''} ${rec.term || ''} ${rec.session || ''} ${rec.fileName || ''} ${rec.attachment || ''} ${(rec.tags || []).join(' ')}`;
        if (!matchesSearchTokens(hay, state.forest.query)) return false;
      }
      return true;
    }

    function updateForestView() {
      const baseFiltered = records.filter(matchDateAndQuery);

      // Update type chips with dynamic counts
      typeRow.replaceChildren(
        ...TYPE_TABS.map((t) => {
          const cnt = t.id === 'all' ? baseFiltered.length : baseFiltered.filter((r) => r.type === t.id).length;
          return el('button', {
            type: 'button',
            className: `filter-chip ${state.forest.type === t.id ? 'is-active' : ''}`.trim(),
            onClick: () => {
              state.forest.type = t.id;
              visibleLimit = 60;
              updateForestView();
            }
          }, `${t.label} (${cnt})`);
        })
      );

      const finalItems = state.forest.type === 'all'
        ? baseFiltered
        : baseFiltered.filter((r) => r.type === state.forest.type);

      const parts = [];
      if (state.forest.year !== 'all') parts.push(`${state.forest.year}년`);
      if (state.forest.month !== 'all') parts.push(`${Number(state.forest.month)}월`);
      const typeLabel = TYPE_TABS.find((t) => t.id === state.forest.type)?.label || '전체';
      if (state.forest.type !== 'all') parts.push(typeLabel);
      if (state.forest.query.trim()) parts.push(`"${state.forest.query.trim()}"`);
      summaryText.textContent = `${parts.length ? parts.join(' · ') : '전체 조건'}: ${finalItems.length}건`;

      // Accounting auto-sum bar when accounting filter is selected
      accSummarySlot.replaceChildren();
      if (state.forest.type === 'accounting') {
        let income = 0;
        let expense = 0;
        finalItems.forEach((it) => {
          if (it.flow === 'income') income += Number(it.amount || 0);
          else expense += Number(it.amount || 0);
        });
        accSummarySlot.appendChild(
          el('div', { className: 'accounting-summary' },
            el('div', { className: 'acc-cell' },
              el('span', { className: 'acc-label' }, '수입 합계'),
              el('span', { className: 'acc-val is-income' }, `+${formatKrw(income)}`)
            ),
            el('div', { className: 'acc-cell' },
              el('span', { className: 'acc-label' }, '지출 합계'),
              el('span', { className: 'acc-val is-expense' }, `-${formatKrw(expense)}`)
            ),
            el('div', { className: 'acc-cell' },
              el('span', { className: 'acc-label' }, '잔액'),
              el('span', { className: 'acc-val is-balance' }, formatKrw(income - expense))
            )
          )
        );
      }

      resultsSlot.replaceChildren();
      if (finalItems.length === 0) {
        resultsSlot.appendChild(el('div', { className: 'empty-state' }, '선택한 조건에 맞는 기록이 없습니다.'));
        return;
      }

      const typeBadgeMap = {
        accounting: { text: '회계', cls: 'is-accounting' },
        minutes: { text: '회의록', cls: 'is-minutes' },
        notice: { text: '공지', cls: 'is-notice' },
        docs: { text: '자료', cls: 'is-docs' }
      };

      finalItems.slice(0, visibleLimit).forEach((rec) => {
        const tb = typeBadgeMap[rec.type] || { text: '기록', cls: 'is-docs' };
        let rightEl = null;
        if (rec.type === 'accounting') {
          const isInc = rec.flow === 'income';
          rightEl = el('span', {
            className: 'forest-amount',
            style: { color: isInc ? 'var(--live-text)' : 'var(--warn-text)' }
          }, `${isInc ? '+' : '-'}${formatKrw(rec.amount)}`);
        } else if (rec.type === 'docs' && rec.fileType) {
          rightEl = el('span', { className: 'badge-pill' }, rec.fileType);
        } else if (rec.type === 'minutes' && rec.agendaCount) {
          rightEl = el('span', { className: 'badge-pill' }, `안건 ${rec.agendaCount}`);
        } else if (rec.isExternalIndex) {
          rightEl = el('span', { className: 'badge-pill' }, '↗');
        }

        const rowBtn = el('button', {
          type: 'button',
          className: 'forest-row',
          onClick: () => openForestRecordSheet(rec)
        },
          el('div', { className: 'forest-row-main' },
            el('div', { className: 'forest-row-top' },
              el('span', { className: `type-pill ${tb.cls}` }, tb.text),
              el('span', { style: { fontSize: '0.75rem', color: 'var(--text-muted)' } }, `${rec.date || ''} · ${rec.dept || ''}`)
            ),
            el('p', { className: 'forest-row-title' }, rec.title || ''),
            rec.session ? el('div', { className: 'forest-row-meta' }, `${rec.term || ''} · ${rec.session}`) : null
          ),
          rightEl
        );

        if (canEditPortal() && !rec.isExternalIndex) {
          resultsSlot.appendChild(
            el('div', { className: 'forest-row-item' },
              rowBtn,
              el('button', {
                type: 'button',
                className: 'bookmark-btn',
                onClick: () => {
                  if (isAdminPreview) {
                    if (rec.type === 'notice' && rec.linkedPostId) {
                      sendAdminAction('editPost', { postId: rec.linkedPostId });
                    } else {
                      sendAdminAction('editForest', { recordId: rec.id });
                    }
                  } else {
                    if (rec.type === 'notice' && rec.linkedPostId) {
                      const posts = Array.isArray(state.data.sources?.archive_posts) ? state.data.sources.archive_posts : [];
                      const linked = posts.find((p) => p.id === rec.linkedPostId);
                      if (linked) { openPostEditorSheet(linked); return; }
                    }
                    openForestEditorSheet(rec);
                  }
                }
              }, '수정')
            )
          );
        } else {
          resultsSlot.appendChild(rowBtn);
        }
      });

      if (finalItems.length > visibleLimit) {
        resultsSlot.appendChild(
          el('div', { style: { display: 'flex', justifyContent: 'center', paddingTop: '8px' } },
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: () => {
                visibleLimit += 60;
                updateForestView();
              }
            }, `더 보기 (${finalItems.length - visibleLimit}건 남음)`)
          )
        );
      }
    }

    container.appendChild(funnelBox);
    container.appendChild(accSummarySlot);
    container.appendChild(resultsSlot);
    updateForestView();

    if (!Array.isArray(schoolBoardIndexCache)) {
      loadSchoolBoardIndex().then(() => {
        if (!container.isConnected) return;
        records = getMergedRecords();
        syncFilterDropdowns();
        updateForestView();
      });
    }
  }

  // --- Built-in My Tab: Device Sync + Saved Bookmarks + Settings ---
  function formatSyncTime(ts) {
    if (!ts) return '방금 전';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 15) return '방금 전';
    if (diffSec < 60) return `${diffSec}초 전`;
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function openSyncQrSheet(code) {
    if (!window.TEUM_SYNC) return;
    const syncUrl = window.TEUM_SYNC.getSyncUrl(code);
    const qrBox = el('div', { className: 'sync-qr-box' }, 'QR 생성 중...');
    const msgEl = el('p', { className: 'card-subtitle', style: { margin: 0, textAlign: 'center' } }, '다른 기기 카메라로 찍으면 바로 연결됩니다.');

    const wrap = el('div', { className: 'sync-qr-wrap' },
      qrBox,
      el('div', { className: 'sync-code-value' }, code),
      msgEl,
      el('div', { className: 'backup-row', style: { justifyContent: 'center', width: '100%' } },
        el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(code);
              msgEl.textContent = '동기화 코드를 복사했습니다.';
            } catch (e) {
              msgEl.textContent = `코드: ${code}`;
            }
          }
        }, '코드 복사'),
        el('button', {
          type: 'button',
          className: 'planner-mini-btn is-primary',
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(syncUrl);
              msgEl.textContent = '연동 링크를 복사했습니다.';
            } catch (e) {
              msgEl.textContent = syncUrl;
            }
          }
        }, '연동 링크 복사')
      )
    );

    openHalfSheet('로그인 없는 기기 연동', '다른 기기에서 QR 스캔', wrap);
    window.TEUM_SYNC.renderQrSvg(qrBox, syncUrl);
  }

  function openPortalShareQrSheet() {
    const shareUrl = `${window.location.origin}${window.location.pathname}`;
    const qrBox = el('div', { className: 'sync-qr-box' }, 'QR 생성 중...');
    const msgEl = el('p', { className: 'card-subtitle', style: { margin: 0, textAlign: 'center' } }, '카메라로 스캔하면 틈이 바로 열립니다.');

    const wrap = el('div', { className: 'sync-qr-wrap' },
      qrBox,
      el('div', { className: 'sync-code-value', style: { fontSize: '0.82rem', wordBreak: 'break-all' } }, shareUrl),
      msgEl,
      el('div', { className: 'backup-row', style: { justifyContent: 'center', width: '100%' } },
        el('button', {
          type: 'button',
          className: 'planner-mini-btn is-primary',
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(shareUrl);
              msgEl.textContent = '주소를 복사했습니다.';
            } catch (e) {
              msgEl.textContent = shareUrl;
            }
          }
        }, '링크 복사'),
        typeof navigator !== 'undefined' && typeof navigator.share === 'function'
          ? el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: async () => {
                try {
                  await navigator.share({ title: '틈 (Teum) · 서전고 포털', url: shareUrl });
                } catch (e) {}
              }
            }, '공유')
          : null
      )
    );

    openHalfSheet('틈 공유', 'QR로 공유하기', wrap);
    if (window.TEUM_SYNC && typeof window.TEUM_SYNC.renderQrSvg === 'function') {
      window.TEUM_SYNC.renderQrSvg(qrBox, shareUrl);
    } else {
      qrBox.textContent = shareUrl;
    }
  }

  function buildMySyncCard() {
    const syncApi = window.TEUM_SYNC;
    const status = syncApi ? syncApi.getStatus() : {
      code: '',
      state: 'idle',
      cloudConfigured: false,
      lastSyncedAt: 0,
      message: ''
    };

    const badgeMap = {
      connected: status.cloudConfigured
        ? { text: '실시간 연결됨', cls: 'is-live' }
        : { text: '로컬 · 링크 모드', cls: 'is-fallback' },
      connecting: { text: '연결 중...', cls: 'is-fallback' },
      syncing: { text: '동기화 중...', cls: 'is-fallback' },
      error: { text: '연결 오류', cls: 'is-error' },
      idle: { text: '미연결', cls: '' }
    };
    const badgeInfo = badgeMap[status.state] || badgeMap.idle;

    const feedbackEl = el('p', { className: `sync-feedback ${status.state === 'error' ? 'is-error' : ''}`.trim(), role: 'status' }, status.message || '');
    const setFeedback = (text, isErr) => {
      feedbackEl.textContent = text || '';
      feedbackEl.classList.toggle('is-error', Boolean(isErr));
    };

    const card = el('section', { className: 'widget-card sync-card' },
      el('div', { className: 'card-head' },
        el('div', { className: 'card-title-wrap' },
          el('h2', { className: 'card-title' }, '기기 동기화')
        ),
        status.state !== 'connected' || !status.cloudConfigured
          ? el('span', { className: `badge-pill ${badgeInfo.cls}`.trim() }, badgeInfo.text)
          : null
      )
    );

    if (!status.code) {
      const codeInput = el('input', {
        type: 'text',
        className: 'planner-input sync-code-input',
        placeholder: '동기화 코드 (ABCD-2345-6789) 또는 관리자 코드',
        maxLength: 40,
        'aria-label': '동기화 또는 관리자 코드 입력',
        onInput: (e) => {
          e.target.value = e.target.value.toUpperCase();
        }
      });

      const handleConnect = async (e) => {
        if (e) e.preventDefault();
        if (!syncApi) return;
        const res = await syncApi.connectCode(codeInput.value);
        if (!res.ok) {
          setFeedback(res.error || '코드 형식을 확인해 주세요.', true);
        } else {
          codeInput.value = '';
          renderFeed();
        }
      };

      const joinForm = el('form', { className: 'sync-input-row', onSubmit: handleConnect },
        codeInput,
        el('button', { type: 'submit', className: 'planner-mini-btn is-primary' }, '연결')
      );

      card.appendChild(
        el('div', { className: 'sync-actions-row' },
          el('button', {
            type: 'button',
            className: 'cta-btn sync-create-btn',
            onClick: async () => {
              if (!syncApi) return;
              const res = await syncApi.createCode();
              if (!res.ok) {
                setFeedback(res.error || '코드 생성에 실패했습니다.', true);
              } else {
                renderFeed();
              }
            }
          }, '새 동기화 코드 만들기'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: async () => {
              if (!syncApi) return;
              const url = syncApi.buildSnapshotUrl();
              try {
                await navigator.clipboard.writeText(url);
                setFeedback('1회용 설정 전달 링크를 복사했습니다.', false);
              } catch (e) {
                setFeedback('링크 복사에 실패했습니다. 백업/복원 메뉴를 이용해 주세요.', true);
              }
            }
          }, '1회용 설정 링크 복사')
        )
      );
      card.appendChild(joinForm);
      card.appendChild(feedbackEl);
    } else {
      card.appendChild(
        el('div', { className: 'sync-code-box' },
          el('div', { className: 'sync-code-main' },
            el('span', { className: 'sync-code-label' }, '내 연동 코드'),
            el('strong', { className: 'sync-code-value' }, status.code)
          ),
          el('span', { className: 'sync-time-meta' }, `최근 반영: ${formatSyncTime(status.lastSyncedAt)}`)
        )
      );

      card.appendChild(
        el('div', { className: 'sync-actions-row' },
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: async () => {
              try {
                await navigator.clipboard.writeText(status.code);
                setFeedback(`코드(${status.code})를 복사했습니다.`, false);
              } catch (e) {
                setFeedback(`코드: ${status.code}`, false);
              }
            }
          }, '코드 복사'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn is-primary',
            onClick: () => openSyncQrSheet(status.code)
          }, 'QR 보기'),
          status.cloudConfigured ? el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: async () => {
              if (!syncApi) return;
              const res = await syncApi.forceSyncNow();
              setFeedback(res.ok ? '동기화를 완료했습니다.' : (res.error || '동기화 실패'), !res.ok);
            }
          }, '지금 동기화') : el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: async () => {
              if (!syncApi) return;
              const url = syncApi.buildSnapshotUrl();
              try {
                await navigator.clipboard.writeText(url);
                setFeedback('현재 상태 공유 링크를 복사했습니다.', false);
              } catch (e) {
                setFeedback('복사에 실패했습니다.', true);
              }
            }
          }, '공유 링크 복사'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: () => {
              if (!syncApi) return;
              syncApi.disconnect();
              renderFeed();
            }
          }, '연결 해제')
        )
      );

      card.appendChild(feedbackEl);

      if (!status.cloudConfigured) {
        card.appendChild(
          el('div', { className: 'sync-notice' },
            '현재는 같은 기기 탭 동기화와 공유 링크로 동작 중입니다. ',
            el('code', null, 'sync-config.js'),
            '에 Firebase 키를 입력하면 다른 기기와도 실시간 동기화됩니다.'
          )
        );
      }

      if (!status.adminActive) {
        const adminCodeInput = el('input', {
          type: 'text',
          className: 'planner-input sync-code-input',
          placeholder: '관리자 코드 입력 (TEUM-ADMIN-...)',
          maxLength: 40,
          'aria-label': '관리자 코드 입력',
          onInput: (e) => {
            e.target.value = e.target.value.toUpperCase();
          }
        });
        card.appendChild(
          el('form', {
            className: 'sync-input-row',
            style: { marginTop: '10px' },
            onSubmit: async (e) => {
              e.preventDefault();
              if (!syncApi) return;
              const res = await syncApi.activateAdmin(adminCodeInput.value);
              if (!res.ok) {
                setFeedback(res.error || '관리자 코드가 올바르지 않습니다.', true);
              } else {
                renderFeed();
              }
            }
          },
            adminCodeInput,
            el('button', { type: 'submit', className: 'planner-mini-btn' }, '관리자 열기')
          )
        );
      }
    }

    if (status.adminActive) {
      card.appendChild(
        el('div', { className: 'sync-admin-banner' },
          el('div', { className: 'sync-admin-info' },
            el('span', { className: 'badge-pill is-live' }, '관리자 모드 ON'),
            el('span', { className: 'sync-admin-desc' }, '탐색 탭에서 학교 공지·안내 글을 바로 작성·수정할 수 있습니다.')
          ),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: async () => {
              if (!syncApi) return;
              await syncApi.signOutAdmin();
              renderFeed();
            }
          }, '관리자 끄기')
        )
      );
    }

    return card;
  }

  function buildMySavedCard() {
    const posts = Array.isArray(state.data.sources?.archive_posts) ? state.data.sources.archive_posts : [];
    const savedPosts = posts.filter((p) => isBookmarked(p.id));

    const card = el('section', { className: 'widget-card' });
    card.appendChild(
      el('div', { className: 'card-head' },
        el('div', { className: 'card-title-wrap' },
          el('h2', { className: 'card-title' }, `보관한 글 (${savedPosts.length})`)
        )
      )
    );

    if (savedPosts.length === 0) {
      card.appendChild(el('p', { className: 'card-subtitle' }, '아직 보관한 글이 없습니다.'));
    } else {
      card.appendChild(
        el('div', { className: 'list-items' },
          savedPosts.map((p) =>
            el('button', {
              type: 'button',
              className: 'list-item-btn',
              onClick: () => openFullArticle(p)
            },
              el('span', { className: 'list-item-main' },
                el('span', { className: 'list-item-title' }, p.title || ''),
                el('span', { className: 'list-item-meta' }, `${p.date || ''} · ${p.dept || ''}`)
              ),
              el('span', { className: 'badge-pill' }, '읽기')
            )
          )
        )
      );
    }
    return card;
  }

  function buildMySettingsCard() {
    const card = el('section', { className: 'widget-card' });
    card.appendChild(
      el('div', { className: 'card-head' },
        el('div', { className: 'card-title-wrap' },
          el('h2', { className: 'card-title' }, '설정')
        )
      )
    );

    const gradeSelect = el('select', {
      className: 'field-select',
      'aria-label': '학년 선택',
      onChange: (e) => {
        state.grade = Number(e.target.value);
        saveUserPrefs();
        renderHeader();
        if (window.TEUM_SYNC && typeof window.TEUM_SYNC.syncPushReminders === 'function') {
          window.TEUM_SYNC.syncPushReminders(state.personalTasks, `${state.grade}-${state.classNum}`);
        }
      }
    }, [1, 2, 3].map((g) => el('option', { value: g, selected: g === state.grade }, `${g}학년`)));

    const classSelect = el('select', {
      className: 'field-select',
      'aria-label': '반 선택',
      onChange: (e) => {
        state.classNum = Number(e.target.value);
        saveUserPrefs();
        renderHeader();
        if (window.TEUM_SYNC && typeof window.TEUM_SYNC.syncPushReminders === 'function') {
          window.TEUM_SYNC.syncPushReminders(state.personalTasks, `${state.grade}-${state.classNum}`);
        }
      }
    }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => el('option', { value: c, selected: c === state.classNum }, `${c}반`)));

    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '내 학년 · 반 (시간표 연동)'),
        el('div', { className: 'select-row' }, gradeSelect, classSelect)
      )
    );

    const currentTheme = getStoredTheme();
    const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const themeOptions = [
      { id: 'system', label: `시스템 (${sysDark ? '다크' : '라이트'})` },
      { id: 'light', label: '라이트' },
      { id: 'dark', label: '다크' }
    ];
    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '화면 테마'),
        el('div', { className: 'segmented', role: 'group', 'aria-label': '화면 테마' },
          themeOptions.map((opt) =>
            el('button', {
              type: 'button',
              className: `seg-btn ${currentTheme === opt.id ? 'is-active' : ''}`.trim(),
              onClick: () => {
                applyTheme(opt.id);
                renderFeed();
              }
            }, opt.label)
          )
        )
      )
    );

    const isLite = getLiteMode();
    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '경량 모드'),
        el('div', { className: 'segmented', role: 'group', 'aria-label': '경량 모드' },
          [
            { id: false, label: '끄기' },
            { id: true, label: '켜기' }
          ].map((opt) =>
            el('button', {
              type: 'button',
              className: `seg-btn ${isLite === opt.id ? 'is-active' : ''}`.trim(),
              onClick: () => {
                applyLiteMode(opt.id);
                renderFeed();
              }
            }, opt.label)
          )
        )
      )
    );

    const pushApi = window.TEUM_SYNC;
    const pushSt = pushApi && typeof pushApi.getPushState === 'function'
      ? pushApi.getPushState()
      : { supported: false, configured: false, enabled: false, needsPwaInstall: false };
    const initialPushMsg = pushSt.needsPwaInstall
      ? '아이폰·아이패드는 [홈 화면에 추가] 후 앱에서 켤 수 있습니다.'
      : (pushSt.enabled ? '내 일정 마감 알림 수신 중 (07:30 · 20:00)' : '');
    const pushMsgEl = el('p', {
      className: 'sched-muted-hint',
      style: { margin: '4px 0 0', display: initialPushMsg ? '' : 'none' }
    }, initialPushMsg);
    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '일정 알림'),
        el('div', { className: 'segmented', role: 'group', 'aria-label': '일정 알림' },
          [
            { id: false, label: '끄기' },
            { id: true, label: '켜기' }
          ].map((opt) =>
            el('button', {
              type: 'button',
              className: `seg-btn ${pushSt.enabled === opt.id ? 'is-active' : ''}`.trim(),
              onClick: async () => {
                if (!pushApi) return;
                if (opt.id) {
                  const res = await pushApi.enablePushNotifications(`${state.grade}-${state.classNum}`, state.personalTasks);
                  if (!res || !res.ok) {
                    pushMsgEl.textContent = (res && res.error) || '알림 설정에 실패했습니다.';
                    pushMsgEl.style.color = 'var(--warn-text)';
                    pushMsgEl.style.display = '';
                    return;
                  }
                  showUndoToast('내 일정 마감 알림을 켰습니다.');
                } else {
                  await pushApi.disablePushNotifications();
                  showUndoToast('일정 알림을 껐습니다.');
                }
                renderFeed();
              }
            }, opt.label)
          )
        ),
        pushMsgEl
      )
    );

    const allergenGrid = el('div', { className: 'allergen-grid' });
    for (const [numStr, name] of Object.entries(ALLERGENS)) {
      const num = Number(numStr);
      const isSelected = state.allergens.includes(num);
      const btn = el('button', {
        type: 'button',
        className: `allergen-btn ${isSelected ? 'is-active' : ''}`.trim(),
        onClick: () => {
          const active = state.allergens.includes(num);
          if (active) {
            state.allergens = state.allergens.filter((n) => n !== num);
          } else {
            state.allergens = [...state.allergens, num].sort((a, b) => a - b);
          }
          btn.classList.toggle('is-active', !active);
          saveUserPrefs();
        }
      }, `${num}.${name}`);
      allergenGrid.appendChild(btn);
    }
    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '알레르기 주의 설정'),
        allergenGrid
      )
    );

    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '틈 공유'),
        el('div', { className: 'backup-row', style: { alignItems: 'center' } },
          el('button', {
            type: 'button',
            className: 'planner-mini-btn is-primary',
            onClick: () => openPortalShareQrSheet()
          }, 'QR 공유'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: async (e) => {
              const btn = e.currentTarget;
              const url = `${window.location.origin}${window.location.pathname}`;
              try {
                await navigator.clipboard.writeText(url);
                btn.textContent = '복사됨';
                setTimeout(() => { btn.textContent = '링크 복사'; }, 1600);
              } catch (err) {
                window.prompt('주소를 복사해 주세요:', url);
              }
            }
          }, '링크 복사')
        )
      )
    );

    card.appendChild(
      el('div', { className: 'settings-group' },
        el('span', { className: 'settings-label' }, '앱으로 설치 (홈 화면 바로가기)'),
        isStandaloneApp()
          ? el('div', { className: 'api-status-row' },
              el('span', null, '홈 화면 앱으로 실행 중입니다.'),
              el('span', { className: 'badge-pill is-live' }, '설치됨')
            )
          : el('div', { className: 'backup-row', style: { alignItems: 'center' } },
              el('button', {
                type: 'button',
                className: 'planner-mini-btn is-primary',
                onClick: () => triggerAppInstall()
              }, '홈 화면에 앱 설치')
            )
      )
    );

    if (canEditPortal()) {
      const metaSources = (state.data._meta && state.data._meta.sources) || {};
      const bakedAt = (state.data._meta && state.data._meta.bakedAt) || '-';
      const apiList = el('div', { className: 'api-status-list' });
      for (const [key, info] of Object.entries(metaSources)) {
        const status = info.status || 'static';
        const badgeCls = status === 'live' ? 'is-live' : status === 'fallback' ? 'is-fallback' : '';
        apiList.appendChild(
          el('div', { className: 'api-status-row' },
            el('span', null, `${info.label || key}`),
            el('span', { className: `badge-pill ${badgeCls}` }, `${status.toUpperCase()} (${info.durationMs ?? 0}ms)`)
          )
        );
      }
      card.appendChild(
        el('div', { className: 'settings-group' },
          el('span', { className: 'settings-label' }, `학교 데이터 업데이트 · ${bakedAt}`),
          apiList
        )
      );
    }

    return card;
  }

  function buildHomeTopHero(cfg, sources, classKey) {
    const rawMeal = sources.neis_meal && typeof sources.neis_meal === 'object' ? sources.neis_meal : {};
    const uiHelpers = window.TEUM_UI || {};
    const MEAL_TYPES = Array.isArray(uiHelpers.MEAL_TYPES)
      ? uiHelpers.MEAL_TYPES
      : [{ code: '1', label: '조식' }, { code: '2', label: '중식' }, { code: '3', label: '석식' }];
    const initialMealDate = state.mealView.date ||
      (typeof uiHelpers.resolveInitialMealDate === 'function'
        ? uiHelpers.resolveInitialMealDate(rawMeal)
        : new Date().toISOString().slice(0, 10));
    const initialMealCode = state.mealView.code ||
      (typeof uiHelpers.getDefaultMealCode === 'function'
        ? uiHelpers.getDefaultMealCode(initialMealDate)
        : '2');
    state.mealView.date = initialMealDate;
    state.mealView.code = initialMealCode;

    const fallbackMeal = (typeof uiHelpers.resolveTodayMeal === 'function')
      ? uiHelpers.resolveTodayMeal(rawMeal)
      : rawMeal;
    const bakedDay = rawMeal.days && rawMeal.days[initialMealDate] ? rawMeal.days[initialMealDate] : null;
    const initialMealObj = (bakedDay && bakedDay.meals && bakedDay.meals[initialMealCode]) ||
      (initialMealCode === '2' ? (bakedDay || fallbackMeal) : null);
    const meal = initialMealObj || { date: initialMealDate, dishes: [], calories: '' };
    const dishes = Array.isArray(meal.dishes) ? meal.dishes : [];
    const ttMap = sources.timetable && typeof sources.timetable === 'object' ? sources.timetable : {};
    const rawEntry = ttMap[classKey] || ttMap.default || [];
    const fallbackResolve = (entry) => {
      const days = ['월', '화', '수', '목', '금'];
      const d = new Date().getDay();
      const todayLabel = d >= 1 && d <= 5 ? days[d - 1] : '월';
      if (Array.isArray(entry)) {
        const w = {};
        days.forEach((k) => { w[k] = entry; });
        return { week: w, today: todayLabel, periods: entry };
      }
      if (entry && typeof entry === 'object') {
        const p = Array.isArray(entry[todayLabel]) ? entry[todayLabel] : (Array.isArray(entry['월']) ? entry['월'] : []);
        return { week: entry, today: todayLabel, periods: p };
      }
      return { week: {}, today: todayLabel, periods: [] };
    };
    const resolvedTt = typeof resolveWeekTimetable === 'function'
      ? resolveWeekTimetable(rawEntry)
      : fallbackResolve(rawEntry);
    const today = resolvedTt.today;
    const baseWeek = resolvedTt.week || {};
    const customMap = state.customTimetable && typeof state.customTimetable === 'object' ? state.customTimetable : {};
    const daysList = Array.isArray(WEEKDAYS) ? WEEKDAYS : ['월', '화', '수', '목', '금'];
    const week = {};
    daysList.forEach((d) => {
      const baseArr = Array.isArray(baseWeek[d]) ? [...baseWeek[d]] : [];
      const maxLen = Math.max(7, baseArr.length);
      for (let i = 0; i < maxLen; i++) {
        const key = `${d}-${i + 1}`;
        if (typeof customMap[key] === 'string' && customMap[key].trim()) {
          while (baseArr.length <= i) baseArr.push('-');
          baseArr[i] = customMap[key].trim();
        }
      }
      week[d] = baseArr;
    });
    const periods = Array.isArray(week[today]) ? week[today] : (Array.isArray(resolvedTt.periods) ? resolvedTt.periods : []);
    const activeIdx = typeof getCurrentPeriodIndex === 'function' ? getCurrentPeriodIndex() : -1;
    const userAllergens = new Set(state.allergens || []);

    const openMealSheet = () => {
      if (typeof uiHelpers.buildMealSheetContent === 'function') {
        const wrap = uiHelpers.buildMealSheetContent(rawMeal, {
          initialDate: state.mealView.date || initialMealDate,
          initialCode: state.mealView.code || initialMealCode,
          allergens: state.allergens || [],
          onSelect: (d, c) => {
            state.mealView.date = d;
            state.mealView.code = c;
          }
        });
        openHalfSheet('급식 · NEIS', '급식표', wrap);
        return;
      }
      const wrap = el('div', null,
        el('p', { style: { margin: '0 0 10px', fontSize: '0.84rem', color: 'var(--text-muted)' } }, `${meal.date || ''} ${meal.mealType || '중식'} · ${meal.calories || ''}`),
        dishes.length > 0
          ? el('div', { className: 'chip-wrap' },
              dishes.map((dish) => {
                const hits = (dish.allergens || []).filter((n) => userAllergens.has(Number(n)));
                const label = hits.length ? `${dish.name} (주의: ${hits.map((h) => ALLERGENS[h] || h).join(',')})` : dish.name;
                return el('span', { className: `dish-chip ${hits.length ? 'has-allergen' : ''}`.trim() }, label);
              })
            )
          : el('p', { className: 'card-subtitle' }, '표시할 급식 메뉴가 없습니다.')
      );
      openHalfSheet('급식 · NEIS', '급식표', wrap);
    };

    const openTimetableSheet = () => {
      const days = Array.isArray(WEEKDAYS) ? WEEKDAYS : ['월', '화', '수', '목', '금'];
      const maxPeriods = Math.max(7, periods.length);
      let editingCell = null; // { day, periodIdx, baseSubj }
      const rootWrap = el('div', { className: 'tt-sheet-root' });

      function renderSheetContent() {
        const customCount = Object.keys(state.customTimetable || {}).length;
        const hintBar = customCount > 0
          ? el('div', { className: 'tt-hint-bar' },
              el('button', {
                type: 'button',
                className: 'planner-mini-btn',
                onClick: () => {
                  state.customTimetable = {};
                  editingCell = null;
                  saveCustomTimetable();
                  renderSheetContent();
                  renderFeed();
                }
              }, '전체 초기화')
            )
          : null;

        let editorBar = null;
        if (editingCell) {
          const { day, periodIdx, baseSubj } = editingCell;
          const slotKey = `${day}-${periodIdx + 1}`;
          const curVal = (state.customTimetable && state.customTimetable[slotKey]) || (baseSubj === '-' ? '' : baseSubj);
          const subjInput = el('input', {
            type: 'text',
            className: 'planner-input tt-cell-input',
            placeholder: '과목명 입력 (예: 물리학Ⅰ)',
            value: curVal,
            maxLength: 24
          });
          editorBar = el('form', {
            className: 'tt-edit-bar',
            onSubmit: (e) => {
              e.preventDefault();
              const v = subjInput.value.trim();
              if (!state.customTimetable || typeof state.customTimetable !== 'object') state.customTimetable = {};
              if (v) state.customTimetable[slotKey] = v;
              else delete state.customTimetable[slotKey];
              editingCell = null;
              saveCustomTimetable();
              renderSheetContent();
              renderFeed();
            }
          },
            el('span', { className: 'tt-edit-label' }, `${day} ${periodIdx + 1}교시`),
            subjInput,
            el('button', { type: 'submit', className: 'planner-mini-btn is-primary' }, '저장'),
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: () => {
                if (state.customTimetable) delete state.customTimetable[slotKey];
                editingCell = null;
                saveCustomTimetable();
                renderSheetContent();
                renderFeed();
              }
            }, '기본값'),
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              onClick: () => {
                editingCell = null;
                renderSheetContent();
              }
            }, '취소')
          );
          window.requestAnimationFrame(() => { try { subjInput.focus(); subjInput.select(); } catch (e) {} });
        }

        const table = el('table', { className: 'tt-table' },
          el('thead', null,
            el('tr', null,
              el('th', { className: 'tt-th tt-period-col', scope: 'col' }, '교시'),
              ...days.map((d) =>
                el('th', {
                  className: `tt-th ${d === today ? 'is-today-col' : ''}`.trim(),
                  scope: 'col'
                }, d)
              )
            )
          ),
          el('tbody', null,
            Array.from({ length: maxPeriods }, (_, idx) =>
              el('tr', null,
                el('th', { className: 'tt-td tt-period-col', scope: 'row' },
                  el('span', { className: 'tt-pnum' }, `${idx + 1}`),
                  PERIOD_TIMES && PERIOD_TIMES[idx]
                    ? el('span', { className: 'tt-ptime' }, PERIOD_TIMES[idx])
                    : null
                ),
                ...days.map((d) => {
                  const baseSubj = (baseWeek[d] && baseWeek[d][idx]) || '-';
                  const slotKey = `${d}-${idx + 1}`;
                  const customVal = state.customTimetable && state.customTimetable[slotKey];
                  const subj = customVal || baseSubj;
                  const isToday = d === today;
                  const isNow = isToday && idx === activeIdx;
                  const isEditing = Boolean(editingCell && editingCell.day === d && editingCell.periodIdx === idx);
                  return el('td', {
                    className: `tt-td tt-td-editable ${isToday ? 'is-today-col' : ''} ${isNow ? 'is-now-cell' : ''} ${customVal ? 'is-custom-cell' : ''} ${isEditing ? 'is-editing-cell' : ''}`.trim()
                  },
                    el('button', {
                      type: 'button',
                      className: 'tt-cell-btn',
                      title: `${d} ${idx + 1}교시 선택과목 수정`,
                      onClick: () => {
                        editingCell = { day: d, periodIdx: idx, baseSubj };
                        renderSheetContent();
                        const hb = document.getElementById('halfBody');
                        if (hb) hb.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    }, String(subj))
                  );
                })
              )
            )
          )
        );
        const children = [];
        if (hintBar) children.push(hintBar);
        if (editorBar) children.push(editorBar);
        children.push(el('div', { className: 'tt-table-wrap' }, table));
        rootWrap.replaceChildren(...children);
      }

      renderSheetContent();
      openHalfSheet(`${cfg.schoolName || '서전고'} ${classKey}반 · ${today}요일`, '주간 전체 시간표', rootWrap);
    };

    const nowMain = activeIdx >= 0 && periods[activeIdx]
      ? `${activeIdx + 1}교시 ${periods[activeIdx]} 진행 중`
      : `${classKey}반 · ${getLunchStatusText()}`;
    const nowSub = activeIdx >= 0 && periods[activeIdx + 1]
      ? `다음 ${periods[activeIdx + 1]}`
      : '전체 시간표';

    const activeLayoutMap = isDesktopLayout() ? state.homeLayout?.items : state.homeLayout?.mobileItems;
    const mealRect = !isAdminPreview && activeLayoutMap ? activeLayoutMap['bento-meal'] : null;
    const mealExpanded = Boolean(mealRect && (mealRect.h >= 3 || (isDesktopLayout() ? mealRect.w >= 3 : mealRect.w >= 2)));
    const previewDishes = mealExpanded ? dishes : dishes.slice(0, 4);

    const ttRect = !isAdminPreview && activeLayoutMap ? activeLayoutMap['bento-timetable'] : null;
    const ttExpanded = Boolean(ttRect && (ttRect.h >= 3 || (isDesktopLayout() ? ttRect.w >= 3 : ttRect.w >= 2)));
    const startIdx = ttExpanded ? 0 : (activeIdx >= 0 ? Math.min(activeIdx, Math.max(0, periods.length - 3)) : 0);
    const previewPeriods = ttExpanded ? periods : periods.slice(startIdx, startIdx + 3);

    const stripNode = el('section', { className: 'tds-home-top home-dashboard', ariaLabel: '오늘 학교 요약' },
      el('div', { className: 'home-strip-row' },
        el('button', { type: 'button', className: 'tds-now-strip', onClick: openTimetableSheet },
          el('div', { className: 'tds-now-left' },
            el('span', { className: `tds-now-dot ${activeIdx >= 0 ? 'is-live' : ''}`.trim() }),
            el('span', { className: 'tds-now-text' }, nowMain)
          ),
          el('span', { className: 'tds-now-next' }, nowSub)
        ),
        !isAdminPreview ? el('button', {
          type: 'button',
          className: `home-edit-btn ${state.homeEditMode ? 'is-active' : ''}`.trim(),
          onClick: () => toggleHomeEditMode()
        }, state.homeEditMode ? '편집 완료' : '화면 편집') : null
      ),
      (!isAdminPreview && state.homeEditMode) ? el('div', { className: 'home-edit-banner' },
        el('span', { className: 'home-edit-banner-text' }, '카드를 끌어 원하는 칸에 놓고, 오른쪽 아래 모서리를 당겨 크기를 조절하세요.'),
        el('div', { style: { display: 'flex', gap: '6px', flexShrink: 0, flexWrap: 'wrap' } },
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: compactHomeLayout
          }, '빈칸 정리'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn',
            onClick: resetHomeLayout
          }, '기본 배치로 초기화'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn is-primary',
            onClick: () => toggleHomeEditMode(false)
          }, '완료')
        )
      ) : null
    );

    const cleanDishName = (rawName) => String(rawName || '').replace(/([가-힣])\d{2,4}(?:g|ml)?$/i, '$1').trim();
    const formatCompactMealTitle = (dateIso) => {
      const todayIso = new Date().toISOString().slice(0, 10);
      if (dateIso === todayIso) return '오늘 급식';
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateIso || ''));
      if (!m) return '급식';
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const dow = ['일', '월', '화', '수', '목', '금', '토'][dt.getDay()];
      return `급식 ${Number(m[2])}/${Number(m[3])}(${dow})`;
    };

    const mealMetaEl = el('span', { className: 'bento-meta' }, meal.calories || initialMealDate);
    const mealTabsEl = el('div', { className: 'meal-mini-tabs' });
    const mealListSlot = el('div', { style: { display: 'contents' } });
    const mealFootEl = el('div', { className: 'bento-foot' }, '다른 날짜');
    const mealTitleText = formatCompactMealTitle(initialMealDate);

    function renderMealCardContent(dayData, loading) {
      const curDate = state.mealView.date || initialMealDate;
      const curCode = state.mealView.code || initialMealCode;
      const mealObj = (dayData && dayData.meals && dayData.meals[curCode]) ||
        (curCode === '2' && curDate === initialMealDate ? (bakedDay || fallbackMeal) : null);
      const curDishes = mealObj && Array.isArray(mealObj.dishes) ? mealObj.dishes : [];
      const curPreview = mealExpanded ? curDishes : curDishes.slice(0, 4);

      mealMetaEl.textContent = mealObj?.calories || curDate.slice(5);

      mealTabsEl.replaceChildren(
        ...MEAL_TYPES.map((mt) => {
          const exists = Boolean(dayData && dayData.meals && dayData.meals[mt.code]);
          return el('button', {
            type: 'button',
            className: `meal-mini-tab ${curCode === mt.code ? 'is-active' : ''} ${dayData?.complete && !exists ? 'is-empty' : ''}`.trim(),
            onClick: async (ev) => {
              ev.stopPropagation();
              state.mealView.code = mt.code;
              if (typeof uiHelpers.fetchNeisMealsForDate === 'function') {
                renderMealCardContent(dayData, !dayData?.complete);
                const fresh = await uiHelpers.fetchNeisMealsForDate(curDate, rawMeal);
                renderMealCardContent(fresh, false);
              } else {
                renderMealCardContent(dayData, false);
              }
            }
          }, mt.label);
        })
      );

      if (loading && curPreview.length === 0) {
        mealListSlot.replaceChildren(el('p', { className: 'bento-empty' }, '불러오는 중...'));
      } else if (curPreview.length > 0) {
        mealListSlot.replaceChildren(
          el('ul', { className: 'bento-meal-list' },
            curPreview.map((dish, idx) => {
              const name = cleanDishName(dish.name);
              const hits = (dish.allergens || []).filter((n) => userAllergens.has(Number(n)));
              const text = (mealExpanded && hits.length)
                ? `${name} (주의: ${hits.map((h) => ALLERGENS[h] || h).join(',')})`
                : name;
              return el('li', {
                className: `bento-meal-item ${idx === 0 ? 'is-lead' : ''} ${hits.length ? 'has-allergen' : ''}`.trim()
              }, text);
            })
          )
        );
      } else {
        const label = MEAL_TYPES.find((m) => m.code === curCode)?.label || '급식';
        mealListSlot.replaceChildren(el('p', { className: 'bento-empty' }, `${label} 정보가 없습니다.`));
      }

      mealFootEl.textContent = (!mealExpanded && curDishes.length > 4)
        ? `외 ${curDishes.length - 4}개 더보기 · 날짜`
        : '전체 · 다른 날짜';
    }

    const initialDayPayload = bakedDay && bakedDay.meals
      ? { date: initialMealDate, meals: bakedDay.meals, complete: true }
      : { date: initialMealDate, meals: bakedDay ? { '2': bakedDay } : {}, complete: false };

    renderMealCardContent(initialDayPayload, false);
    if (!initialDayPayload.complete && typeof uiHelpers.fetchNeisMealsForDate === 'function') {
      uiHelpers.fetchNeisMealsForDate(initialMealDate, rawMeal).then((fresh) => {
        renderMealCardContent(fresh, false);
      });
    }

    const mealCard = el('section', { className: 'widget-card bento-core-card', 'data-widget-id': 'bento-meal' },
      el('div', {
        className: 'bento-card-trigger',
        role: 'button',
        tabindex: '0',
        onClick: openMealSheet,
        onKeydown: (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            openMealSheet();
          }
        }
      },
        el('div', { className: 'bento-head' },
          el('span', { className: 'bento-title' }, mealTitleText),
          mealMetaEl
        ),
        mealTabsEl,
        mealListSlot,
        mealFootEl
      )
    );

    const timetableCard = el('section', { className: 'widget-card bento-core-card', 'data-widget-id': 'bento-timetable' },
      el('button', { type: 'button', className: 'bento-card-trigger', onClick: openTimetableSheet },
        el('div', { className: 'bento-head' },
          el('span', { className: 'bento-title' }, '시간표'),
          el('span', { className: 'bento-meta' }, `${periods.length || 7}교시`)
        ),
        previewPeriods.length > 0
          ? el('div', { className: 'bento-tt-list' },
              previewPeriods.map((subject, offset) => {
                const pIdx = startIdx + offset;
                const isNow = pIdx === activeIdx;
                return el('div', { className: `bento-tt-row ${isNow ? 'is-now' : ''}`.trim() },
                  el('span', { className: 'bento-tt-num' }, `${pIdx + 1}교시`),
                  el('span', { className: 'bento-tt-subj' }, String(subject))
                );
              })
            )
          : el('p', { className: 'bento-empty' }, '시간표가 없습니다.'),
        el('div', { className: 'bento-foot' },
          (!ttExpanded && periods.length > previewPeriods.length)
            ? `외 ${periods.length - previewPeriods.length}교시 더보기 · 전체`
            : '주간 전체 시간표'
        )
      )
    );

    return { stripNode, mealCard, timetableCard };
  }

  function renderFeed() {
    clearTimers();
    const container = document.getElementById('feedContainer');
    container.replaceChildren();

    if (state.inlineDetail && isDesktopLayout()) {
      const detail = state.inlineDetail;
      const bodyContent = detail.renderBody ? detail.renderBody() : null;
      const page = el('section', { className: 'inline-detail-page' },
        el('div', { className: 'inline-detail-bar' },
          el('button', {
            type: 'button',
            className: 'inline-detail-back',
            onClick: () => closeFullDetail()
          }, '← 목록으로'),
          detail.kicker ? el('span', { className: 'inline-detail-kicker' }, detail.kicker) : null
        ),
        el('h1', { className: 'inline-detail-title' }, detail.title || '상세 보기'),
        el('div', { className: 'inline-detail-body' }, bodyContent)
      );
      container.appendChild(page);
      return;
    }

    const cfg = state.data.config || {};
    const sources = state.data.sources || {};
    const metaSources = (state.data._meta && state.data._meta.sources) || {};
    const tabWidgets = (cfg.tabs && cfg.tabs[state.tab]) || [];
    const classKey = `${state.grade}-${state.classNum}`;

    if (state.tab === 'home') {
      const { stripNode, mealCard, timetableCard } = buildHomeTopHero(cfg, sources, classKey);
      container.appendChild(stripNode);

      const coreItems = [
        { id: 'bento-meal', type: 'meal', title: '오늘 급식', render: () => mealCard },
        { id: 'bento-timetable', type: 'timetable', title: '시간표', render: () => timetableCard }
      ];
      const widgetItems = tabWidgets
        .filter((w) => w && w.enabled !== false)
        .map((w) => ({
          id: w.id,
          type: w.type,
          title: w.title || w.type,
          defaultW: w.props?.bentoW,
          defaultH: w.props?.bentoH,
          render: () => {
            const sourceKey = w.sourceKey || '';
            const sourceData = sourceKey ? sources[sourceKey] : undefined;
            return window.renderWidgetSafe(w, sourceData, {
              classKey,
              allergens: state.allergens,
              personalTasks: state.personalTasks,
              sourceMeta: sourceKey ? metaSources[sourceKey] : null,
              openHalfSheet,
              openFullArticle,
              toggleTaskDone,
              deleteTask,
              openAddTaskSheet,
              openAssessmentPicker,
              openAllTasksSheet,
              openTaskDetailSheet: (task, defaults) => {
                ensureScheduleLoaded().then((ok) => {
                  if (ok && window.TEUM_SCHEDULE) {
                    window.TEUM_SCHEDULE.openTaskDetailSheet(task, defaults, buildScheduleCtx());
                  }
                });
              },
              openScheduleTab: () => switchTab('schedule'),
              studyTimer: state.studyTimer,
              getStudyElapsedMs,
              toggleStudyTimer,
              saveStudySession,
              resetStudyTimer,
              setStudySubject,
              setStudyMode,
              openStudyFocusSheet,
              registerTimer: (id) => state.timers.push(id)
            });
          }
        }));

      const allPool = [...coreItems, ...widgetItems];
      const hiddenSet = isAdminPreview
        ? new Set()
        : new Set(Array.isArray(state.homeLayout?.hidden) ? state.homeLayout.hidden : []);
      const visibleItems = allPool.filter((it) => !hiddenSet.has(it.id));

      if (visibleItems.length === 0) {
        container.appendChild(
          el('div', { className: 'empty-state' },
            !isAdminPreview
              ? el('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' } },
                  el('span', null, '홈 화면에 표시할 카드가 모두 숨겨져 있습니다.'),
                  el('button', { type: 'button', className: 'planner-mini-btn is-primary', onClick: resetHomeLayout }, '기본 배치로 복원')
                )
              : '표시할 위젯이 없습니다. 관리자 스튜디오(admin.html)에서 위젯을 추가해 보세요.'
          )
        );
        return;
      }

      const editActive = !isAdminPreview && state.homeEditMode;
      const board = el('div', { className: `bento-board ${editActive ? 'is-edit-board' : ''}`.trim() });

      if (window.TEUM_BENTO) {
        const isDesktop = isDesktopLayout();
        const activeSaved = isAdminPreview ? {} : ((isDesktop ? state.homeLayout.items : state.homeLayout.mobileItems) || {});
        window.TEUM_BENTO.mountBentoBoard({
          boardEl: board,
          visiblePool: visibleItems,
          savedMap: activeSaved,
          editMode: editActive,
          cols: isDesktop ? 6 : 2,
          rowH: isDesktop ? 112 : 104,
          gap: isDesktop ? 14 : 12,
          onCommit: commitBentoItems,
          onHide: (id) => setHomeWidgetHidden(id, true)
        });
      } else {
        visibleItems.forEach((it) => board.appendChild(it.render()));
      }

      container.appendChild(board);

      if (!isAdminPreview && !isStandaloneApp() && !isInstallBannerDismissed()) {
        container.appendChild(buildPwaInstallBanner());
      }

      if (editActive) {
        const hiddenItems = allPool.filter((it) => hiddenSet.has(it.id));
        if (hiddenItems.length > 0) {
          container.appendChild(
            el('section', { className: 'widget-card home-hidden-tray' },
              el('div', { className: 'card-head' },
                el('div', { className: 'card-head-title-group' },
                  el('h2', { className: 'card-title' }, `숨긴 카드 (${hiddenItems.length})`),
                  el('p', { className: 'card-subtitle' }, '다시 표시할 카드를 누르세요')
                )
              ),
              el('div', { className: 'study-subj-row' },
                hiddenItems.map((it) =>
                  el('button', {
                    type: 'button',
                    className: 'planner-mini-btn',
                    onClick: () => setHomeWidgetHidden(it.id, false)
                  }, `+ ${it.title || it.id}`)
                )
              )
            )
          );
        }
      }
      return;
    }

    syncScheduleSubNav();
    if (state.tab === 'explore') {
      renderExploreArchive(container);
    } else if (state.tab === 'schedule') {
      if (window.TEUM_SCHEDULE) {
        window.TEUM_SCHEDULE.renderScheduleTab(container, buildScheduleCtx());
      } else {
        container.appendChild(el('div', { className: 'empty-state' }, '불러오는 중…'));
        ensureScheduleLoaded().then((ok) => {
          if (ok && state.tab === 'schedule') renderFeed();
        });
      }
    } else if (state.tab === 'forest') {
      renderForestFunnel(container);
    } else if (state.tab === 'my') {
      if (!isAdminPreview) container.appendChild(buildMySyncCard());
      container.appendChild(buildMySavedCard());
      container.appendChild(buildMySettingsCard());
    }

    const enabledWidgets = tabWidgets.filter((w) => {
      if (!w || w.enabled === false) return false;
      if (w.id === 'my-guide' && !canEditPortal()) return false;
      return true;
    });
    for (const widget of enabledWidgets) {
      const sourceKey = widget.sourceKey || '';
      const sourceData = sourceKey ? sources[sourceKey] : undefined;
      const ctx = {
        classKey,
        allergens: state.allergens,
        personalTasks: state.personalTasks,
        sourceMeta: sourceKey ? metaSources[sourceKey] : null,
        openHalfSheet,
        openFullArticle,
        toggleTaskDone,
        deleteTask,
        openAddTaskSheet,
        openAssessmentPicker,
        openAllTasksSheet,
        openTaskDetailSheet: (task, defaults) => {
          ensureScheduleLoaded().then((ok) => {
            if (ok && window.TEUM_SCHEDULE) {
              window.TEUM_SCHEDULE.openTaskDetailSheet(task, defaults, buildScheduleCtx());
            }
          });
        },
        openScheduleTab: () => switchTab('schedule'),
        studyTimer: state.studyTimer,
        getStudyElapsedMs,
        toggleStudyTimer,
        saveStudySession,
        resetStudyTimer,
        setStudySubject,
        setStudyMode,
        openStudyFocusSheet,
        registerTimer: (id) => state.timers.push(id)
      };
      container.appendChild(window.renderWidgetSafe(widget, sourceData, ctx));
    }
  }

  function syncScheduleSubNav() {
    document.querySelectorAll('.nav-sub-btn').forEach((btn) => {
      const isMatch = state.tab === 'schedule' && btn.dataset.schedView === state.schedule.view;
      btn.classList.toggle('is-active', isMatch);
    });
  }

  function switchTab(tabName) {
    state.tab = tabName;
    state.inlineDetail = null;
    state.homeEditMode = false;
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      if (btn.dataset.tab === tabName) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    syncScheduleSubNav();
    renderFeed();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('.nav-sub-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.schedView;
      if (view) state.schedule.view = view;
      switchTab('schedule');
    });
  });

  const schoolPillBtn = document.getElementById('schoolClassPill');
  if (schoolPillBtn) {
    schoolPillBtn.addEventListener('click', () => switchTab('my'));
  }

  const brandTitleBtn = document.getElementById('brandTitle');
  const appShellEl = document.querySelector('.app-shell');
  function toggleDesktopSidebar() {
    if (!isDesktopLayout() || !appShellEl || !brandTitleBtn) return;
    const collapsed = appShellEl.classList.toggle('is-sidebar-collapsed');
    brandTitleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
  if (brandTitleBtn) {
    brandTitleBtn.addEventListener('click', toggleDesktopSidebar);
    brandTitleBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleDesktopSidebar();
      }
    });
  }

  if (window.matchMedia) {
    const desktopMq = window.matchMedia('(min-width: 1024px)');
    const handleViewportBreakpointChange = () => {
      if (halfSheet.open && !halfSheet.hasAttribute('data-closing')) {
        showSheetForViewport(halfSheet);
      } else if (fullSheet.open && !fullSheet.hasAttribute('data-closing')) {
        showSheetForViewport(fullSheet);
      } else {
        syncBodySheetState();
      }
      if (!isDesktopLayout() && appShellEl) {
        appShellEl.classList.remove('is-sidebar-collapsed');
        if (brandTitleBtn) brandTitleBtn.setAttribute('aria-expanded', 'true');
      }
      if (state.tab === 'home' || state.inlineDetail) {
        renderFeed();
      }
    };
    if (typeof desktopMq.addEventListener === 'function') {
      desktopMq.addEventListener('change', handleViewportBreakpointChange);
    } else if (typeof desktopMq.addListener === 'function') {
      desktopMq.addListener(handleViewportBreakpointChange);
    }
  }

  window.addEventListener('message', (event) => {
    if (!window.location.origin || window.location.origin === 'null' || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.type !== 'TEUM_PREVIEW') return;
    if (msg.config) state.data.config = msg.config;
    if (msg.sourcesData) state.data.sources = msg.sourcesData;
    if (msg.meta) state.data._meta = msg.meta;
    if (msg.activeTab && msg.activeTab !== state.tab) {
      state.tab = msg.activeTab;
      state.inlineDetail = null;
      document.querySelectorAll('.nav-btn').forEach((btn) => {
        if (btn.dataset.tab === state.tab) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      });
    }
    renderHeader();
    renderFeed();
  });

  async function syncServerStateIfAvailable() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('preview') === '1' || window.location.protocol === 'file:') return;
    try {
      const resp = await fetch('./api/state', { cache: 'no-store' });
      if (!resp.ok) return;
      const res = await resp.json();
      if (res && res.ok && res.baked) {
        state.data = res.baked;
        baseArchivePosts = Array.isArray(res.baked.sources?.archive_posts)
          ? JSON.parse(JSON.stringify(res.baked.sources.archive_posts))
          : [];
        baseForestRecords = Array.isArray(res.baked.sources?.forest_all)
          ? JSON.parse(JSON.stringify(res.baked.sources.forest_all))
          : [];
        baseClubs = Array.isArray(res.baked.sources?.clubs)
          ? JSON.parse(JSON.stringify(res.baked.sources.clubs))
          : [];
        applyPublicOverrides(state.publicOverrides);
        renderHeader();
        renderFeed();
      }
    } catch (e) {}
  }

  let deferredInstallPrompt = null;
  function isStandaloneApp() {
    return Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
  }

  function isInstallBannerDismissed() {
    try {
      return localStorage.getItem('teum_pwa_dismissed') === '1';
    } catch (e) {
      return false;
    }
  }

  function openInstallGuideSheet() {
    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    const isKakao = /KAKAOTALK/i.test(ua);
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    let steps = [];
    let note = '';

    if (isKakao) {
      steps = [
        '오른쪽 아래 [⋮] 또는 공유 아이콘을 누릅니다.',
        '[다른 브라우저로 열기]를 눌러 Safari(아이폰) 또는 Chrome(갤럭시)으로 엽니다.',
        '열린 브라우저에서 [홈 화면에 추가] 또는 [앱 설치]를 누릅니다.'
      ];
      note = '카카오톡 안에서는 보안 정책상 홈 화면 추가가 막혀 있어 기본 브라우저로 한 번만 옮겨 여시면 바로 설치할 수 있습니다.';
    } else if (isIos) {
      steps = [
        'Safari 화면 아래 가운데 [공유 버튼(□↑)]을 누릅니다.',
        '목록을 조금 내려 [홈 화면에 추가]를 누릅니다.',
        '오른쪽 위 [추가]를 누르면 바탕화면에 "틈" 앱 아이콘이 생깁니다.'
      ];
      note = '아이폰·아이패드는 Safari에서만 홈 화면 앱 설치가 지원됩니다.';
    } else {
      steps = [
        '브라우저 오른쪽 위 메뉴(⋮) 또는 주소창의 설치 아이콘을 누릅니다.',
        '[앱 설치] 또는 [홈 화면에 추가]를 누릅니다.',
        '설치를 누르면 바탕화면·홈 화면에 "틈" 앱이 생성됩니다.'
      ];
      note = '이미 설치되어 있다면 바탕화면이나 앱 서랍의 "틈" 아이콘으로 실행할 수 있습니다.';
    }

    const guideNode = el('div', { className: 'pwa-guide-wrap' },
      el('ol', { className: 'pwa-guide-steps' }, steps.map((s) => el('li', null, s))),
      el('p', { className: 'pwa-guide-note' }, note)
    );
    openHalfSheet('홈 화면에 앱 설치', '틈 앱으로 설치하기', guideNode);
  }

  async function triggerAppInstall() {
    if (deferredInstallPrompt && typeof deferredInstallPrompt.prompt === 'function') {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        if (choice && choice.outcome === 'accepted') {
          try { localStorage.setItem('teum_pwa_dismissed', '1'); } catch (e) {}
        }
        renderFeed();
        return;
      } catch (err) {
        deferredInstallPrompt = null;
      }
    }
    openInstallGuideSheet();
  }

  function buildPwaInstallBanner() {
    return el('section', { className: 'pwa-install-bar', 'aria-label': '앱 설치 안내' },
      el('div', { className: 'pwa-install-text' },
        el('strong', { className: 'pwa-install-title' }, '틈을 앱처럼 홈 화면에 추가해 보세요'),
        el('span', { className: 'pwa-install-sub' }, '주소창 없이 1초 만에 오늘 급식과 시간표를 엽니다')
      ),
      el('div', { className: 'pwa-install-actions' },
        el('button', {
          type: 'button',
          className: 'planner-mini-btn is-primary',
          onClick: () => triggerAppInstall()
        }, '앱 설치'),
        el('button', {
          type: 'button',
          className: 'pwa-dismiss-btn',
          'aria-label': '설치 안내 닫기',
          onClick: () => {
            try { localStorage.setItem('teum_pwa_dismissed', '1'); } catch (e) {}
            renderFeed();
          }
        }, '✕')
      )
    );
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (state.tab === 'home' || state.tab === 'my') renderFeed();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    try { localStorage.setItem('teum_pwa_dismissed', '1'); } catch (e) {}
    renderFeed();
  });

  if ('serviceWorker' in navigator && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('preview') !== '1') {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => undefined);
    }
  }

  loadUserPrefs();
  if (window.TEUM_SYNC && typeof window.TEUM_SYNC.syncPushReminders === 'function') {
    window.TEUM_SYNC.syncPushReminders(state.personalTasks, `${state.grade}-${state.classNum}`);
  }
  if (!isAdminPreview && window.TEUM_SYNC) {
    window.TEUM_SYNC.init({
      getSnapshot: collectSyncSnapshot,
      applySnapshot: applySyncSnapshot,
      onStatusChange: () => {
        if (state.tab === 'my' || state.tab === 'explore' || state.tab === 'forest' || state.tab === 'schedule') renderFeed();
      },
      onPublicUpdate: (overrides) => {
        applyPublicOverrides(overrides);
      },
      onClubsUpdate: (overrides) => {
        state.clubOverrides = overrides || {};
        if (state.tab === 'explore' && state.explore.subTab === 'clubs') renderFeed();
      }
    });
  }
  renderHeader();
  renderFeed();
  syncServerStateIfAvailable();

  const initialUrlParams = new URLSearchParams(window.location.search);
  const initialSharedParam = initialUrlParams.get('shared');
  if (initialSharedParam && /^[1-3]-([1-9]|10)$/.test(initialSharedParam)) {
    const [g, c] = initialSharedParam.split('-');
    state.grade = Number(g);
    state.classNum = Number(c);
    saveUserPrefs();
    renderHeader();
    state.schedule.sharedOpen = true;
    switchTab('schedule');
    try {
      initialUrlParams.delete('shared');
      const qs = initialUrlParams.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    } catch (e) {}
  }

  const initialClubParam = initialUrlParams.get('club');
  if (initialClubParam) {
    ensureClubsLoaded().then((ok) => {
      if (!ok || !window.TEUM_CLUBS) return;
      const cCtx = getClubsCtx();
      const mergedClubs = window.TEUM_CLUBS.mergeClubs(cCtx.baseClubs, cCtx.clubOverrides);
      const matchedClub = mergedClubs.find((c) => c.id === initialClubParam);
      if (matchedClub) {
        state.explore.subTab = 'clubs';
        switchTab('explore');
        window.TEUM_CLUBS.openClubDetailDrawer(matchedClub, cCtx);
      }
    });
  }
})();
