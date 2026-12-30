export function createMockWx(overrides = {}) {
  const listeners = new Map();
  const storage = new Map();
  const reports = [];
  const legacyReports = [];
  const cloudWrites = [];
  const posted = [];
  const shareMenus = [];
  const sharedPayloads = [];
  const createdButtons = [];
  function add(name, cb) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(cb);
  }
  function remove(name, cb) {
    if (listeners.has(name)) listeners.get(name).delete(cb);
  }
  function fire(name, payload) {
    for (const cb of Array.from(listeners.get(name) || [])) cb(payload);
  }
  const api = {
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 2, statusBarHeight: 44, safeArea: { left: 0, right: 390, top: 44, bottom: 810, width: 390, height: 766 } }),
    getDeviceInfo: () => ({ platform: 'ios', model: 'iPhone' }),
    getAppBaseInfo: () => ({ language: 'zh_CN', SDKVersion: '3.7.0', version: '1.0.0' }),
    getMenuButtonBoundingClientRect: () => ({ left: 293, top: 48, right: 380, bottom: 80, width: 87, height: 32 }),
    getLaunchOptionsSync: () => ({ scene: 1001, query: {}, shareTicket: '' }),
    getStorageSync: (key) => storage.get(key) || '',
    setStorageSync: (key, value) => storage.set(key, String(value)),
    removeStorageSync: (key) => storage.delete(key),
    reportAnalytics: (eventId, data) => reports.push({ eventId, data }),
    reportEvent: (eventId, data) => legacyReports.push({ eventId, data }),
    showShareMenu: (options) => shareMenus.push(options),
    updateShareMenu: (options) => shareMenus.push({ update: true, ...options }),
    shareAppMessage: (payload) => sharedPayloads.push(payload),
    getOpenDataContext: () => ({ postMessage: (message) => posted.push(message) }),
    setUserCloudStorage: (options) => cloudWrites.push(options),
  };
  for (const name of ['Show', 'Hide', 'AudioInterruptionBegin', 'AudioInterruptionEnd', 'WindowResize', 'Error', 'UnhandledRejection', 'ShareAppMessage', 'ShareTimeline']) {
    api[`on${name}`] = (cb) => add(name, cb);
    api[`off${name}`] = (cb) => remove(name, cb);
  }
  Object.assign(api, overrides);
  return { api, storage, reports, legacyReports, cloudWrites, posted, shareMenus, sharedPayloads, createdButtons, listeners, fire };
}

export function createRewardedAdHarness({ loadError = null, showError = null, closeResult = { isEnded: true } } = {}) {
  const closeCallbacks = new Set();
  const errorCallbacks = new Set();
  const calls = [];
  const ad = {
    load: async () => { calls.push('load'); if (loadError) throw loadError; },
    show: async () => {
      calls.push('show');
      if (showError) {
        for (const cb of errorCallbacks) cb(showError);
        throw showError;
      }
      queueMicrotask(() => { for (const cb of closeCallbacks) cb(closeResult); });
    },
    onClose: (cb) => closeCallbacks.add(cb),
    offClose: (cb) => closeCallbacks.delete(cb),
    onError: (cb) => errorCallbacks.add(cb),
    offError: (cb) => errorCallbacks.delete(cb),
    destroy: () => calls.push('destroy'),
  };
  return { ad, calls, closeCallbacks, errorCallbacks };
}
