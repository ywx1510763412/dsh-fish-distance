/**
 * dsh-fish-distance — host half.
 *
 * Owns the timer, the JSON settings file, the loopback HTTP API used by the
 * settings page, weather lookup, and delivery into a live DSH Session.
 *
 * Delivery uses the same Session primitives as the built-in Schedule plugin:
 * a user-role message with a `schedule` source is appended with
 * `agent.followup()`, then the Session is flushed so persistence acknowledges
 * it. The assistant's reply is the message the user sees.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  defaultConfig,
  defaultState,
  normalizeConfig,
  normalizeState,
  dueEvents,
  upcomingEvents,
  chooseContent,
  buildPrompt,
  isRestDay,
  dayKey,
  weekdayName,
  formatWeather,
  translateWeatherText,
} from './core.js';

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const CONFIG_PATH = path.join(DSH_HOME, 'dsh-fish-distance.json');
const LEGACY_CONFIG_PATH = path.join(DSH_HOME, 'dsh-reminder.json');
const TICK_MS = 30_000;
const WEATHER_TTL_MS = 30 * 60_000;
const WEATHER_ERROR_TTL_MS = 5 * 60_000;
const MAX_BODY_BYTES = 1_000_000;

export const name = 'dsh-fish-distance';
export const inject = ['webServer', 'agents', 'sessions'];

let config = defaultConfig();
let state = defaultState();
let loaded = false;
let timer;
let ticking = false;
let saveChain = Promise.resolve();
let stopped = false;

export function apply(ctx) {
  const disposers = [];
  ctx.effect(() => {
    stopped = false;
    void init(ctx, disposers).catch((error) => {
      ctx.logger?.warn?.(`dsh-fish-distance: init failed: ${String(error)}`);
    });
    return () => {
      stopped = true;
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
      for (const dispose of disposers.splice(0)) {
        try {
          dispose();
        } catch {
          // The owning fiber may already have disposed the route/tool.
        }
      }
    };
  }, 'dsh-fish-distance: lifecycle');
}

async function init(ctx, disposers) {
  await loadConfig(ctx);
  if (stopped) return;

  registerApi(ctx, disposers);
  registerSkipTool(ctx, disposers);

  timer = setInterval(() => {
    void tick(ctx);
  }, TICK_MS);
  timer.unref?.();

  ctx.logger?.info?.('dsh-fish-distance: loaded');
}

async function loadConfig(ctx) {
  await fs.mkdir(DSH_HOME, { recursive: true });
  loaded = false;
  let loadedFromLegacy = false;

  for (const candidate of [CONFIG_PATH, LEGACY_CONFIG_PATH]) {
    try {
      const raw = JSON.parse(await fs.readFile(candidate, 'utf8'));
      config = normalizeConfig(raw.config ?? raw);
      state = normalizeState(raw.state);
      loaded = true;
      loadedFromLegacy = candidate === LEGACY_CONFIG_PATH;
      break;
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      ctx.logger?.warn?.(`dsh-fish-distance: settings file unreadable, trying the next candidate: ${String(error)}`);
      try {
        await fs.rename(candidate, `${candidate}.corrupt-${Date.now()}`);
      } catch {
        // Ignore a failed backup; the next candidate or defaults are still usable.
      }
    }
  }

  if (!loaded) {
    config = defaultConfig();
    state = defaultState();
    loaded = true;
    await persist();
    return;
  }

  if (loadedFromLegacy) {
    // Move the old dsh-reminder settings to the new filename without deleting
    // the legacy file, so a rollback still finds its original data.
    await persist();
    ctx.logger?.info?.('dsh-fish-distance: migrated legacy dsh-reminder.json');
  }
}

function persist() {
  const payload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    config,
    state,
  };
  saveChain = saveChain.then(async () => {
    await fs.mkdir(DSH_HOME, { recursive: true });
    await fs.writeFile(CONFIG_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }).catch((error) => {
    // Keep the chain usable; the next tick will retry.
    console.warn(`[dsh-fish-distance] failed to persist settings: ${String(error)}`);
  });
  return saveChain;
}

function markFired(events, date) {
  const key = dayKey(date);
  const keys = new Set(state.fired?.date === key ? state.fired.keys : []);
  for (const event of events) keys.add(event.key);
  state.fired = { date: key, keys: [...keys] };
}

function cooldownRemainingSeconds() {
  if (!state.lastSentAt) return 0;
  return Math.max(0, Math.ceil((config.cooldownMinutes * 60_000 - (Date.now() - state.lastSentAt)) / 1000));
}

async function tick(ctx) {
  if (!loaded || stopped || !config.enabled || ticking) return;
  ticking = true;
  try {
    const now = new Date();
    const due = dueEvents(config, state, now);
    if (due.length === 0) return;

    const remaining = cooldownRemainingSeconds();
    if (remaining > 0) {
      markFired(due, now);
      state.lastSkip = `冷却中，还剩 ${remaining} 秒`;
      await persist();
      return;
    }

    const result = await sendReminder(ctx, due, { test: false });
    if (!result.ok) {
      state.lastError = result.error;
      await persist();
      return;
    }

    markFired(due, now);
    state.lastError = '';
    state.lastSkip = '';
    await persist();
    ctx.logger?.info?.(`dsh-fish-distance: sent to ${result.sessionId}`);
  } catch (error) {
    state.lastError = String(error?.message ?? error);
    await persist();
    ctx.logger?.warn?.(`dsh-fish-distance: tick failed: ${String(error)}`);
  } finally {
    ticking = false;
  }
}

async function resolveTarget(ctx, { allowResume = false } = {}) {
  const requested = config.targetSessionId.trim();
  if (requested) {
    const live = ctx.agents.get(requested);
    if (live !== undefined) return live;
    if (allowResume) {
      const controller = ctx.get('sessionController');
      if (controller !== undefined && typeof controller.resolveAgent === 'function') {
        try {
          const resolved = await controller.resolveAgent(requested);
          if (resolved?.agent !== undefined) return resolved.agent;
        } catch {
          // Fall through to the most recent live root.
        }
      }
    }
  }
  const roots = ctx.agents.roots();
  return roots.length > 0 ? roots[roots.length - 1] : undefined;
}

function targetTitle(ctx, agent) {
  try {
    const title = ctx.get('sessionTitle')?.get?.(agent.session);
    if (typeof title === 'string' && title.trim() !== '') return title.trim();
  } catch {
    // Optional service.
  }
  return agent.session.header?.cwd || agent.session.id;
}

async function targetList(ctx) {
  const roots = ctx.agents.roots();
  const seen = new Set();
  const rows = [];
  for (const agent of roots) {
    if (seen.has(agent.session.id)) continue;
    seen.add(agent.session.id);
    rows.push({
      id: agent.session.id,
      title: targetTitle(ctx, agent),
      cwd: agent.session.header?.cwd || '',
    });
  }
  return rows;
}

async function getStatus(ctx) {
  const now = new Date();
  const liveTarget = await resolveTarget(ctx);
  const configured = config.targetSessionId.trim();
  const target = configured !== ''
    ? {
        id: configured,
        title: liveTarget?.session.id === configured ? targetTitle(ctx, liveTarget) : '已配置但当前未打开',
      }
    : liveTarget === undefined
      ? null
      : { id: liveTarget.session.id, title: targetTitle(ctx, liveTarget) };
  const remaining = cooldownRemainingSeconds();
  return {
    ok: true,
    loaded,
    enabled: config.enabled,
    now: now.toISOString(),
    localTime: now.toLocaleString('zh-CN', { hour12: false }),
    weekday: weekdayName(now),
    isRestDay: isRestDay(config, now),
    lastSentAt: state.lastSentAt ? new Date(state.lastSentAt).toISOString() : null,
    lastReason: state.lastReason,
    lastError: state.lastError,
    lastSkip: state.lastSkip,
    cooldownRemainingSeconds: remaining,
    nextEvents: upcomingEvents(config, state, now),
    target,
    targets: await targetList(ctx),
    weather: state.weatherCache,
  };
}

async function sendReminder(ctx, events, { test = false } = {}) {
  const now = new Date();
  const agent = await resolveTarget(ctx, { allowResume: true });
  if (agent === undefined) {
    return { ok: false, error: '没有可用的活动会话；请先打开目标对话。' };
  }

  const weather = await getWeather(ctx, false);
  const content = chooseContent(config, state);
  const prompt = buildPrompt({ config, state, events, weather, content, now, test });
  const reasons = events.map((event) => event.label).join('、');
  const message = {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: prompt }],
    source: {
      kind: 'schedule',
      form: 'notice',
      summary: `鱼的距离 · ${reasons}`.slice(0, 120),
    },
  };

  try {
    agent.followup(message);
    if (ctx.sessions !== undefined && typeof ctx.sessions.flush === 'function') {
      const acknowledged = await ctx.sessions.flush(agent.session);
      if (!acknowledged) throw new Error('会话持久化没有确认这条消息');
    }
  } catch (error) {
    return { ok: false, error: `发送到会话失败：${String(error?.message ?? error)}` };
  }

  state.lastSentAt = Date.now();
  state.lastReason = test ? '测试消息' : reasons;
  state.lastError = '';
  state.lastSkip = '';
  await persist();

  return {
    ok: true,
    sessionId: agent.session.id,
    targetTitle: targetTitle(ctx, agent),
    weather,
    content,
    prompt,
  };
}

async function fetchJson(url, timeoutMs = 8_000) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'dsh-fish-distance/1.0' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

async function loadWeather(ctx, force) {
  if (!config.weatherEnabled) {
    return { ok: false, text: '', error: '天气获取已关闭' };
  }

  const city = config.weatherCity.trim();
  const key = `${city === '' ? '__auto__' : city.toLowerCase()}|${dayKey(new Date())}`;
  const cached = state.weatherCache;
  const ttl = cached?.text ? WEATHER_TTL_MS : WEATHER_ERROR_TTL_MS;
  if (!force && cached !== null && cached !== undefined && cached.key === key && Date.now() - cached.at < ttl) {
    return cached.text
      ? { ok: true, text: cached.text }
      : { ok: false, text: '', error: cached.error || '天气获取失败' };
  }

  try {
    let text;
    if (city !== '') {
      const geo = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`);
      const place = Array.isArray(geo?.results) ? geo.results[0] : undefined;
      if (place === undefined) throw new Error(`找不到城市“${city}”`);
      const lat = place.latitude;
      const lon = place.longitude;
      const data = await fetchJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`
        + '&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
        + '&timezone=auto&forecast_days=1',
      );
      const daily = data?.daily ?? {};
      const current = data?.current ?? {};
      text = formatWeather({
        place: [place.name, place.admin1].filter(Boolean).join('·'),
        code: Array.isArray(daily.weather_code) ? daily.weather_code[0] : current.weather_code,
        min: Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : undefined,
        max: Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : undefined,
        probability: Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max[0] : undefined,
        temperature: current.temperature_2m,
      });
    } else {
      const data = await fetchJson('https://wttr.in/?format=j1&lang=zh');
      const current = Array.isArray(data?.current_condition) ? data.current_condition[0] : {};
      const today = Array.isArray(data?.weather) ? data.weather[0] : {};
      const desc = translateWeatherText(current?.lang_zh?.[0]?.value || current?.weatherDesc?.[0]?.value || '');
      const place = data?.nearest_area?.[0]?.areaName?.[0]?.value || '本地';
      const rain = Array.isArray(today?.hourly)
        ? Math.max(...today.hourly.map((hour) => Number(hour?.chanceofrain) || 0))
        : undefined;
      const parts = [place, desc];
      const min = Number(today?.mintempC);
      const max = Number(today?.maxtempC);
      if (Number.isFinite(min) && Number.isFinite(max)) parts.push(`${Math.round(min)}~${Math.round(max)}°C`);
      if (Number.isFinite(rain)) parts.push(`降水概率 ${Math.round(rain)}%`);
      const temperature = Number(current?.temp_C);
      if (Number.isFinite(temperature)) parts.push(`当前 ${Math.round(temperature)}°C`);
      text = parts.join('，');
    }

    state.weatherCache = { at: Date.now(), key, text, error: '' };
    return { ok: true, text };
  } catch (error) {
    const message = String(error?.message ?? error);
    state.weatherCache = { at: Date.now(), key, text: '', error: message };
    ctx.logger?.warn?.(`dsh-fish-distance: weather failed: ${message}`);
    return { ok: false, text: '', error: message };
  }
}

async function getWeather(ctx, force) {
  // `force` is only used by the settings-page preview; scheduled sends use the cache.
  return loadWeather(ctx, force);
}

function registerSkipTool(ctx, disposers) {
  ctx.inject(['tools'], (toolCtx) => {
    if (stopped) return;
    try {
      const dispose = toolCtx.tools.register({
        name: 'dsh_reminder_skip',
        description: '当定时提醒到达、但你判断现在不适合给主人发消息时调用。调用后本轮不要输出正文。',
        parameters: {
          type: 'object',
          properties: {
            reason: { type: 'string', description: '简短说明为什么这次不发。' },
          },
          additionalProperties: false,
        },
        output: {
          schema: {
            type: 'object',
            properties: {
              ok: { type: 'boolean' },
              skipped: { type: 'boolean' },
            },
            additionalProperties: true,
          },
          render: () => [{ type: 'text', text: '已跳过本次提醒。' }],
        },
        isConcurrencySafe: () => true,
        async execute(args) {
          const reason = typeof args?.reason === 'string' ? args.reason.slice(0, 300) : '';
          state.lastSkip = reason || '模型判断当前不适合发送';
          state.lastError = '';
          await persist();
          return { ok: true, skipped: true };
        },
      });
      disposers.push(dispose);
    } catch (error) {
      ctx.logger?.warn?.(`dsh-fish-distance: skip tool registration failed: ${String(error)}`);
    }
  });
}

function isLoopbackHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '::1') return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return match !== null
    && Number(match[1]) === 127
    && [match[2], match[3], match[4]].every((part) => Number(part) <= 255);
}

function guard(ctx, req, res) {
  try {
    const connection = ctx.get('connection');
    if (connection !== undefined && typeof connection.requestRejection === 'function') {
      const code = connection.requestRejection(req);
      if (code !== undefined && code !== null && code !== false) {
        res.statusCode = typeof code === 'number' ? code : 403;
        res.end();
        return false;
      }
    }

    const headers = req.headers || {};
    let host;
    try {
      host = new URL(`http://${String(headers.host || '')}`);
    } catch {
      res.statusCode = 403;
      res.end();
      return false;
    }
    if (!isLoopbackHostname(host.hostname)) {
      res.statusCode = 403;
      res.end();
      return false;
    }
    if (String(headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
      res.statusCode = 403;
      res.end();
      return false;
    }
    if (typeof headers.origin === 'string' && headers.origin !== '' && headers.origin !== 'null') {
      const origin = new URL(headers.origin);
      if (origin.host.toLowerCase() !== host.host.toLowerCase()) {
        res.statusCode = 403;
        res.end();
        return false;
      }
    }
    return true;
  } catch {
    res.statusCode = 403;
    res.end();
    return false;
  }
}

function sendJson(res, status, body) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function route(ctx, disposers, pathname, handler) {
  try {
    const dispose = ctx.webServer.register({
      kind: 'exact',
      path: pathname,
      handler: async (req, res) => {
        if (!guard(ctx, req, res)) return;
        try {
          await handler(req, res);
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      },
    });
    disposers.push(dispose);
  } catch (error) {
    ctx.logger?.warn?.(`dsh-fish-distance: route ${pathname} failed: ${String(error)}`);
  }
}

function registerApi(ctx, disposers) {
  route(ctx, disposers, '/dsh-fish-distance/api/config', async (req, res) => {
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, config, status: await getStatus(ctx) });
      return;
    }
    if (req.method !== 'PUT' && req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只支持 GET / PUT' });
      return;
    }
    const body = await readJsonBody(req);
    let next;
    try {
      next = normalizeConfig(body?.config ?? body);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: String(error?.message ?? error) });
      return;
    }
    config = next;
    // Recompute today's random slot against the new window. Fired keys stay,
    // so an already-delivered random message is not sent twice.
    state.random = null;
    await persist();
    sendJson(res, 200, { ok: true, config, status: await getStatus(ctx) });
  });

  route(ctx, disposers, '/dsh-fish-distance/api/status', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: '只支持 GET' });
      return;
    }
    sendJson(res, 200, await getStatus(ctx));
  });

  route(ctx, disposers, '/dsh-fish-distance/api/test', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只支持 POST' });
      return;
    }
    const result = await sendReminder(ctx, [{
      key: 'test',
      type: 'test',
      time: '',
      minutes: 0,
      label: '测试',
      dateLabel: '现在',
    }], { test: true });
    sendJson(res, result.ok ? 200 : 409, result);
  });

  route(ctx, disposers, '/dsh-fish-distance/api/weather', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: '只支持 GET' });
      return;
    }
    const force = String(req.url || '').includes('refresh=1');
    const weather = await getWeather(ctx, force);
    await persist();
    sendJson(res, 200, { ok: weather.ok, weather });
  });
}

// Re-exported for a small offline test runner; not used by the plugin loader.
export const __test = {
  defaultConfig,
  defaultState,
  normalizeConfig,
  normalizeState,
  dueEvents,
  upcomingEvents,
  chooseContent,
  buildPrompt,
};
