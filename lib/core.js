/**
 * Pure helpers for the DSH reminder plugin: config validation, local-time
 * event selection, content picking, weather text, and model prompt building.
 *
 * This module deliberately has no DSH or Node dependencies so it can be
 * exercised with plain `node --input-type=module`.
 */

export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const MAX_CONTENTS = 100;
export const MAX_CONTENT_CHARS = 2000;
export const MAX_SCHEDULE_ITEMS = 20;
export const MAX_RANDOM_WINDOWS = 12;
export const MAX_RANDOM_DRAWS_PER_WINDOW = 20;
export const MAX_RANDOM_DRAWS_PER_DAY = 100;
export const MAX_HISTORY = 100;
/** A due event may still run this many minutes after its scheduled minute. */
export const DUE_GRACE_MINUTES = 5;

const SCHEDULE_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const HISTORY_STATUSES = new Set(['sent', 'failed', 'skipped', 'cooldown']);

export const DEFAULT_SCHEDULE_ITEMS = [
  { id: 'wake', label: '起床', time: '09:00', enabled: true },
  { id: 'offWork', label: '下班/放学', time: '18:00', enabled: true },
  { id: 'rest', label: '晚上休息', time: '23:00', enabled: true },
];

export const DEFAULT_CONTENTS = [
  '早安，今天也要好好照顾自己。',
  '记得喝水，别让自己太累。',
  '忙完这一段就休息一下吧。',
  '今天也辛苦了，早点休息。',
  '突然想到你，来看看你在做什么。',
];

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function defaultConfig() {
  return {
    enabled: false,
    dailyTimes: [],
    randomWindows: [
      { id: 'random-1', start: '00:00', end: '23:59', draws: 1, enabled: true },
    ],
    randomDailyLimitEnabled: true,
    randomDailyLimit: 3,
    contents: [...DEFAULT_CONTENTS],
    contentMode: 'random',
    modelDecides: false,
    cooldownMinutes: 60,
    weatherEnabled: true,
    weatherCity: '',
    targetSessionId: '',
    bridgeUrl: '',
    bridgeToken: '',
    catchUpMinutes: 30,
    scheduleItems: DEFAULT_SCHEDULE_ITEMS.map((item) => ({ ...item })),
    restDays: [0],
  };
}

export function defaultState() {
  return {
    lastSentAt: 0,
    lastReason: '',
    lastContentIndex: -1,
    lastError: '',
    lastSkip: '',
    fired: { date: '', keys: [] },
    randomPlan: null,
    weatherCache: null,
    history: [],
  };
}

export function isValidTime(value) {
  return typeof value === 'string' && TIME_RE.test(value);
}

function readBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function readTime(value, fallback, label) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!isValidTime(value)) throw new Error(`${label} 必须是 HH:mm 格式。`);
  return value;
}

function readInteger(value, fallback, min, max, label) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${label} 必须是 ${min}–${max} 的整数。`);
  }
  return number;
}

function readText(value, fallback, max, label) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw new Error(`${label} 必须是字符串。`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${label} 不能超过 ${max} 个字符。`);
  return text;
}

/**
 * Normalize a complete or partial settings document. Throws a Chinese
 * diagnostic for an invalid field; the HTTP layer turns that into a 400.
 */
