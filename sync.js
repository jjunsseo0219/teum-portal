(function () {
  'use strict';

  const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const ALLOWED_SET = new Set(ALPHABET.split(''));
  const SYNC_CODE_KEY = 'teum_sync_code_v1';
  const DEVICE_ID_KEY = 'teum_sync_device_v1';
  const LAST_SYNC_KEY = 'teum_sync_last_at_v1';
  const DIRTY_SYNC_KEY = 'teum_sync_dirty_v1';
  const ADMIN_HINT_KEY = 'teum_admin_hint_v1';
  const CLUB_HINT_KEY = 'teum_club_auth_hint_v1';
  const CHANNEL_NAME = 'teum-sync-v1';
  const SNAPSHOT_HASH_PREFIX = '#teum-snap=';
  const PUSH_DEBOUNCE_MS = 3000;
  const FILES_COLLECTION = 'teum_files';
  const PUSH_STATE_KEY = 'teum_push_state_v1';
  const CLASS_SCHEDULES_COLLECTION = 'teum_class_schedules';
  const AUDIT_LOGS_COLLECTION = 'teum_audit_logs';
  const CLASS_KEY_RE = /^[1-3]-([1-9]|10)$/;
  const CLASS_ITEM_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
  const AUDIT_ACTIONS = new Set(['share_create', 'share_delete', 'ban_device', 'unban_device', 'admin_post', 'admin_delete']);
  const MAX_FILE_BYTES = 4 * 1024 * 1024;
  const CHUNK_B64_SIZE = 720000;
  const MAX_CHUNKS = 8;
  const FILE_ID_RE = /^[a-z0-9][a-z0-9_-]{7,47}$/;
  const TEUM_FILE_REF_RE = /^teum-file:\/\/([a-z0-9][a-z0-9_-]{7,47})$/;
  const BLOCKED_FILE_EXT_RE = /\.(html?|xhtml|svg|m?js|cjs|exe|bat|cmd|ps1|sh|msi|vbs|scr)$/i;
  const ALLOWED_FILE_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/x-hwp',
    'application/haansofthwp',
    'application/vnd.hancom.hwp',
    'application/vnd.hancom.hwpx',
    'application/hwp+zip',
    'application/zip',
    'application/x-zip-compressed',
    'text/plain',
    'text/csv',
    'application/octet-stream'
  ]);
  const EXT_MIME_MAP = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    hwp: 'application/x-hwp',
    hwpx: 'application/vnd.hancom.hwpx',
    zip: 'application/zip',
    txt: 'text/plain',
    csv: 'text/csv'
  };
  const fileCache = new Map();
  const pendingFileLoads = new Map();

  let callbacks = {
    getSnapshot: () => ({}),
    applySnapshot: () => {},
    onStatusChange: () => {},
    onPublicUpdate: () => {},
    onClubsUpdate: () => {}
  };

  let deviceId = '';
  let activeCode = '';
  let lastSyncedAt = 0;
  let lastAppliedRemoteAt = 0;
  let statusState = 'idle'; // idle | connecting | connected | syncing | error
  let statusMode = 'local-only'; // cloud | local-only
  let statusMessage = '';
  let isApplyingRemote = false;
  let pushTimer = null;
  let unsubscribeRemote = null;
  let unsubscribePublic = null;
  let unsubscribeClubs = null;
  let unsubscribeClassSchedule = null;
  let subscribedClassKey = '';
  let subscribingClassKey = '';
  let classScheduleCallback = null;
  let sharedClassItems = [];
  let unsubscribeAuditLogs = null;
  let auditLogCallback = null;
  let auditLogItems = [];
  let channel = null;
  let firebaseApp = null;
  let firestoreCtx = null;
  let authCtx = null;
  let adminActive = false;
  let activeClubId = '';
  let clubOverrides = {};
  let authListenerBound = false;
  let publicOverrides = {
    posts: [],
    deletedPostIds: [],
    forest: [],
    deletedForestIds: [],
    clubs: [],
    deletedClubIds: [],
    bannedDeviceIds: [],
    updatedAt: 0
  };
  let qrFactoryPromise = null;

  function loadDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (id && id.length >= 8) return id;
      const bytes = new Uint8Array(8);
      (window.crypto || window.msCrypto).getRandomValues(bytes);
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(DEVICE_ID_KEY, id);
      return id;
    } catch (e) {
      return `dev-${Math.random().toString(36).slice(2, 10)}`;
    }
  }

  function loadLastSyncAt() {
    try {
      const v = Number(localStorage.getItem(LAST_SYNC_KEY) || '0');
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch (e) {
      return 0;
    }
  }

  function saveLastSyncAt(ts) {
    lastSyncedAt = Number(ts) || Date.now();
    try {
      localStorage.setItem(LAST_SYNC_KEY, String(lastSyncedAt));
    } catch (e) {
      console.warn('[Teum Sync] saveLastSyncAt failed:', e);
    }
  }

  function isLocalDirty() {
    try {
      return localStorage.getItem(DIRTY_SYNC_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function setLocalDirty(dirty) {
    try {
      if (dirty) localStorage.setItem(DIRTY_SYNC_KEY, '1');
      else localStorage.removeItem(DIRTY_SYNC_KEY);
    } catch (e) {}
  }

  function generateCode() {
    const bytes = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 12; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let raw = '';
    for (let i = 0; i < 12; i++) {
      raw += ALPHABET[bytes[i] % ALPHABET.length];
    }
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  }

  function normalizeCode(raw) {
    const cleaned = String(raw || '')
      .toUpperCase()
      .replace(/[\s-]+/g, '')
      .replace(/0/g, 'O')
      .replace(/1/g, 'I');
    if (cleaned.length !== 12 && cleaned.length !== 8) return null;
    for (let i = 0; i < cleaned.length; i++) {
      if (!ALLOWED_SET.has(cleaned[i])) return null;
    }
    if (cleaned.length === 8) {
      return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
    }
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}-${cleaned.slice(8, 12)}`;
  }

  async function sha256Hex(str) {
    try {
      if (window.crypto && window.crypto.subtle && window.TextEncoder) {
        const data = new TextEncoder().encode(str);
        const buf = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    // Fallback deterministic 64-hex digest for insecure origins without crypto.subtle
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    let out = '';
    for (let round = 0; round < 8; round++) {
      let a = h1 ^ (round * 0x27d4eb2d);
      let b = h2 ^ (round * 0x165667b1);
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193) >>> 0;
        b = Math.imul(b ^ (c + round), 0x85ebca6b) >>> 0;
      }
      out += a.toString(16).padStart(8, '0');
      h1 = a;
      h2 = b;
    }
    return out;
  }

  function getFirebaseConfig() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    const fb = cfg.firebase && typeof cfg.firebase === 'object' ? cfg.firebase : {};
    return fb;
  }

  function isCloudConfigured() {
    const fb = getFirebaseConfig();
    return Boolean(
      String(fb.projectId || '').trim() &&
      String(fb.apiKey || '').trim()
    );
  }

  function getCollectionName() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return String(cfg.collection || 'teum_sync').trim() || 'teum_sync';
  }

  function getPublicCollectionName() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return String(cfg.publicCollection || 'teum_public').trim() || 'teum_public';
  }

  function getPublicDocId() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return String(cfg.publicDocId || 'portal').trim() || 'portal';
  }

  function getPushConfig() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return {
      collection: String(cfg.pushCollection || 'teum_push_tokens').trim() || 'teum_push_tokens',
      vapidKey: String(cfg.vapidKey || '').trim()
    };
  }

  function getAdminEmail() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return String(cfg.adminEmail || 'admin@teum.seojeon').trim() || 'admin@teum.seojeon';
  }

  function getAdminPrefix() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return String(cfg.adminPrefix || 'TEUM-ADMIN-').toUpperCase();
  }

  function normalizeAdminCode(raw) {
    const cleaned = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    const prefix = getAdminPrefix();
    if (!cleaned.startsWith(prefix)) return null;
    if (cleaned.length < prefix.length + 6) return null;
    return cleaned;
  }

  async function ensureFirebaseApp() {
    if (firebaseApp) return firebaseApp;
    const fb = getFirebaseConfig();
    const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js');
    const existing = getApps();
    firebaseApp = existing.length ? existing[0] : initializeApp(fb);
    return firebaseApp;
  }

  async function ensureFirestore() {
    if (firestoreCtx) return firestoreCtx;
    const [app, fs] = await Promise.all([
      ensureFirebaseApp(),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
    ]);
    const db = fs.getFirestore(app);
    firestoreCtx = { db, fs };
    return firestoreCtx;
  }

  let messagingCtx = null;
  async function ensureMessaging() {
    if (messagingCtx) return messagingCtx;
    const [app, fm] = await Promise.all([
      ensureFirebaseApp(),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js')
    ]);
    const messaging = fm.getMessaging(app);
    messagingCtx = { messaging, fm };
    return messagingCtx;
  }

  function loadPushLocalState() {
    try {
      const raw = localStorage.getItem(PUSH_STATE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        enabled: Boolean(parsed.enabled),
        token: String(parsed.token || ''),
        classKey: String(parsed.classKey || ''),
        reminderSig: String(parsed.reminderSig || '')
      };
    } catch (e) {
      return { enabled: false, token: '', classKey: '', reminderSig: '' };
    }
  }

  function savePushLocalState(next) {
    try {
      localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({
        enabled: Boolean(next?.enabled),
        token: String(next?.token || ''),
        classKey: String(next?.classKey || ''),
        reminderSig: String(next?.reminderSig || '')
      }));
    } catch (e) {}
  }

  function isPushSupported() {
    return Boolean(
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window
    );
  }

  function getPushState() {
    const local = loadPushLocalState();
    const { vapidKey } = getPushConfig();
    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone = Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator?.standalone === true
    );
    return {
      supported: isPushSupported(),
      configured: Boolean(isCloudConfigured() && vapidKey),
      permission: typeof Notification !== 'undefined' ? Notification.permission : 'denied',
      enabled: Boolean(local.enabled && local.token),
      classKey: local.classKey,
      needsPwaInstall: isIos && !isStandalone
    };
  }

  let pushReminderTimer = null;
  let pendingPushReminder = null;
  let lastPushReminderSig = loadPushLocalState().reminderSig || '';

  function sanitizePushReminders(tasks) {
    if (!Array.isArray(tasks)) return [];
    const out = [];
    for (const t of tasks) {
      if (!t || t.done || t.archived) continue;
      const dueDate = String(t.dueDate || '').trim();
      const title = String(t.title || '').trim().slice(0, 80);
      if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) continue;
      out.push({ title, dueDate });
    }
    out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return out.slice(0, 40);
  }

  async function enablePushNotifications(classKey, tasks) {
    if (!isValidClassKey(classKey)) return { ok: false, error: '유효한 학년·반이 아닙니다.' };
    if (!isPushSupported()) return { ok: false, error: '이 브라우저는 웹 푸시 알림을 지원하지 않습니다.' };
    if (!isCloudConfigured()) return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
    const { collection, vapidKey } = getPushConfig();
    if (!vapidKey) return { ok: false, error: 'Firebase 웹 푸시 인증서 키(vapidKey)를 sync-config.js에 입력해 주세요.' };

    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }
    if (perm !== 'granted') {
      return { ok: false, error: '브라우저 알림 권한이 허용되지 않았습니다.' };
    }

    try {
      const swReg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      const readyReg = await navigator.serviceWorker.ready;
      const [{ messaging, fm }, { db, fs }] = await Promise.all([ensureMessaging(), ensureFirestore()]);
      const token = await fm.getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: readyReg || swReg
      });
      if (!token) return { ok: false, error: '알림 토큰을 발급받지 못했습니다.' };

      const tokenId = await sha256Hex(token);
      if (!deviceId) deviceId = loadDeviceId();
      const reminders = sanitizePushReminders(tasks);
      await fs.setDoc(fs.doc(db, collection, tokenId), {
        token,
        classKey,
        deviceId: String(deviceId).slice(0, 64),
        enabled: true,
        reminders,
        updatedAt: Date.now(),
        version: 1
      });
      lastPushReminderSig = `${classKey}|${JSON.stringify(reminders)}`;
      savePushLocalState({ enabled: true, token, classKey, reminderSig: lastPushReminderSig });
      return { ok: true, classKey };
    } catch (e) {
      return { ok: false, error: (e && e.message) || '푸시 알림 등록에 실패했습니다.' };
    }
  }

  async function disablePushNotifications() {
    if (pushReminderTimer) {
      clearTimeout(pushReminderTimer);
      pushReminderTimer = null;
    }
    pendingPushReminder = null;
    lastPushReminderSig = '';
    const local = loadPushLocalState();
    savePushLocalState({ enabled: false, token: local.token, classKey: local.classKey, reminderSig: '' });
    if (local.token && isCloudConfigured()) {
      try {
        const { collection } = getPushConfig();
        const { db, fs } = await ensureFirestore();
        const tokenId = await sha256Hex(local.token);
        await fs.deleteDoc(fs.doc(db, collection, tokenId));
      } catch (e) {}
    }
    return { ok: true };
  }

  async function flushPushRemindersNow() {
    if (pushReminderTimer) {
      clearTimeout(pushReminderTimer);
      pushReminderTimer = null;
    }
    const job = pendingPushReminder;
    pendingPushReminder = null;
    if (!job) return;
    const latest = loadPushLocalState();
    if (!latest.enabled || !latest.token) return;
    try {
      const { collection } = getPushConfig();
      const { db, fs } = await ensureFirestore();
      const tokenId = await sha256Hex(latest.token);
      if (!deviceId) deviceId = loadDeviceId();
      await fs.setDoc(fs.doc(db, collection, tokenId), {
        token: latest.token,
        classKey: job.nextClass,
        deviceId: String(deviceId).slice(0, 64),
        enabled: true,
        reminders: job.reminders,
        updatedAt: Date.now(),
        version: 1
      });
      lastPushReminderSig = job.sig;
      savePushLocalState({ enabled: true, token: latest.token, classKey: job.nextClass, reminderSig: job.sig });
    } catch (e) {}
  }

  function syncPushReminders(tasks, classKey) {
    if (!isCloudConfigured()) return;
    const local = loadPushLocalState();
    if (!local.enabled || !local.token) return;
    const nextClass = isValidClassKey(classKey) ? classKey : (isValidClassKey(local.classKey) ? local.classKey : '1-1');
    const reminders = sanitizePushReminders(tasks);
    const sig = `${nextClass}|${JSON.stringify(reminders)}`;
    if (sig === lastPushReminderSig) return;
    pendingPushReminder = { nextClass, reminders, sig };
    if (pushReminderTimer) clearTimeout(pushReminderTimer);
    pushReminderTimer = setTimeout(flushPushRemindersNow, 15000);
  }

  async function syncPushClassKey(classKey) {
    if (!isValidClassKey(classKey) || !isCloudConfigured()) return;
    const local = loadPushLocalState();
    if (!local.enabled || !local.token || local.classKey === classKey) return;
    try {
      const { collection } = getPushConfig();
      const { db, fs } = await ensureFirestore();
      const tokenId = await sha256Hex(local.token);
      if (!deviceId) deviceId = loadDeviceId();
      await fs.setDoc(fs.doc(db, collection, tokenId), {
        token: local.token,
        classKey,
        deviceId: String(deviceId).slice(0, 64),
        enabled: true,
        updatedAt: Date.now(),
        version: 1
      }, { merge: true });
      savePushLocalState({ enabled: true, token: local.token, classKey });
    } catch (e) {}
  }

  async function ensureAuth() {
    if (authCtx) return authCtx;
    const [app, fa] = await Promise.all([
      ensureFirebaseApp(),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js')
    ]);
    const auth = fa.getAuth(app);
    authCtx = { auth, fa };
    return authCtx;
  }

  function emitStatus() {
    try {
      callbacks.onStatusChange(getStatus());
    } catch (e) {
      console.warn('[Teum Sync] emitStatus failed:', e);
    }
  }

  function setStatus(nextState, nextMsg) {
    statusState = nextState;
    statusMode = isCloudConfigured() ? 'cloud' : 'local-only';
    statusMessage = nextMsg || '';
    emitStatus();
  }

  function getStatus() {
    return {
      code: activeCode,
      state: statusState,
      mode: isCloudConfigured() ? 'cloud' : 'local-only',
      cloudConfigured: isCloudConfigured(),
      adminActive,
      activeClubId,
      lastSyncedAt,
      message: statusMessage,
      deviceId
    };
  }

  function isValidClubId(clubId) {
    return typeof clubId === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(clubId);
  }

  function isValidClassKey(classKey) {
    return typeof classKey === 'string' && CLASS_KEY_RE.test(classKey);
  }

  const SHARED_LINK_RE = /(https?:\/\/|www\.|open\.kakao\.com|discord\.gg|t\.me\/|instagram\.com|카톡\s*아이디|오픈채팅|@[a-z0-9_.]{3,})/i;
  const SHARED_PROFANITY_RE = /(씨발|시발|ㅅㅂ|병신|ㅂㅅ|개새끼|새끼|존나|ㅈㄴ|미친놈|미친년|지랄|ㅈㄹ|꺼져|닥쳐|느금|애미|창녀|보지|자지|섹스)/i;
  const SHARED_SPACED_PROFANITY_RE = /(?:^|\s)(?:씨\s+발|시\s+발|ㅅ\s+ㅂ|병\s+신|ㅂ\s+ㅅ|개\s+새\s*끼|존\s+나|ㅈ\s+ㄴ|미\s+친\s*놈|미\s+친\s*년|지\s+랄|ㅈ\s+ㄹ)(?=\s|$)/i;

  function validateSharedScheduleText(title, memo) {
    const combined = `${title || ''}\n${memo || ''}`;
    if (SHARED_LINK_RE.test(combined)) {
      throw new Error('외부 링크·SNS·연락처 안내는 공유 일정에 올릴 수 없습니다.');
    }
    const normalizedTokens = combined
      .split(/\s+/)
      .map((tok) => tok.replace(/[0-9!@#$%^&*()_+\-=[\]{};:'"\\|,.<>/?~`·]+/g, ''))
      .filter(Boolean)
      .join(' ');
    if (SHARED_PROFANITY_RE.test(combined) || SHARED_PROFANITY_RE.test(normalizedTokens) || SHARED_SPACED_PROFANITY_RE.test(normalizedTokens)) {
      throw new Error('부적절한 표현이 포함되어 공유할 수 없습니다.');
    }
  }

  function isDeviceBanned(targetId) {
    const id = String(targetId || deviceId || loadDeviceId()).trim();
    if (!id) return false;
    const list = Array.isArray(publicOverrides.bannedDeviceIds) ? publicOverrides.bannedDeviceIds : [];
    return list.includes(id);
  }

  function sortSharedScheduleItems(list) {
    return [...list].sort((a, b) => {
      const da = a.dueDate || '9999-99-99';
      const db = b.dueDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return Number(b.createdAt || 0) - Number(a.createdAt || 0);
    });
  }

  async function subscribeClassSchedule(classKey, onUpdate) {
    classScheduleCallback = typeof onUpdate === 'function' ? onUpdate : null;
    if (!isCloudConfigured() || !isValidClassKey(classKey)) {
      return () => {};
    }
    if ((unsubscribeClassSchedule && subscribedClassKey === classKey) || subscribingClassKey === classKey) {
      return unsubscribeClassSchedule || (() => {});
    }
    if (unsubscribeClassSchedule) {
      try { unsubscribeClassSchedule(); } catch (e) {}
      unsubscribeClassSchedule = null;
    }
    subscribedClassKey = classKey;
    subscribingClassKey = classKey;
    sharedClassItems = [];
    try {
      const { db, fs } = await ensureFirestore();
      if (subscribingClassKey !== classKey) return () => {};
      const colRef = fs.collection(db, CLASS_SCHEDULES_COLLECTION, classKey, 'items');
      const q = fs.query(colRef, fs.limit(100));
      unsubscribeClassSchedule = fs.onSnapshot(
        q,
        (snap) => {
          const rows = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d && typeof d === 'object') rows.push(d);
          });
          sharedClassItems = sortSharedScheduleItems(rows);
          if (typeof classScheduleCallback === 'function') {
            try { classScheduleCallback(sharedClassItems, classKey); } catch (e) {}
          }
        },
        (err) => {
          console.warn('[Teum Sync] class schedule snapshot error:', err);
        }
      );
      return unsubscribeClassSchedule;
    } catch (e) {
      console.warn('[Teum Sync] subscribeClassSchedule failed:', e);
      return () => {};
    } finally {
      if (subscribingClassKey === classKey) subscribingClassKey = '';
    }
  }

  async function publishClassScheduleItem(classKey, task) {
    if (!isCloudConfigured()) throw new Error('클라우드 동기화 설정이 없습니다.');
    if (!isValidClassKey(classKey)) throw new Error('유효한 학년·반이 아닙니다.');
    const title = String(task?.title || '').trim().slice(0, 120);
    if (!title) throw new Error('일정 제목이 필요합니다.');
    if (!deviceId) deviceId = loadDeviceId();
    if (isDeviceBanned(deviceId)) throw new Error('관리자에 의해 공유가 제한된 기기입니다.');
    const memo = String(task?.memo || '').trim().slice(0, 300);
    validateSharedScheduleText(title, memo);
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(task?.dueDate || '')) ? String(task.dueDate) : '';
    if (subscribedClassKey === classKey && sharedClassItems.some((it) => String(it.title || '').trim() === title && String(it.dueDate || '') === dueDate)) {
      throw new Error('이미 우리 반 공유 일정에 같은 항목이 있습니다.');
    }
    const itemId = `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const payload = {
      id: itemId,
      classKey,
      title,
      subject: String(task?.subject || '').trim().slice(0, 40),
      category: ['수행', '시험'].includes(task?.category) ? task.category : '수행',
      dueDate,
      memo,
      priority: ['high', 'medium', 'low'].includes(task?.priority) ? task.priority : 'medium',
      deviceId: String(deviceId).slice(0, 64),
      createdAt: Date.now(),
      version: 1
    };
    const { db, fs } = await ensureFirestore();
    const docRef = fs.doc(db, CLASS_SCHEDULES_COLLECTION, classKey, 'items', itemId);
    await fs.setDoc(docRef, payload);
    logAuditEvent({
      action: 'share_create',
      classKey,
      targetTitle: title,
      actor: `기기 #${String(deviceId).slice(0, 4)}`,
      deviceId: String(deviceId)
    });
    return payload;
  }

  async function deleteClassScheduleItem(classKey, itemId, targetTitle) {
    if (!isCloudConfigured()) throw new Error('클라우드 동기화 설정이 없습니다.');
    if (!isValidClassKey(classKey) || !CLASS_ITEM_ID_RE.test(String(itemId || ''))) {
      throw new Error('삭제할 수 없는 항목입니다.');
    }
    const { db, fs } = await ensureFirestore();
    const docRef = fs.doc(db, CLASS_SCHEDULES_COLLECTION, classKey, 'items', itemId);
    await fs.deleteDoc(docRef);
    const dev = deviceId || loadDeviceId();
    logAuditEvent({
      action: 'share_delete',
      classKey,
      targetTitle: String(targetTitle || itemId).slice(0, 120),
      actor: adminActive ? '관리자' : `기기 #${String(dev).slice(0, 4)}`,
      deviceId: String(dev)
    });
  }

  async function logAuditEvent(opts) {
    if (!isCloudConfigured()) return;
    const o = opts && typeof opts === 'object' ? opts : {};
    const action = String(o.action || '').trim();
    if (!AUDIT_ACTIONS.has(action)) return;
    const classKey = isValidClassKey(o.classKey) ? o.classKey : '';
    const logId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const payload = {
      id: logId,
      action,
      classKey,
      targetTitle: String(o.targetTitle || '').trim().slice(0, 120),
      actor: (String(o.actor || '').trim() || '시스템').slice(0, 64),
      deviceId: String(o.deviceId || '').trim().slice(0, 64),
      createdAt: Date.now(),
      version: 1
    };
    try {
      const { db, fs } = await ensureFirestore();
      await fs.setDoc(fs.doc(db, AUDIT_LOGS_COLLECTION, logId), payload);
    } catch (e) {
      console.warn('[Teum Sync] logAuditEvent failed:', e);
    }
  }

  async function subscribeAuditLogs(onUpdate) {
    auditLogCallback = typeof onUpdate === 'function' ? onUpdate : null;
    if (!isCloudConfigured()) return () => {};
    if (unsubscribeAuditLogs) return unsubscribeAuditLogs;
    try {
      const { db, fs } = await ensureFirestore();
      const q = fs.query(
        fs.collection(db, AUDIT_LOGS_COLLECTION),
        fs.orderBy('createdAt', 'desc'),
        fs.limit(100)
      );
      unsubscribeAuditLogs = fs.onSnapshot(
        q,
        (snap) => {
          const rows = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d && typeof d === 'object') rows.push(d);
          });
          auditLogItems = rows;
          if (typeof auditLogCallback === 'function') {
            try { auditLogCallback(auditLogItems); } catch (e) {}
          }
        },
        (err) => {
          console.warn('[Teum Sync] audit logs snapshot error:', err);
        }
      );
      return unsubscribeAuditLogs;
    } catch (e) {
      console.warn('[Teum Sync] subscribeAuditLogs failed:', e);
      return () => {};
    }
  }

  async function fetchAllClassSchedules() {
    if (!isCloudConfigured()) return [];
    const { db, fs } = await ensureFirestore();
    const keys = [];
    for (let g = 1; g <= 3; g++) {
      for (let c = 1; c <= 10; c++) keys.push(`${g}-${c}`);
    }
    const results = await Promise.all(
      keys.map(async (k) => {
        try {
          const q = fs.query(fs.collection(db, CLASS_SCHEDULES_COLLECTION, k, 'items'), fs.limit(100));
          const snap = await fs.getDocs(q);
          const list = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d && typeof d === 'object') list.push({ ...d, classKey: k });
          });
          return list;
        } catch (e) {
          return [];
        }
      })
    );
    return results.flat().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }

  function getClassScheduleShareUrl(classKey) {
    return `${window.location.origin}${window.location.pathname}?shared=${encodeURIComponent(classKey)}`;
  }

  function getClubsCollectionName() {
    const cfg = window.TEUM_SYNC_CONFIG || {};
    return String(cfg.clubsCollection || 'teum_clubs').trim() || 'teum_clubs';
  }

  function getClubEmail(clubId) {
    return `club.${clubId}@teum.seojeon`;
  }

  function normalizePublicDoc(data) {
    const d = data && typeof data === 'object' ? data : {};
    return {
      posts: Array.isArray(d.posts) ? d.posts : [],
      deletedPostIds: Array.isArray(d.deletedPostIds) ? d.deletedPostIds : [],
      forest: Array.isArray(d.forest) ? d.forest : [],
      deletedForestIds: Array.isArray(d.deletedForestIds) ? d.deletedForestIds : [],
      clubs: Array.isArray(d.clubs) ? d.clubs : [],
      deletedClubIds: Array.isArray(d.deletedClubIds) ? d.deletedClubIds : [],
      bannedDeviceIds: Array.isArray(d.bannedDeviceIds) ? d.bannedDeviceIds : [],
      updatedAt: Number(d.updatedAt || 0)
    };
  }

  async function subscribePublicPortal() {
    if (!isCloudConfigured() || unsubscribePublic) return;
    try {
      const { db, fs } = await ensureFirestore();
      const docRef = fs.doc(db, getPublicCollectionName(), getPublicDocId());
      unsubscribePublic = fs.onSnapshot(
        docRef,
        (docSnap) => {
          publicOverrides = docSnap.exists()
            ? normalizePublicDoc(docSnap.data())
            : normalizePublicDoc(null);
          try {
            callbacks.onPublicUpdate(publicOverrides);
          } catch (e) {
            console.warn('[Teum Sync] onPublicUpdate callback error:', e);
          }
        },
        (err) => {
          console.warn('[Teum Sync] public portal snapshot error:', err);
        }
      );
    } catch (e) {
      console.warn('[Teum Sync] subscribePublicPortal failed:', e);
    }
  }

  let subscribingClubs = false;
  async function subscribeClubs() {
    if (!isCloudConfigured() || unsubscribeClubs || subscribingClubs) return;
    subscribingClubs = true;
    try {
      const { db, fs } = await ensureFirestore();
      const colRef = fs.collection(db, getClubsCollectionName());
      const clubsQuery = fs.query(colRef, fs.limit(100));
      unsubscribeClubs = fs.onSnapshot(
        clubsQuery,
        (snap) => {
          const next = {};
          snap.forEach((docSnap) => {
            const data = docSnap.data();
            if (data && typeof data === 'object') {
              next[docSnap.id] = data;
            }
          });
          clubOverrides = next;
          try {
            callbacks.onClubsUpdate(clubOverrides);
          } catch (e) {
            console.warn('[Teum Sync] onClubsUpdate callback error:', e);
          }
        },
        (err) => {
          console.warn('[Teum Sync] clubs snapshot error:', err);
        }
      );
    } catch (e) {
      console.warn('[Teum Sync] subscribeClubs failed:', e);
    } finally {
      subscribingClubs = false;
    }
  }

  async function restoreAuthIfHinted() {
    if (!isCloudConfigured() || authListenerBound) return;
    let hinted = false;
    try {
      hinted = localStorage.getItem(ADMIN_HINT_KEY) === '1' || Boolean(localStorage.getItem(CLUB_HINT_KEY));
    } catch (e) {}
    if (!hinted) return;
    try {
      authListenerBound = true;
      const { auth, fa } = await ensureAuth();
      fa.onAuthStateChanged(auth, (user) => {
        const email = String(user && user.email ? user.email : '').trim().toLowerCase();
        const isAdminEmail = Boolean(user && email === getAdminEmail().toLowerCase());
        const clubMatch = !isAdminEmail && user ? email.match(/^club\.([a-z0-9-]+)@teum\.seojeon$/) : null;
        const nextClubId = clubMatch && isValidClubId(clubMatch[1]) ? clubMatch[1] : '';
        if (isAdminEmail !== adminActive || nextClubId !== activeClubId) {
          adminActive = isAdminEmail;
          activeClubId = nextClubId;
          if (!isAdminEmail) {
            try { localStorage.removeItem(ADMIN_HINT_KEY); } catch (e) {}
          }
          if (!nextClubId) {
            try { localStorage.removeItem(CLUB_HINT_KEY); } catch (e) {}
          }
          emitStatus();
        }
      });
    } catch (e) {
      authListenerBound = false;
    }
  }

  async function activateAdmin(raw) {
    const adminCode = normalizeAdminCode(raw);
    if (!adminCode) {
      return { ok: false, error: '관리자 코드 형식이 올바르지 않습니다.' };
    }
    if (!isCloudConfigured()) {
      return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
    }
    try {
      const { auth, fa } = await ensureAuth();
      await fa.signInWithEmailAndPassword(auth, getAdminEmail(), adminCode);
      adminActive = true;
      activeClubId = '';
      try {
        localStorage.setItem(ADMIN_HINT_KEY, '1');
        localStorage.removeItem(CLUB_HINT_KEY);
      } catch (e) {}
      emitStatus();
      return { ok: true, admin: true };
    } catch (err) {
      return { ok: false, error: '관리자 코드가 올바르지 않습니다.' };
    }
  }

  async function signOutAdmin() {
    adminActive = false;
    activeClubId = '';
    try {
      localStorage.removeItem(ADMIN_HINT_KEY);
      localStorage.removeItem(CLUB_HINT_KEY);
    } catch (e) {
      console.warn('[Teum Sync] remove admin hint failed:', e);
    }
    try {
      if (authCtx && authCtx.auth && authCtx.fa) {
        await authCtx.fa.signOut(authCtx.auth);
      } else if (isCloudConfigured()) {
        const { auth, fa } = await ensureAuth();
        await fa.signOut(auth);
      }
    } catch (e) {
      console.warn('[Teum Sync] signOutAdmin failed:', e);
    }
    emitStatus();
  }

  function isAdminActive() {
    return adminActive;
  }

  function getActiveClubId() {
    return activeClubId;
  }

  function getClubOverrides() {
    return clubOverrides;
  }

  function canEditClub(clubId) {
    return Boolean(isValidClubId(clubId) && (adminActive || activeClubId === clubId));
  }

  async function activateClub(clubId, rawCode) {
    if (!isValidClubId(clubId)) {
      return { ok: false, error: '올바른 동아리 식별자가 아닙니다.' };
    }
    const secret = String(rawCode || '').trim();
    if (secret.length < 6) {
      return { ok: false, error: '동아리 편집 코드는 6자 이상이어야 합니다.' };
    }
    if (!isCloudConfigured()) {
      return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
    }
    try {
      const { auth, fa } = await ensureAuth();
      await fa.signInWithEmailAndPassword(auth, getClubEmail(clubId), secret);
      activeClubId = clubId;
      adminActive = false;
      try {
        localStorage.setItem(CLUB_HINT_KEY, clubId);
        localStorage.removeItem(ADMIN_HINT_KEY);
      } catch (e) {}
      emitStatus();
      return { ok: true, clubId };
    } catch (err) {
      return { ok: false, error: '동아리 편집 코드가 올바르지 않습니다.' };
    }
  }

  async function signOutClub() {
    activeClubId = '';
    try {
      localStorage.removeItem(CLUB_HINT_KEY);
    } catch (e) {
      console.warn('[Teum Sync] remove club hint failed:', e);
    }
    try {
      if (authCtx && authCtx.auth && authCtx.fa) {
        await authCtx.fa.signOut(authCtx.auth);
      } else if (isCloudConfigured()) {
        const { auth, fa } = await ensureAuth();
        await fa.signOut(auth);
      }
    } catch (e) {
      console.warn('[Teum Sync] signOutClub failed:', e);
    }
    emitStatus();
  }

  function sanitizeClubSavePayload(clubId, raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const validHex = /^#[0-9a-fA-F]{6}$/.test(String(d.accentColor || '').trim())
      ? String(d.accentColor).trim()
      : '#007AFF';
    const allowedBanner = ['mesh', 'solid', 'glass', 'image'];
    const allowedRecruit = ['open', 'always', 'closed', 'preparing'];
    const cleanUrl = (u) => {
      const s = String(u || '').trim();
      if (/^https:\/\/.{1,392}$/.test(s)) return s;
      if (TEUM_FILE_REF_RE.test(s)) return s;
      return '';
    };
    return {
      id: clubId,
      name: String(d.name || '').trim().slice(0, 40),
      tagline: String(d.tagline || '').trim().slice(0, 100),
      accentColor: validHex,
      bannerStyle: allowedBanner.includes(d.bannerStyle) ? d.bannerStyle : 'mesh',
      bannerImageUrl: cleanUrl(d.bannerImageUrl),
      logoEmoji: String(d.logoEmoji || '').trim().slice(0, 12),
      logoImageUrl: cleanUrl(d.logoImageUrl),
      recruitStatus: allowedRecruit.includes(d.recruitStatus) ? d.recruitStatus : 'preparing',
      recruitNote: String(d.recruitNote || '').trim().slice(0, 200),
      schedule: String(d.schedule || '').trim().slice(0, 100),
      tags: Array.isArray(d.tags) ? d.tags.map((t) => String(t || '').trim().slice(0, 24)).filter(Boolean).slice(0, 8) : [],
      stats: Array.isArray(d.stats)
        ? d.stats
            .filter((s) => s && (s.label || s.value))
            .map((s) => ({
              label: String(s.label || '').trim().slice(0, 24),
              value: String(s.value || '').trim().slice(0, 24)
            }))
            .slice(0, 4)
        : [],
      blocks: Array.isArray(d.blocks) ? d.blocks.slice(0, 15) : [],
      updatedAt: Date.now(),
      version: 1
    };
  }

  async function saveClubProfile(clubId, payload) {
    if (!canEditClub(clubId)) {
      return { ok: false, error: '해당 동아리의 편집 권한이 필요합니다.' };
    }
    if (!isCloudConfigured()) {
      return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
    }
    try {
      const { db, fs } = await ensureFirestore();
      const docRef = fs.doc(db, getClubsCollectionName(), clubId);
      const clean = sanitizeClubSavePayload(clubId, payload);
      await fs.setDoc(docRef, clean);
      clubOverrides = { ...clubOverrides, [clubId]: clean };
      try {
        callbacks.onClubsUpdate(clubOverrides);
      } catch (e) {}
      return { ok: true, data: clean };
    } catch (err) {
      return { ok: false, error: (err && err.message) || '저장에 실패했습니다.' };
    }
  }

  async function banDeviceId(targetDeviceId) {
    const id = String(targetDeviceId || '').trim();
    if (!id) return { ok: false, error: '기기 ID가 없습니다.' };
    const prev = Array.isArray(publicOverrides.bannedDeviceIds) ? publicOverrides.bannedDeviceIds : [];
    if (prev.includes(id)) return { ok: true, data: publicOverrides };
    const res = await savePublicOverrides({ bannedDeviceIds: [...prev, id].slice(-300) });
    if (res && res.ok) {
      logAuditEvent({ action: 'ban_device', targetTitle: `기기 #${id.slice(0, 4)}`, actor: '관리자', deviceId: id });
    }
    return res;
  }

  async function unbanDeviceId(targetDeviceId) {
    const id = String(targetDeviceId || '').trim();
    const prev = Array.isArray(publicOverrides.bannedDeviceIds) ? publicOverrides.bannedDeviceIds : [];
    const res = await savePublicOverrides({ bannedDeviceIds: prev.filter((x) => x !== id) });
    if (res && res.ok) {
      logAuditEvent({ action: 'unban_device', targetTitle: `기기 #${id.slice(0, 4)}`, actor: '관리자', deviceId: id });
    }
    return res;
  }

  function getClubShareUrl(clubId) {
    return `${getBaseUrl()}?club=${encodeURIComponent(String(clubId || ''))}`;
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${n} B`;
  }

  function parseFileRef(ref) {
    const m = TEUM_FILE_REF_RE.exec(String(ref || '').trim());
    return m ? m[1] : '';
  }

  function resolveUploadMime(file) {
    const name = String((file && file.name) || 'file').trim();
    if (BLOCKED_FILE_EXT_RE.test(name)) {
      return { error: '보안상 HTML, SVG, 스크립트, 실행 파일은 업로드할 수 없습니다.' };
    }
    const rawType = String((file && file.type) || '').toLowerCase().trim();
    if (rawType === 'image/svg+xml' || rawType === 'text/html' || rawType.includes('javascript')) {
      return { error: '보안상 허용되지 않는 파일 형식입니다.' };
    }
    if (ALLOWED_FILE_MIMES.has(rawType)) {
      return { mimeType: rawType };
    }
    const dotIdx = name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
    if (ext && EXT_MIME_MAP[ext]) {
      return { mimeType: EXT_MIME_MAP[ext] };
    }
    return { mimeType: 'application/octet-stream' };
  }

  function compressImageToBlob(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      const targetMaxW = Number(maxWidth) || 1080;
      const targetQuality = Number(quality) || 0.78;
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
        img.onload = () => {
          const scale = img.width > targetMaxW ? targetMaxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx2d = canvas.getContext('2d');
          ctx2d.drawImage(img, 0, 0, w, h);
          const tryType = (mime, fallbackDone) => {
            if (typeof canvas.toBlob === 'function') {
              canvas.toBlob((blob) => {
                if (blob) {
                  resolve({ blob, mimeType: blob.type || mime });
                } else if (!fallbackDone && mime !== 'image/jpeg') {
                  tryType('image/jpeg', true);
                } else {
                  reject(new Error('이미지 변환에 실패했습니다.'));
                }
              }, mime, targetQuality);
            } else {
              const dataUrl = canvas.toDataURL(mime, targetQuality);
              const outMime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
              const b64 = dataUrl.split(',')[1] || '';
              resolve({ blob: base64ToBlob(b64, outMime), mimeType: outMime });
            }
          };
          tryType('image/webp', false);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('파일 인코딩에 실패했습니다.'));
      reader.onload = () => {
        const raw = String(reader.result || '');
        const comma = raw.indexOf(',');
        resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
      };
      reader.readAsDataURL(blob);
    });
  }

  function base64ToBlob(b64, mimeType) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const sliceSize = 32768;
    const byteArrays = [];
    for (let offset = 0; offset < clean.length; offset += sliceSize) {
      const chunk = clean.slice(offset, offset + sliceSize);
      const bin = atob(chunk);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      byteArrays.push(bytes);
    }
    return new Blob(byteArrays, { type: mimeType || 'application/octet-stream' });
  }

  function generateFileId() {
    const bytes = new Uint8Array(4);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 4; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const rnd = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `f-${Date.now().toString(36)}-${rnd}`.toLowerCase().slice(0, 48);
  }

  async function uploadFile(file, opts) {
    const cfg = opts || {};
    const scope = cfg.scope === 'club' ? 'club' : 'portal';
    const clubId = scope === 'club' ? String(cfg.clubId || '').trim() : '';
    if (!isCloudConfigured()) {
      return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
    }
    if (scope === 'portal' && !adminActive) {
      return { ok: false, error: '관리자 인증이 필요합니다.' };
    }
    if (scope === 'club' && (!isValidClubId(clubId) || !canEditClub(clubId))) {
      return { ok: false, error: '해당 동아리 편집 권한이 필요합니다.' };
    }
    if (!file) {
      return { ok: false, error: '선택된 파일이 없습니다.' };
    }

    const mimeCheck = resolveUploadMime(file);
    if (mimeCheck.error) {
      return { ok: false, error: mimeCheck.error };
    }
    let mimeType = mimeCheck.mimeType;
    let uploadName = String(file.name || 'file').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 160) || 'file';
    let targetBlob = file;

    const shouldCompress =
      mimeType.startsWith('image/') &&
      mimeType !== 'image/gif' &&
      (cfg.kind === 'image' || cfg.compress === true || (cfg.compress === 'auto' && file.size > 1500000));

    if (shouldCompress) {
      try {
        const compressed = await compressImageToBlob(file, cfg.maxWidth || (cfg.kind === 'image' ? 1080 : 1600), cfg.quality || 0.78);
        targetBlob = compressed.blob;
        mimeType = compressed.mimeType;
        const newExt = mimeType === 'image/webp' ? 'webp' : 'jpg';
        const dotIdx = uploadName.lastIndexOf('.');
        const baseName = dotIdx > 0 ? uploadName.slice(0, dotIdx) : uploadName;
        uploadName = `${baseName.slice(0, 148)}.${newExt}`;
      } catch (err) {
        return { ok: false, error: (err && err.message) || '이미지 압축에 실패했습니다.' };
      }
    }

    if (targetBlob.size <= 0) {
      return { ok: false, error: '빈 파일은 업로드할 수 없습니다.' };
    }
    if (targetBlob.size > MAX_FILE_BYTES) {
      return { ok: false, error: `파일 크기는 ${formatFileSize(MAX_FILE_BYTES)} 이하만 업로드할 수 있습니다.` };
    }

    try {
      const b64 = await blobToBase64(targetBlob);
      const chunks = [];
      for (let i = 0; i < b64.length; i += CHUNK_B64_SIZE) {
        chunks.push(b64.slice(i, i + CHUNK_B64_SIZE));
      }
      if (chunks.length === 0 || chunks.length > MAX_CHUNKS) {
        return { ok: false, error: '파일 용량이 저장 한도를 초과했습니다.' };
      }

      const { db, fs } = await ensureFirestore();
      const fileId = generateFileId();
      const docRef = fs.doc(db, FILES_COLLECTION, fileId);
      await fs.setDoc(docRef, {
        id: fileId,
        scope,
        ownerClubId: clubId,
        name: uploadName,
        mimeType,
        size: targetBlob.size,
        chunkCount: chunks.length,
        data: chunks.length === 1 ? chunks[0] : '',
        createdAt: Date.now(),
        version: 1
      });

      if (chunks.length > 1) {
        for (let i = 0; i < chunks.length; i++) {
          if (typeof cfg.onProgress === 'function') {
            cfg.onProgress(Math.round(((i + 0.5) / chunks.length) * 100));
          }
          const chunkRef = fs.doc(db, FILES_COLLECTION, fileId, 'chunks', String(i));
          await fs.setDoc(chunkRef, {
            index: i,
            data: chunks[i],
            version: 1
          });
        }
      }
      if (typeof cfg.onProgress === 'function') cfg.onProgress(100);

      const url = URL.createObjectURL(targetBlob);
      fileCache.set(fileId, {
        id: fileId,
        url,
        blob: targetBlob,
        name: uploadName,
        mimeType,
        size: targetBlob.size
      });

      return {
        ok: true,
        file: {
          id: fileId,
          name: uploadName,
          mimeType,
          size: targetBlob.size,
          ref: `teum-file://${fileId}`
        }
      };
    } catch (err) {
      return { ok: false, error: (err && err.message) || '파일 업로드에 실패했습니다.' };
    }
  }

  async function downloadFile(fileId) {
    const cleanId = String(fileId || '').trim();
    if (!FILE_ID_RE.test(cleanId)) {
      return { ok: false, error: '올바르지 않은 파일 ID입니다.' };
    }
    if (fileCache.has(cleanId)) {
      return { ok: true, ...fileCache.get(cleanId) };
    }
    if (pendingFileLoads.has(cleanId)) {
      return pendingFileLoads.get(cleanId);
    }

    const loader = (async () => {
      try {
        if (!isCloudConfigured()) {
          return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
        }
        const { db, fs } = await ensureFirestore();
        const docSnap = await fs.getDoc(fs.doc(db, FILES_COLLECTION, cleanId));
        if (!docSnap.exists()) {
          return { ok: false, error: '파일을 찾을 수 없습니다.' };
        }
        const meta = docSnap.data() || {};
        const chunkCount = Math.max(1, Number(meta.chunkCount) || 1);
        let b64 = '';
        if (chunkCount === 1) {
          b64 = String(meta.data || '');
        } else {
          const chunkSnaps = await Promise.all(
            Array.from({ length: chunkCount }, (_, i) =>
              fs.getDoc(fs.doc(db, FILES_COLLECTION, cleanId, 'chunks', String(i)))
            )
          );
          const parts = [];
          for (let i = 0; i < chunkSnaps.length; i++) {
            if (!chunkSnaps[i].exists()) {
              return { ok: false, error: '파일 조각이 누락되었습니다.' };
            }
            parts.push(String((chunkSnaps[i].data() || {}).data || ''));
          }
          b64 = parts.join('');
        }
        const blob = base64ToBlob(b64, meta.mimeType || 'application/octet-stream');
        const url = URL.createObjectURL(blob);
        const entry = {
          id: cleanId,
          url,
          blob,
          name: String(meta.name || 'file'),
          mimeType: String(meta.mimeType || 'application/octet-stream'),
          size: Number(meta.size) || blob.size
        };
        fileCache.set(cleanId, entry);
        return { ok: true, ...entry };
      } catch (err) {
        return { ok: false, error: (err && err.message) || '파일을 불러오지 못했습니다.' };
      } finally {
        pendingFileLoads.delete(cleanId);
      }
    })();

    pendingFileLoads.set(cleanId, loader);
    return loader;
  }

  async function triggerFileDownload(fileId, fallbackName) {
    const res = await downloadFile(fileId);
    if (!res || !res.ok || !res.url) return res || { ok: false, error: '다운로드에 실패했습니다.' };
    const a = document.createElement('a');
    a.href = res.url;
    a.download = res.name || fallbackName || 'download';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return { ok: true };
  }

  function bindImageRef(imgEl, ref, onError) {
    const trimmed = String(ref || '').trim();
    const fileId = parseFileRef(trimmed);
    if (!fileId) {
      if (trimmed) imgEl.src = trimmed;
      return;
    }
    if (fileCache.has(fileId)) {
      imgEl.src = fileCache.get(fileId).url;
      return;
    }
    downloadFile(fileId).then((res) => {
      if (res && res.ok && res.url) {
        imgEl.src = res.url;
      } else if (typeof onError === 'function') {
        onError();
      }
    });
  }

  function bindBackgroundRef(node, ref, prefixCss) {
    const trimmed = String(ref || '').trim();
    if (!trimmed) return;
    const applyBg = (url) => {
      const safe = String(url).replace(/"/g, '%22');
      node.style.backgroundImage = prefixCss ? `${prefixCss}, url("${safe}")` : `url("${safe}")`;
    };
    const fileId = parseFileRef(trimmed);
    if (!fileId) {
      applyBg(trimmed);
      return;
    }
    if (fileCache.has(fileId)) {
      applyBg(fileCache.get(fileId).url);
      return;
    }
    downloadFile(fileId).then((res) => {
      if (res && res.ok && res.url) applyBg(res.url);
    });
  }

  function getPublicOverrides() {
    return publicOverrides;
  }

  async function savePublicOverrides(next) {
    if (!adminActive) {
      return { ok: false, error: '관리자 권한이 필요합니다.' };
    }
    if (!isCloudConfigured()) {
      return { ok: false, error: '클라우드 연결이 설정되지 않았습니다.' };
    }
    try {
      const { db, fs } = await ensureFirestore();
      const docRef = fs.doc(db, getPublicCollectionName(), getPublicDocId());
      const clean = {
        posts: Array.isArray(next.posts) ? next.posts : (publicOverrides.posts || []),
        deletedPostIds: Array.isArray(next.deletedPostIds) ? next.deletedPostIds : (publicOverrides.deletedPostIds || []),
        forest: Array.isArray(next.forest) ? next.forest : (publicOverrides.forest || []),
        deletedForestIds: Array.isArray(next.deletedForestIds) ? next.deletedForestIds : (publicOverrides.deletedForestIds || []),
        clubs: Array.isArray(next.clubs) ? next.clubs : (publicOverrides.clubs || []),
        deletedClubIds: Array.isArray(next.deletedClubIds) ? next.deletedClubIds : (publicOverrides.deletedClubIds || []),
        bannedDeviceIds: Array.isArray(next.bannedDeviceIds) ? next.bannedDeviceIds : (publicOverrides.bannedDeviceIds || []),
        updatedAt: Date.now(),
        version: 1
      };
      await fs.setDoc(docRef, clean);
      publicOverrides = normalizePublicDoc(clean);
      try {
        callbacks.onPublicUpdate(publicOverrides);
      } catch (e) {}
      return { ok: true, data: publicOverrides };
    } catch (err) {
      return { ok: false, error: (err && err.message) || '저장에 실패했습니다.' };
    }
  }

  async function banDeviceId(targetDeviceId) {
    const id = String(targetDeviceId || '').trim();
    if (!id) return { ok: false, error: '기기 ID가 없습니다.' };
    const prev = Array.isArray(publicOverrides.bannedDeviceIds) ? publicOverrides.bannedDeviceIds : [];
    if (prev.includes(id)) return { ok: true, data: publicOverrides };
    const res = await savePublicOverrides({ bannedDeviceIds: [...prev, id].slice(-300) });
    if (res && res.ok) {
      logAuditEvent({ action: 'ban_device', targetTitle: `기기 #${id.slice(0, 4)}`, actor: '관리자', deviceId: id });
    }
    return res;
  }

  async function unbanDeviceId(targetDeviceId) {
    const id = String(targetDeviceId || '').trim();
    const prev = Array.isArray(publicOverrides.bannedDeviceIds) ? publicOverrides.bannedDeviceIds : [];
    const res = await savePublicOverrides({ bannedDeviceIds: prev.filter((x) => x !== id) });
    if (res && res.ok) {
      logAuditEvent({ action: 'unban_device', targetTitle: `기기 #${id.slice(0, 4)}`, actor: '관리자', deviceId: id });
    }
    return res;
  }

  function safeApplyRemote(payload, remoteTs) {
    if (!payload || typeof payload !== 'object') return;
    isApplyingRemote = true;
    try {
      callbacks.applySnapshot(payload);
      setLocalDirty(false);
      if (remoteTs) {
        lastAppliedRemoteAt = Math.max(lastAppliedRemoteAt, Number(remoteTs) || 0);
        saveLastSyncAt(remoteTs);
      } else {
        saveLastSyncAt(Date.now());
      }
    } finally {
      isApplyingRemote = false;
    }
  }

  function detachRemote() {
    if (pushTimer) {
      window.clearTimeout(pushTimer);
      pushTimer = null;
    }
    if (typeof unsubscribeRemote === 'function') {
      try { unsubscribeRemote(); } catch (e) {}
      unsubscribeRemote = null;
    }
  }

  async function pushToCloud(docRef, fs, payload) {
    const ts = Math.max(Date.now(), Number(lastSyncedAt || 0) + 1, Number(lastAppliedRemoteAt || 0) + 1);
    setStatus('syncing', '');
    await fs.setDoc(docRef, {
      payload,
      updatedAt: ts,
      deviceId,
      version: 1
    });
    setLocalDirty(false);
    saveLastSyncAt(ts);
    setStatus('connected', '');
  }

  async function attachRoom(code, opts) {
    const mode = (opts && opts.mode) || 'resume'; // create | join | resume
    detachRemote();

    activeCode = code;
    try {
      localStorage.setItem(SYNC_CODE_KEY, code);
    } catch (e) {}

    if (!isCloudConfigured()) {
      saveLastSyncAt(Date.now());
      setStatus('connected', '클라우드 키 미입력: 같은 기기 탭 동기화 · 설정 링크 모드');
      return { ok: true, mode: 'local-only', code };
    }

    setStatus('connecting', '클라우드 연결 중...');
    try {
      const [{ db, fs }, roomId] = await Promise.all([ensureFirestore(), sha256Hex(code)]);
      const docRef = fs.doc(db, getCollectionName(), roomId);
      const snap = await fs.getDoc(docRef);

      if (snap.exists()) {
        const data = snap.data() || {};
        const remoteAt = Number(data.updatedAt || 0);
        if (mode === 'join') {
          if (data.payload) safeApplyRemote(data.payload, remoteAt);
        } else if (mode === 'create') {
          await pushToCloud(docRef, fs, callbacks.getSnapshot());
        } else {
          // resume: never overwrite newer/unseen remote data with stale local state on page refresh
          if (remoteAt > lastSyncedAt) {
            lastAppliedRemoteAt = Math.max(lastAppliedRemoteAt, remoteAt);
          }
          if (data.payload && (remoteAt > lastSyncedAt || (!isLocalDirty() && remoteAt && remoteAt !== lastSyncedAt))) {
            safeApplyRemote(data.payload, remoteAt);
          } else if (isLocalDirty()) {
            await pushToCloud(docRef, fs, callbacks.getSnapshot());
          }
        }
      } else {
        await pushToCloud(docRef, fs, callbacks.getSnapshot());
      }

      unsubscribeRemote = fs.onSnapshot(
        docRef,
        (docSnap) => {
          if (!docSnap.exists()) return;
          const data = docSnap.data() || {};
          if (data.deviceId === deviceId) return;
          const remoteAt = Number(data.updatedAt || 0);
          if (remoteAt && remoteAt <= lastAppliedRemoteAt) return;
          if (data.payload) {
            safeApplyRemote(data.payload, remoteAt || Date.now());
            setStatus('connected', '');
          }
        },
        (err) => {
          setStatus('error', (err && err.message) || '실시간 수신 오류가 발생했습니다.');
        }
      );

      setStatus('connected', '');
      return { ok: true, mode: 'cloud', code };
    } catch (err) {
      setStatus('error', (err && err.message) || '클라우드 연결에 실패했습니다.');
      return { ok: false, error: (err && err.message) || '연결 실패' };
    }
  }

  function broadcastLocal(payload) {
    if (!channel) return;
    try {
      channel.postMessage({
        type: 'TEUM_SYNC_LOCAL',
        code: activeCode,
        deviceId,
        updatedAt: Date.now(),
        payload
      });
    } catch (e) {}
  }

  async function flushPushNow() {
    if (pushTimer) {
      window.clearTimeout(pushTimer);
      pushTimer = null;
    }
    if (!activeCode || !isCloudConfigured()) return;
    try {
      const [{ db, fs }, roomId] = await Promise.all([ensureFirestore(), sha256Hex(activeCode)]);
      const docRef = fs.doc(db, getCollectionName(), roomId);
      await pushToCloud(docRef, fs, callbacks.getSnapshot());
    } catch (err) {
      setStatus('error', (err && err.message) || '저장 동기화에 실패했습니다.');
    }
  }

  function schedulePush() {
    if (isApplyingRemote) return;
    const payload = callbacks.getSnapshot();
    broadcastLocal(payload);

    if (!activeCode) return;
    setLocalDirty(true);
    if (!isCloudConfigured()) {
      saveLastSyncAt(Date.now());
      emitStatus();
      return;
    }

    if (pushTimer) window.clearTimeout(pushTimer);
    setStatus('syncing', '');
    pushTimer = window.setTimeout(flushPushNow, PUSH_DEBOUNCE_MS);
  }

  async function forceSyncNow() {
    if (pushTimer) {
      window.clearTimeout(pushTimer);
      pushTimer = null;
    }
    if (!activeCode) return { ok: false, error: '연결된 코드가 없습니다.' };
    if (!isCloudConfigured()) {
      broadcastLocal(callbacks.getSnapshot());
      saveLastSyncAt(Date.now());
      emitStatus();
      return { ok: true, mode: 'local-only' };
    }
    try {
      const [{ db, fs }, roomId] = await Promise.all([ensureFirestore(), sha256Hex(activeCode)]);
      const docRef = fs.doc(db, getCollectionName(), roomId);
      await pushToCloud(docRef, fs, callbacks.getSnapshot());
      return { ok: true, mode: 'cloud' };
    } catch (err) {
      setStatus('error', (err && err.message) || '동기화 실패');
      return { ok: false, error: (err && err.message) || '동기화 실패' };
    }
  }

  async function createCode() {
    const code = generateCode();
    return attachRoom(code, { mode: 'create' });
  }

  async function connectCode(raw) {
    const adminCode = normalizeAdminCode(raw);
    if (adminCode) {
      return activateAdmin(adminCode);
    }
    const norm = normalizeCode(raw);
    if (!norm) {
      return { ok: false, error: '12자리 동기화 코드(예: ABCD-2345-6789) 또는 관리자 코드를 확인해 주세요.' };
    }
    return attachRoom(norm, { mode: 'join' });
  }

  function disconnect() {
    detachRemote();
    activeCode = '';
    lastSyncedAt = 0;
    lastAppliedRemoteAt = 0;
    try {
      localStorage.removeItem(SYNC_CODE_KEY);
      localStorage.removeItem(LAST_SYNC_KEY);
    } catch (e) {}
    setStatus('idle', '');
  }

  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function decodeBase64Url(token) {
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '==='.slice((b64.length + 3) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function getBaseUrl() {
    return `${window.location.origin}${window.location.pathname}`;
  }

  function getSyncUrl(code) {
    const c = normalizeCode(code || activeCode);
    if (!c) return getBaseUrl();
    return `${getBaseUrl()}?sync=${encodeURIComponent(c)}`;
  }

  function buildSnapshotUrl() {
    const payload = callbacks.getSnapshot();
    const token = encodeBase64Url(JSON.stringify(payload));
    return `${getBaseUrl()}${SNAPSHOT_HASH_PREFIX}${token}`;
  }

  function applySnapshotHash(hashStr) {
    const h = String(hashStr || window.location.hash || '');
    if (!h.startsWith(SNAPSHOT_HASH_PREFIX)) return false;
    try {
      const token = h.slice(SNAPSHOT_HASH_PREFIX.length);
      const parsed = JSON.parse(decodeBase64Url(token));
      if (parsed && typeof parsed === 'object') {
        safeApplyRemote(parsed, Date.now());
        setStatus(activeCode ? 'connected' : 'idle', '공유 링크에서 설정을 불러왔습니다.');
        return true;
      }
    } catch (e) {}
    return false;
  }

  async function renderQrSvg(container, text) {
    if (!container) return false;
    container.textContent = 'QR 생성 중...';
    try {
      if (!qrFactoryPromise) {
        qrFactoryPromise = import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm')
          .then((mod) => mod.default || mod);
      }
      const qrcode = await qrFactoryPromise;
      const qr = qrcode(0, 'M');
      qr.addData(String(text || ''));
      qr.make();
      const svgMarkup = qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true });
      const doc = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
      const svgEl = doc.documentElement;
      if (svgEl && svgEl.tagName.toLowerCase() === 'svg') {
        svgEl.setAttribute('aria-label', '기기 동기화 QR 코드');
        svgEl.style.width = '100%';
        svgEl.style.height = 'auto';
        svgEl.style.display = 'block';
        container.replaceChildren(document.importNode(svgEl, true));
        return true;
      }
    } catch (e) {}
    container.textContent = '오프라인 상태라 QR 이미지를 불러오지 못했습니다. 아래 코드나 링크를 복사해 주세요.';
    return false;
  }

  function init(opts) {
    callbacks = {
      getSnapshot: (opts && opts.getSnapshot) || (() => ({})),
      applySnapshot: (opts && opts.applySnapshot) || (() => {}),
      onStatusChange: (opts && opts.onStatusChange) || (() => {}),
      onPublicUpdate: (opts && opts.onPublicUpdate) || (() => {}),
      onClubsUpdate: (opts && opts.onClubsUpdate) || (() => {})
    };
    deviceId = loadDeviceId();
    lastSyncedAt = loadLastSyncAt();

    subscribePublicPortal();
    restoreAuthIfHinted();

    if (!window.__teumSyncFlushBound) {
      window.__teumSyncFlushBound = true;
      const flushAll = () => {
        if (pushTimer) flushPushNow();
        if (pushReminderTimer) flushPushRemindersNow();
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushAll();
      });
      window.addEventListener('pagehide', flushAll);
    }

    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = (ev) => {
          const msg = ev && ev.data;
          if (!msg || msg.type !== 'TEUM_SYNC_LOCAL') return;
          if (msg.deviceId === deviceId) return;
          if (msg.code && activeCode && msg.code !== activeCode) return;
          if (msg.payload) {
            safeApplyRemote(msg.payload, msg.updatedAt || Date.now());
            emitStatus();
          }
        };
      } catch (e) {}
    }

    const hashImported = applySnapshotHash(window.location.hash);

    const urlParams = new URLSearchParams(window.location.search);
    const urlSyncParam = urlParams.get('sync');
    const urlCode = urlSyncParam ? normalizeCode(urlSyncParam) : null;

    if (urlSyncParam || hashImported) {
      try {
        urlParams.delete('sync');
        const qs = urlParams.toString();
        const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
        window.history.replaceState(null, '', cleanUrl);
      } catch (e) {}
    }

    if (urlCode) {
      attachRoom(urlCode, { mode: 'join' });
      return;
    }

    let savedCode = '';
    try {
      savedCode = normalizeCode(localStorage.getItem(SYNC_CODE_KEY) || '') || '';
    } catch (e) {}

    if (savedCode) {
      attachRoom(savedCode, { mode: 'resume' });
    } else {
      setStatus('idle', hashImported ? '공유 링크에서 설정을 불러왔습니다.' : '');
    }
  }

  window.TEUM_SYNC = {
    init,
    getStatus,
    createCode,
    connectCode,
    disconnect,
    activateAdmin,
    signOutAdmin,
    isAdminActive,
    getActiveClubId,
    getClubOverrides,
    subscribeClubs,
    canEditClub,
    activateClub,
    signOutClub,
    saveClubProfile,
    getClubShareUrl,
    getPublicOverrides,
    savePublicOverrides,
    subscribeClassSchedule,
    publishClassScheduleItem,
    deleteClassScheduleItem,
    getClassScheduleShareUrl,
    subscribeAuditLogs,
    fetchAllClassSchedules,
    logAuditEvent,
    isDeviceBanned,
    banDeviceId,
    unbanDeviceId,
    getPushState,
    enablePushNotifications,
    disablePushNotifications,
    syncPushClassKey,
    syncPushReminders,
    uploadFile,
    downloadFile,
    triggerFileDownload,
    parseFileRef,
    bindImageRef,
    bindBackgroundRef,
    formatFileSize,
    schedulePush,
    forceSyncNow,
    getSyncUrl,
    buildSnapshotUrl,
    renderQrSvg,
    normalizeCode
  };
})();
