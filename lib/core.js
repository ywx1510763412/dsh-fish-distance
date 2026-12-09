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
/** A due event may still run this many minutes after its scheduled minute. */
export const DUE_GRACE_MINUTES = 5;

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
    randomWindowStart: '00:00',
    randomWindowEnd: '23:59',
    contents: [...DEFAULT_CONTENTS],
    contentMode: 'random',
    modelDecides: false,
    cooldownMinutes: 60,
    weatherEnabled: true,
    weatherCity: '',
    targetSessionId: '',
    schedule: {
      wake: { enabled: true, time: '09:00' },
      offWork: { enabled: true, time: '18:00' },
      rest: { enabled: true, time: '23:00' },
    },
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
    random: null,
    weatherCache: null,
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
  const scheduleInput = isRecord(input.schedule) ? input.schedule : {};

  const schedule = {};
  for (const key of ['wake', 'offWork', 'rest']) {
    const value = isRecord(scheduleInput[key]) ? scheduleInput[key] : {};
    schedule[key] = {
      enabled: readBoolean(value.enabled, defaults.schedule[key].enabled),
      time: readTime(value.time, defaults.schedule[key].time, `${labelOfSchedule(key)}时间`),
    };
  }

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

  const randomWindowStart = readTime(input.randomWindowStart, defaults.randomWindowStart, '随机时段开始');
  const randomWindowEnd = readTime(input.randomWindowEnd, defaults.randomWindowEnd, '随机时段结束');
  if (timeToMinutes(randomWindowStart) >= timeToMinutes(randomWindowEnd)) {
    throw new Error('随机时段开始必须早于结束。');
  }

  return {
    enabled: readBoolean(input.enabled, defaults.enabled),
    dailyTimes,
    randomWindowStart,
    randomWindowEnd,
    contents,
    contentMode: ['random', 'rotate', 'all'].includes(input.contentMode) ? input.contentMode : defaults.contentMode,
    modelDecides: readBoolean(input.modelDecides, defaults.modelDecides),
    cooldownMinutes: readInteger(input.cooldownMinutes, defaults.cooldownMinutes, 0, 1440, '冷却时间'),
    weatherEnabled: readBoolean(input.weatherEnabled, defaults.weatherEnabled),
    weatherCity: readText(input.weatherCity, defaults.weatherCity, 80, '天气城市'),
    targetSessionId: readText(input.targetSessionId, defaults.targetSessionId, 200, '目标会话'),
    schedule,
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
  if (isRecord(raw.random) && typeof raw.random.date === 'string' && isValidTime(raw.random.time)) {
    state.random = { date: raw.random.date, time: raw.random.time };
  }
  if (isRecord(raw.weatherCache) && typeof raw.weatherCache.at === 'number') {
    state.weatherCache = {
      at: raw.weatherCache.at,
      key: typeof raw.weatherCache.key === 'string' ? raw.weatherCache.key : '',
      text: typeof raw.weatherCache.text === 'string' ? raw.weatherCache.text : '',
      error: typeof raw.weatherCache.error === 'string' ? raw.weatherCache.error : '',
    };
  }
  return state;
}

export function labelOfSchedule(key) {
  return key === 'wake' ? '起床' : key === 'offWork' ? '下班/放学' : '晚上休息';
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

export function ensureRandomPick(config, state, date, random = Math.random()) {
  const key = dayKey(date);
  const start = timeToMinutes(config.randomWindowStart);
  const end = timeToMinutes(config.randomWindowEnd);
  const now = date.getHours() * 60 + date.getMinutes();

  if (state.random?.date === key) {
    const saved = state.random.time;
    if (saved === null) return null;
    const savedMinutes = timeToMinutes(saved);
    const delta = now - savedMinutes;
    const alreadyFired = firedKeys(state, date).has('random');

    // Future, currently due, or already delivered: keep the saved pick. A
    // delivered pick must not be replaced, because `random` is the fired key.
    if (delta <= DUE_GRACE_MINUTES || alreadyFired) return saved;

    // The saved pick was missed while DSH was closed/asleep. Re-pick a future
    // time later today when the window still has room; otherwise skip today.
  }

  const earliest = now >= start ? now + 1 : start;
  if (earliest > end) {
    state.random = { date: key, time: null };
    return null;
  }
  const sample = Math.min(0.999999, Math.max(0, Number(random) || 0));
  const minute = earliest + Math.floor(sample * (end - earliest + 1));
  const time = minutesToTime(minute);
  state.random = { date: key, time };
  return time;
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
  for (const key of ['wake', 'offWork', 'rest']) {
    const row = config.schedule[key];
    if (!row?.enabled) continue;
    events.push({
      key,
      type: key,
      time: row.time,
      minutes: timeToMinutes(row.time),
      label: labelOfSchedule(key),
      dateLabel,
    });
  }
  return events;
}

export function eventsForToday(config, state, date, { random = true } = {}) {
  const events = fixedEvents(config, date, '今天');
  if (config.dailyTimes.length === 0 && random) {
    const time = ensureRandomPick(config, state, date);
    if (time !== null) {
      events.push({
        key: 'random',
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
  return eventsForToday(config, state, date).filter((event) => {
    const delta = now - event.minutes;
    return delta >= 0 && delta <= DUE_GRACE_MINUTES && !fired.has(event.key);
  });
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
  if (config.dailyTimes.length === 0) {
    tomorrowRows.push({
      key: 'random:tomorrow',
      type: 'random',
      time: '',
      minutes: -1,
      label: '随机问候',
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
  const rows = [];
  for (const key of ['wake', 'offWork', 'rest']) {
    const row = config.schedule[key];
    if (row?.enabled) rows.push(`${labelOfSchedule(key)} ${row.time}`);
  }
  return rows.join('；');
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
  const reasons = events.map((event) => event.label).join('、');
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

export { WEEKDAYS };