export function normalizeConfig(raw) {
  const input = isRecord(raw) ? raw : {};
  const defaults = defaultConfig();

  // 0.1.4 moved the fixed three schedule rows to a user-editable list. Convert
  // older `schedule: { wake, offWork, rest }` documents on read.
  let rawScheduleItems;
  if (Array.isArray(input.scheduleItems)) {
    rawScheduleItems = input.scheduleItems;
  } else if (isRecord(input.schedule)) {
    rawScheduleItems = [];
    for (const [id, label] of [['wake', '起床'], ['offWork', '下班/放学'], ['rest', '晚上休息']]) {
      const value = input.schedule[id];
      if (isRecord(value)) {
        rawScheduleItems.push({
          id,
          label,
          time: value.time,
          enabled: value.enabled,
        });
      }
    }
  } else {
    rawScheduleItems = defaults.scheduleItems;
  }
  if (rawScheduleItems.length > MAX_SCHEDULE_ITEMS) {
    throw new Error(`作息项最多 ${MAX_SCHEDULE_ITEMS} 个。`);
  }
  const usedIds = new Set();
  const scheduleItems = rawScheduleItems.map((row, index) => {
    const value = isRecord(row) ? row : {};
    const fallback = defaults.scheduleItems[index] ?? { label: '作息', time: '12:00' };
    let id = typeof value.id === 'string' ? value.id.trim() : '';
    if (!SCHEDULE_ID_RE.test(id) || usedIds.has(id)) {
      id = `item-${index + 1}`;
      let suffix = 2;
      while (usedIds.has(id)) id = `item-${index + 1}-${suffix++}`;
    }
    usedIds.add(id);
    const label = (readText(value.label, fallback.label, 30, `第 ${index + 1} 个作息名称`).trim() || '作息');
    const time = readTime(value.time, fallback.time, `${label}时间`);
    return {
      id,
      label,
      time,
      enabled: readBoolean(value.enabled, true),
    };
  });

  const dailyInput = Array.isArray(input.dailyTimes) ? input.dailyTimes : [];
  if (dailyInput.length > 24) throw new Error('每日发送时间最多 24 个。');
  const dailyTimes = [];
  for (const value of dailyInput) {
    if (!isValidTime(value)) throw new Error('每日发送时间必须是 HH:mm 格式。');
    if (!dailyTimes.includes(value)) dailyTimes.push(value);
  }
  dailyTimes.sort();

  let contents = Array.isArray(input.contents) ? input.contents : [...defaults.contents];
  if (contents.length > MAX_CONTENTS) throw new Error(`发送内容最多 ${MAX_CONTENTS} 条。`);
  contents = contents.map((value, index) => {
    if (typeof value !== 'string') throw new Error(`第 ${index + 1} 条发送内容必须是字符串。`);
    const text = value.trim();
    if (text.length > MAX_CONTENT_CHARS) {
      throw new Error(`第 ${index + 1} 条发送内容不能超过 ${MAX_CONTENT_CHARS} 个字符。`);
    }
    return text;
  }).filter(Boolean);

  const restInput = Array.isArray(input.restDays) ? input.restDays : defaults.restDays;
  const restDays = [...new Set(restInput.map((value) => {
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > 6) {
      throw new Error('休息日必须是星期日到星期六之间的值。');
    }
    return number;
  }))].sort((a, b) => a - b);

  let rawWindows;
  if (Array.isArray(input.randomWindows)) {
    rawWindows = input.randomWindows;
  } else if (input.randomWindowStart !== undefined || input.randomWindowEnd !== undefined) {
    // 0.1.5 migration: the old single window becomes one draw in one window.
    rawWindows = [{
      id: 'random-legacy',
      start: input.randomWindowStart,
      end: input.randomWindowEnd,
      draws: 1,
      enabled: true,
    }];
  } else {
    rawWindows = defaults.randomWindows;
  }
  if (rawWindows.length > MAX_RANDOM_WINDOWS) {
    throw new Error(`随机时段最多 ${MAX_RANDOM_WINDOWS} 个。`);
  }
  const usedWindowIds = new Set();
  const randomWindows = rawWindows.map((row, index) => {
    const value = isRecord(row) ? row : {};
    let id = typeof value.id === 'string' ? value.id.trim() : '';
    if (!SCHEDULE_ID_RE.test(id) || usedWindowIds.has(id)) {
      id = `random-${index + 1}`;
      let suffix = 2;
      while (usedWindowIds.has(id)) id = `random-${index + 1}-${suffix++}`;
    }
    usedWindowIds.add(id);
    const start = readTime(value.start, '00:00', `第 ${index + 1} 个随机时段开始`);
    const end = readTime(value.end, '23:59', `第 ${index + 1} 个随机时段结束`);
    if (timeToMinutes(start) >= timeToMinutes(end)) {
      throw new Error(`第 ${index + 1} 个随机时段的开始必须早于结束。`);
    }
    return {
      id,
      start,
      end,
      draws: readInteger(value.draws, 1, 1, MAX_RANDOM_DRAWS_PER_WINDOW, `第 ${index + 1} 个随机时段抽几次`),
      enabled: readBoolean(value.enabled, true),
    };
  });

  return {
    enabled: readBoolean(input.enabled, defaults.enabled),
    dailyTimes,
    randomWindows,
    randomDailyLimitEnabled: readBoolean(input.randomDailyLimitEnabled, defaults.randomDailyLimitEnabled),
    randomDailyLimit: readInteger(input.randomDailyLimit, defaults.randomDailyLimit, 0, MAX_RANDOM_DRAWS_PER_DAY, '每日随机总上限'),
    contents,
    contentMode: ['random', 'rotate', 'all'].includes(input.contentMode) ? input.contentMode : defaults.contentMode,
    modelDecides: readBoolean(input.modelDecides, defaults.modelDecides),
    cooldownMinutes: readInteger(input.cooldownMinutes, defaults.cooldownMinutes, 0, 1440, '冷却时间'),
    weatherEnabled: readBoolean(input.weatherEnabled, defaults.weatherEnabled),
    weatherCity: readText(input.weatherCity, defaults.weatherCity, 80, '天气城市'),
    targetSessionId: readText(input.targetSessionId, defaults.targetSessionId, 200, '目标会话'),
    bridgeUrl: readText(input.bridgeUrl, defaults.bridgeUrl, 300, 'SurfCore 桥接地址'),
    bridgeToken: readText(input.bridgeToken, defaults.bridgeToken, 300, 'SurfCore 桥接令牌'),
    catchUpMinutes: readInteger(input.catchUpMinutes, defaults.catchUpMinutes, 0, 1440, '错过补发窗口'),
    scheduleItems,
    restDays,
  };
}

export function normalizeState(raw) {
  const state = defaultState();
  if (!isRecord(raw)) return state;
  if (typeof raw.lastSentAt === 'number' && Number.isFinite(raw.lastSentAt) && raw.lastSentAt >= 0) {
    state.lastSentAt = raw.lastSentAt;
  }
  if (typeof raw.lastReason === 'string') state.lastReason = raw.lastReason.slice(0, 200);
  if (Number.isInteger(raw.lastContentIndex) && raw.lastContentIndex >= -1) {
    state.lastContentIndex = raw.lastContentIndex;
  }
  if (typeof raw.lastError === 'string') state.lastError = raw.lastError.slice(0, 500);
  if (typeof raw.lastSkip === 'string') state.lastSkip = raw.lastSkip.slice(0, 500);
  if (isRecord(raw.fired) && typeof raw.fired.date === 'string' && Array.isArray(raw.fired.keys)) {
    state.fired = {
      date: raw.fired.date,
      keys: raw.fired.keys.filter((key) => typeof key === 'string').slice(0, 100),
    };
  }
  let legacyRandomTime;
  if (isRecord(raw.randomPlan) && typeof raw.randomPlan.date === 'string' && Array.isArray(raw.randomPlan.times)) {
    const times = [...new Set(raw.randomPlan.times.filter((time) => isValidTime(time)))].slice(0, MAX_RANDOM_DRAWS_PER_DAY);
    state.randomPlan = { date: raw.randomPlan.date, times };
  } else if (isRecord(raw.random) && typeof raw.random.date === 'string' && isValidTime(raw.random.time)) {
    legacyRandomTime = raw.random.time;
    state.randomPlan = { date: raw.random.date, times: [legacyRandomTime] };
    // 0.1.4 and older used the single key `random`; maps it onto the first
    // plan entry's per-time key so a same-day upgrade does not send again.
    if (state.fired.date === raw.random.date) {
      state.fired = {
        ...state.fired,
        keys: state.fired.keys.map((key) => key === 'random' ? `random:${legacyRandomTime}` : key),
      };
    }
  }
  if (isRecord(raw.weatherCache) && typeof raw.weatherCache.at === 'number') {
    state.weatherCache = {
      at: raw.weatherCache.at,
      key: typeof raw.weatherCache.key === 'string' ? raw.weatherCache.key : '',
      text: typeof raw.weatherCache.text === 'string' ? raw.weatherCache.text : '',
      error: typeof raw.weatherCache.error === 'string' ? raw.weatherCache.error : '',
    };
  }
  if (Array.isArray(raw.history)) {
    state.history = raw.history
      .filter((row) => isRecord(row) && HISTORY_STATUSES.has(row.status))
      .slice(0, MAX_HISTORY)
      .map((row) => ({
        at: Number.isFinite(row.at) ? row.at : Date.now(),
        status: row.status,
        reason: typeof row.reason === 'string' ? row.reason.slice(0, 300) : '',
        target: typeof row.target === 'string' ? row.target.slice(0, 300) : '',
        content: typeof row.content === 'string' ? row.content.slice(0, 2000) : '',
        error: typeof row.error === 'string' ? row.error.slice(0, 500) : '',
      }));
  }
  return state;
}

/** Prepend one delivery outcome, keeping the newest MAX_HISTORY entries. */
export function appendHistory(state, entry, at = Date.now()) {
  const row = {
    at,
    status: HISTORY_STATUSES.has(entry.status) ? entry.status : 'failed',
    reason: typeof entry.reason === 'string' ? entry.reason.slice(0, 300) : '',
    target: typeof entry.target === 'string' ? entry.target.slice(0, 300) : '',
    content: typeof entry.content === 'string' ? entry.content.slice(0, 2000) : '',
    error: typeof entry.error === 'string' ? entry.error.slice(0, 500) : '',
  };
  state.history = [row, ...(state.history ?? [])].slice(0, MAX_HISTORY);
  return row;
}

export function dayKey(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function timeToMinutes(value) {
  const match = TIME_RE.exec(value);
  return match === null ? -1 : Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(value) {
  const minute = Math.max(0, Math.min(1439, Math.round(value)));
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function weekdayName(date) {
  return WEEKDAYS[date.getDay()];
}

export function isRestDay(config, date) {
  return config.restDays.includes(date.getDay());
}

export function firedKeys(state, date) {
  return new Set(state.fired?.date === dayKey(date) ? state.fired.keys : []);
}

function enabledRandomWindows(config) {
  return (config.randomWindows ?? []).filter((window) => window.enabled);
}

/** Number of random draws requested for a day, after applying the daily cap. */
export function plannedRandomCount(config) {
  const windows = enabledRandomWindows(config);
  if (windows.length === 0) return 0;
  const sum = windows.reduce((total, window) => total + window.draws, 0);
  const capped = config.randomDailyLimitEnabled
    ? Math.min(sum, config.randomDailyLimit)
    : sum;
  return Math.max(0, Math.min(MAX_RANDOM_DRAWS_PER_DAY, capped));
}

function randomRequests(config) {
  const windows = enabledRandomWindows(config);
  const requests = [];
  const most = windows.reduce((max, window) => Math.max(max, window.draws), 0);
  for (let index = 0; index < most; index += 1) {
    for (const window of windows) {
      if (index < window.draws) requests.push(window);
    }
  }
  return requests;
}

function sampleValue(random) {
  const value = typeof random === 'function' ? random() : random;
  return Math.min(0.999999, Math.max(0, Number(value) || 0));
}

function generateRandomTimes(config, date, count, used, random) {
  const now = date.getHours() * 60 + date.getMinutes();
  const times = [];
  const requests = randomRequests(config).slice(0, count);
  for (const window of requests) {
    const start = timeToMinutes(window.start);
    const end = timeToMinutes(window.end);
    const earliest = now >= start ? now + 1 : start;
    if (earliest > end) continue;
    const span = end - earliest + 1;
    let picked = null;
    // Try random points first; fall back to a deterministic scan when the
    // range is nearly full so a small range still fills its draw count.
    for (let attempt = 0; attempt < Math.min(span * 2, 200); attempt += 1) {
      const minute = earliest + Math.floor(sampleValue(random) * span);
      if (!used.has(minute)) {
        picked = minute;
        break;
      }
    }
    if (picked === null) {
      const offset = Math.floor(sampleValue(random) * span);
      for (let step = 0; step < span; step += 1) {
        const minute = earliest + ((offset + step) % span);
        if (!used.has(minute)) {
          picked = minute;
          break;
        }
      }
    }
    if (picked === null) continue;
    used.add(picked);
    times.push(minutesToTime(picked));
  }
  return times;
}

/**
 * Generate (or repair) today's random plan. A plan is a set of unique minutes;
 * missed, unfired entries are replaced with future minutes when possible.
 */
export function ensureRandomPlan(config, state, date, random = Math.random()) {
  const key = dayKey(date);
  const now = date.getHours() * 60 + date.getMinutes();
  const fired = firedKeys(state, date);
  const used = new Set();

  if (state.randomPlan?.date === key) {
    const kept = [];
    for (const time of state.randomPlan.times) {
      const minutes = timeToMinutes(time);
      if (minutes < 0) continue;
      const isFired = fired.has(`random:${time}`);
      const delta = now - minutes;
      if (isFired || delta <= DUE_GRACE_MINUTES) {
        kept.push(time);
        used.add(minutes);
      }
    }
    const missing = Math.max(0, state.randomPlan.times.length - kept.length);
    if (missing > 0) {
      kept.push(...generateRandomTimes(config, date, missing, used, random));
    }
    const times = [...new Set(kept)].sort();
    state.randomPlan = { date: key, times };
    return times;
  }

  // A config save clears the plan but not `fired`; generate only the remaining
  // draws and avoid reusing a minute that was already delivered today.
  for (const keyName of fired) {
    if (!keyName.startsWith('random:')) continue;
    const minutes = timeToMinutes(keyName.slice('random:'.length));
    if (minutes >= 0) used.add(minutes);
  }
  const alreadyDelivered = [...fired].filter((keyName) => keyName.startsWith('random:')).length;
  const remaining = Math.max(0, plannedRandomCount(config) - alreadyDelivered);
  const times = generateRandomTimes(config, date, remaining, used, random);
  state.randomPlan = { date: key, times: times.sort() };
  return state.randomPlan.times;
}

export function fixedEvents(config, date, dateLabel = '今天') {
  const events = [];
  for (const time of config.dailyTimes) {
    events.push({
      key: `daily:${time}`,
      type: 'daily',
      time,
      minutes: timeToMinutes(time),
      label: `每日 ${time}`,
      dateLabel,
    });
  }
  for (const item of config.scheduleItems) {
    if (!item.enabled) continue;
    events.push({
      key: `schedule:${item.id}`,
      type: 'schedule',
      scheduleId: item.id,
      time: item.time,
      minutes: timeToMinutes(item.time),
      label: item.label,
      dateLabel,
    });
  }
  return events;
}

export function eventsForToday(config, state, date, { random = true } = {}) {
  const events = fixedEvents(config, date, '今天');
  if (random) {
    for (const time of ensureRandomPlan(config, state, date)) {
      events.push({
        key: `random:${time}`,
        type: 'random',
        time,
        minutes: timeToMinutes(time),
        label: '随机问候',
        dateLabel: '今天',
      });
    }
  }
  return events;
}

export function dueEvents(config, state, date) {
  const now = date.getHours() * 60 + date.getMinutes();
  const fired = firedKeys(state, date);
  const catchUp = Math.max(DUE_GRACE_MINUTES, config.catchUpMinutes ?? 0);
  const due = [];
  for (const event of eventsForToday(config, state, date)) {
    const delta = now - event.minutes;
    const limit = event.type === 'random' ? DUE_GRACE_MINUTES : catchUp;
    if (delta < 0 || delta > limit || fired.has(event.key)) continue;
    due.push(delta > DUE_GRACE_MINUTES ? { ...event, late: true } : { ...event, late: false });
  }
  return due;
}

export function upcomingEvents(config, state, date, limit = 5) {
  const now = date.getHours() * 60 + date.getMinutes();
  const fired = firedKeys(state, date);
  const rows = eventsForToday(config, state, date)
    .filter((event) => event.minutes > now || (event.minutes === now && !fired.has(event.key)))
    .map((event) => ({ ...event, sortKey: event.minutes }));

  const tomorrow = new Date(date);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowRows = fixedEvents(config, tomorrow, '明天')
    .map((event) => ({ ...event, sortKey: 1440 + event.minutes }));
  const randomCount = plannedRandomCount(config);
  if (randomCount > 0) {
    tomorrowRows.push({
      key: 'random:tomorrow',
      type: 'random',
      time: '',
      minutes: -1,
      label: randomCount === 1 ? '随机问候' : `随机问候 × ${randomCount}`,
      dateLabel: '明天',
      sortKey: 2880,
    });
  }
  rows.push(...tomorrowRows);
  rows.sort((a, b) => a.sortKey - b.sortKey);
  return rows.slice(0, limit).map(({ sortKey, ...event }) => event);
}

export function describeWeatherCode(code) {
  const map = {
    0: '晴',
    1: '大致晴朗',
    2: '多云',
    3: '阴',
    45: '有雾',
    48: '雾凇',
    51: '小毛毛雨',
    53: '毛毛雨',
    55: '强毛毛雨',
    56: '冻毛毛雨',
    57: '强冻毛毛雨',
    61: '小雨',
    63: '中雨',
    65: '大雨',
    66: '冻雨',
    67: '强冻雨',
    71: '小雪',
    73: '中雪',
    75: '大雪',
    77: '雪粒',
    80: '小阵雨',
    81: '阵雨',
    82: '强阵雨',
    85: '小阵雪',
    86: '强阵雪',
    95: '雷暴',
    96: '雷暴伴小冰雹',
    99: '雷暴伴大冰雹',
  };
  return map[Number(code)] ?? `天气代码 ${code}`;
}

export function translateWeatherText(value) {
  const text = String(value || '').trim();
  if (text === '') return '未知';
  const map = {
    'sunny': '晴',
    'clear': '晴',
    'partly cloudy': '多云',
    'cloudy': '阴',
    'overcast': '阴',
    'mist': '薄雾',
    'fog': '雾',
    'freezing fog': '冻雾',
    'patchy rain nearby': '局部有雨',
    'patchy rain possible': '可能有雨',
    'light drizzle': '毛毛雨',
    'patchy light drizzle': '零星毛毛雨',
    'light rain': '小雨',
    'moderate rain': '中雨',
    'heavy rain': '大雨',
    'light rain shower': '小阵雨',
    'moderate or heavy rain shower': '中到大阵雨',
    'torrential rain shower': '暴雨',
    'thundery outbreaks possible': '可能有雷暴',
    'patchy light rain with thunder': '局部雷阵雨',
    'moderate or heavy rain with thunder': '强雷雨',
    'light snow': '小雪',
    'moderate snow': '中雪',
    'heavy snow': '大雪',
    'blizzard': '暴风雪',
    'patchy snow nearby': '局部有雪',
    'light sleet': '小雨夹雪',
    'moderate or heavy sleet': '中到大雨夹雪',
    'sleet': '雨夹雪',
    'ice pellets': '冰粒',
    'hail': '冰雹',
  };
  return map[text.toLowerCase()] ?? text;
}

const REGION_SUFFIX_RE = /(特别行政区|自治区|自治州|地区|省|市|县|区)$/u;

function stripRegionSuffix(value) {
  const text = String(value ?? '').trim();
  return REGION_SUFFIX_RE.test(text) ? text.replace(REGION_SUFFIX_RE, '') : text;
}

/**
 * Split a city input like "平阳,浙江" into the place to search plus optional
 * province/city hints. Comma, 顿号, space, pipe and slash all work.
 */
export function splitCityHint(input) {
  const raw = String(input ?? '').trim();
  if (raw === '') return { name: '', hints: [] };
  const parts = raw.split(/[,，、\s|/]+/u).map((part) => part.trim()).filter(Boolean);
  const [name = '', ...hints] = parts;
  return { name, hints };
}

/**
 * Pick one place from an Open-Meteo geocoding result list. With region hints
 * ("平阳,浙江") only matching provinces/cities are accepted; without hints a
 * multi-match is reported as ambiguous so the user is asked to add a province
 * instead of silently receiving a place in another province.
 */
export function pickGeocodePlace(results, hints = []) {
  const list = (Array.isArray(results) ? results : []).filter((row) => isRecord(row)
    && Number.isFinite(Number(row.latitude))
    && Number.isFinite(Number(row.longitude)));
  const empty = { place: undefined, candidates: [], ambiguous: false, noMatch: false };
  if (list.length === 0) return empty;

  const wanted = (Array.isArray(hints) ? hints : [])
    .map(stripRegionSuffix)
    .filter((value) => value !== '');
  const sameRow = (a, b) => a.name === b.name && a.admin1 === b.admin1 && a.admin2 === b.admin2;

  if (wanted.length > 0) {
    const matches = list.filter((place) => {
      const haystack = [place.admin1, place.admin2, place.admin3, place.country]
        .filter((value) => typeof value === 'string')
        .map(stripRegionSuffix);
      return wanted.every((hint) => haystack.some((area) => area === hint || area.includes(hint) || hint.includes(area)));
    });
    if (matches.length === 1) return { ...empty, place: matches[0], candidates: matches };
    if (matches.length > 1) return { ...empty, candidates: matches, ambiguous: true };
    return { ...empty, candidates: list, noMatch: true };
  }

  const distinct = [];
  for (const place of list) {
    if (!distinct.some((row) => sameRow(row, place))) distinct.push(place);
  }
  if (distinct.length === 1) return { ...empty, place: distinct[0], candidates: distinct };
  // Open-Meteo also returns tiny villages whose name equals a big city
  // ("上海" → 上海市 plus 绍兴/丽江 villages). Prefer the dominant populated
  // place; only report ambiguity when no result clearly dominates.
  const top = distinct[0];
  const runnerUp = distinct[1];
  const topPopulation = Number(top.population);
  if (Number.isFinite(topPopulation) && topPopulation >= 50_000
    && (!Number.isFinite(Number(runnerUp.population)) || topPopulation >= Number(runnerUp.population) * 5)) {
    return { ...empty, place: top, candidates: [top] };
  }
  return { ...empty, candidates: distinct, ambiguous: true };
}

/** Human label for a place: 温州市·浙江, or 平阳·温州·浙江. */
export function describePlace(place) {
  if (!isRecord(place)) return '';
  const first = [place.name, place.admin2, place.admin1]
    .filter((value) => typeof value === 'string' && value.trim() !== '')
    .map((value) => value.trim());
  const unique = [];
  for (const part of first) {
    if (!unique.includes(part)) unique.push(part);
  }
  return unique.join('·');
}

export function formatWeather({ place, code, min, max, probability, temperature }) {
  const parts = [];
  if (place) parts.push(place);
  parts.push(describeWeatherCode(code));
  if (Number.isFinite(min) && Number.isFinite(max)) parts.push(`${Math.round(min)}~${Math.round(max)}°C`);
  if (Number.isFinite(probability)) parts.push(`降水概率 ${Math.round(probability)}%`);
  if (Number.isFinite(temperature)) parts.push(`当前 ${Math.round(temperature)}°C`);
  return parts.join('，');
}

/**
 * Pick the content row for this delivery. `all` returns the whole list so the
 * model can choose/rewrite; random and rotate return one row.
 */
export function chooseContent(config, state, random = Math.random()) {
  const list = config.contents;
  if (list.length === 0) return { text: '', list: [], index: -1 };
  if (config.contentMode === 'all') return { text: '', list: [...list], index: -1 };

  let index;
  if (config.contentMode === 'rotate') {
    index = (state.lastContentIndex + 1) % list.length;
  } else if (list.length === 1) {
    index = 0;
  } else {
    index = Math.floor(random * list.length);
    if (index === state.lastContentIndex) index = (index + 1) % list.length;
  }
  state.lastContentIndex = index;
  return { text: list[index], list: [list[index]], index };
}

function scheduleSummary(config) {
  return config.scheduleItems
    .filter((item) => item.enabled)
    .map((item) => `${item.label} ${item.time}`)
    .join('；');
}

function clock(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function dateText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Build the user-role reminder framing the model sees. It is deliberately
 * concrete about time, weather, rest day, cooldown-free content, and whether
 * the model may skip.
 */
export function buildPrompt({ config, state, events, weather, content, now, test = false }) {
  const rest = isRestDay(config, now);
  const decide = test ? false : (config.modelDecides || rest);
  const reasons = events.map((event) => `${event.label}${event.late ? '（补发）' : ''}`).join('、');
  const lines = [
    '[鱼的距离]',
    '这是系统定时提醒，不是主人刚刚发来的消息。',
    `现在：${dateText(now)} ${clock(now)}（${weekdayName(now)}）`,
    `触发：${reasons}`,
    `今天：${rest ? '主人的休息日' : '主人的工作日'}`,
  ];

  if (test) lines.push('这是一条测试消息，用来验证定时提醒链路。');

  if (config.weatherEnabled) {
    if (weather?.ok && weather.text) lines.push(`今日天气：${weather.text}`);
    else lines.push(`今日天气：暂时获取失败${weather?.error ? `（${weather.error}）` : ''}`);
  } else {
    lines.push('今日天气：未开启天气获取。');
  }

  const summary = scheduleSummary(config);
  if (summary) lines.push(`主人作息：${summary}`);

  const hints = new Set(events.map((event) => event.type));
  if (hints.has('wake')) lines.push('这是起床时间，适合道早安或提醒起床。');
  if (hints.has('offWork')) lines.push('这是下班/放学时间，适合关心一下。');
  if (hints.has('rest')) lines.push('这是晚上休息时间，适合提醒准备休息。');
  if (hints.has('random')) lines.push('这是今天的随机问候时间。');
  if (hints.has('daily')) lines.push('这是你设定的每日提醒时间。');
  const scheduleEvents = events.filter((event) => event.type === 'schedule');
  for (const event of scheduleEvents) {
    if (event.scheduleId === 'wake') lines.push('这是起床时间，适合道早安或提醒起床。');
    else if (event.scheduleId === 'offWork') lines.push('这是下班/放学时间，适合关心一下。');
    else if (event.scheduleId === 'rest') lines.push('这是晚上休息时间，适合提醒准备休息。');
    else lines.push(`这是你设置的作息时间「${event.label}」。`);
  }
  if (events.some((event) => event.late)) {
    lines.push('这是一次补发：原定时间已经过去，请自然处理，不要强调迟到。');
  }

  lines.push('');
  if (content.list.length > 1) {
    lines.push('可以参考以下内容（挑选或改写，不要全部发送）：');
    for (const item of content.list) lines.push(`- ${item}`);
  } else if (content.text) {
    lines.push(`本次建议内容：${content.text}`);
  } else {
    lines.push('没有预设内容，请写一句自然、简短的关心。');
  }

  lines.push('');
  if (rest && !test) {
    lines.push('今天是主人的休息日，你可以自行决定发不发、发什么。');
  }
  if (decide) {
    lines.push('请结合当前时间、天气、作息和最近对话，自行判断现在是否适合发送。');
    lines.push('如果决定不发，调用 `dsh_reminder_skip` 工具并结束，不要输出正文。');
    lines.push('如果发送，直接输出要发给主人的消息，不要解释，也不要提到“定时提醒”。');
  } else {
    lines.push('请现在主动给主人发一条消息，不要跳过。');
    lines.push('直接输出要发给主人的消息，不要解释，也不要提到“定时提醒”。');
  }
  return lines.join('\n');
}

/**
 * 经 SurfCore 桥接投递时给 QQ 会话里那个她看的提醒正文（0.1.6）。
 *
 * 不再叫模型「直接输出正文」：这条提醒会在她自己的 QQ 会话里醒来，由她自己
 * 判断要不要开口、用 qq_send_message 等工具发；发出去的话桥接会记进聊天记录。
 */
export function buildBridgePrompt({ config, state, events, weather, content, now, test = false }) {
  const rest = isRestDay(config, now);
  const decide = test ? false : (config.modelDecides || rest);
  const reasons = events.map((event) => `${event.label}${event.late ? '（补发）' : ''}`).join('、');
  const lines = [
    '[鱼的距离 · 到点提醒]',
    '这是鱼的距离插件到点送来的提醒，不是主人刚刚发来的消息。',
    `现在：${dateText(now)} ${clock(now)}（${weekdayName(now)}）`,
    `触发：${reasons}`,
    `今天：${rest ? '主人的休息日' : '主人的工作日'}`,
  ];

  if (test) lines.push('这是一条测试消息，用来验证定时提醒链路。');

  if (config.weatherEnabled) {
    if (weather?.ok && weather.text) lines.push(`今日天气（真实数据，可自然引用）：${weather.text}`);
    else lines.push('今日天气：暂时没有拿到真实的天气数据。不要提下雨、降温、气温这类具体天气，没查到就别乱报。');
  } else {
    lines.push('今日天气：未开启天气获取。不要凭空说天气（下雨、降温、气温之类）。');
  }

  const summary = scheduleSummary(config);
  if (summary) lines.push(`主人作息：${summary}`);

  const hints = new Set(events.map((event) => event.type));
  if (hints.has('wake')) lines.push('这是起床时间，适合道早安或提醒起床。');
  if (hints.has('offWork')) lines.push('这是下班/放学时间，适合关心一下。');
  if (hints.has('rest')) lines.push('这是晚上休息时间，适合提醒准备休息。');
  if (hints.has('random')) lines.push('这是今天的随机问候时间。');
  if (hints.has('daily')) lines.push('这是你设定的每日提醒时间。');
  const scheduleEvents = events.filter((event) => event.type === 'schedule');
  for (const event of scheduleEvents) {
    if (event.scheduleId === 'wake') lines.push('这是起床时间，适合道早安或提醒起床。');
    else if (event.scheduleId === 'offWork') lines.push('这是下班/放学时间，适合关心一下。');
    else if (event.scheduleId === 'rest') lines.push('这是晚上休息时间，适合提醒准备休息。');
    else lines.push(`这是你设置的作息时间「${event.label}」。`);
  }
  if (events.some((event) => event.late)) {
    lines.push('这是一次补发：原定时间已经过去，请自然处理，不要强调迟到。');
  }

  lines.push('');
  if (content.list.length > 1) {
    lines.push('可以参考以下内容（挑一句或按自己的话说，不要全发）：');
    for (const item of content.list) lines.push(`- ${item}`);
  } else if (content.text) {
    lines.push(`本次的建议内容：${content.text}`);
  } else {
    lines.push('没有预设内容，想说就自然说一句。');
  }

  lines.push('');
  if (rest && !test) {
    lines.push('今天是主人的休息日，你可以自行决定发不发、发什么。');
  }
  if (decide) {
    lines.push('你可以结合现在的时间、天气、作息和你们最近的对话，自己判断要不要找他、说点什么。');
    lines.push('不想发或不适合发，调用 dsh_reminder_skip 就好，不用勉强。');
  } else {
    lines.push('请现在主动给主人发一条消息，别跳过。');
  }
  lines.push('用你自己的语气讲，简短自然，像平时找他一样；要发就用你自己的 QQ 工具（例如 qq_send_message，带会话令牌），不要直接输出正文当消息。发出去的话会记在你们的聊天记录里。');
  lines.push('不要解释，也不要提到“定时提醒”或插件。');
  return lines.join('\n');
}

export { WEEKDAYS };
