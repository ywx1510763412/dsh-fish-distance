import assert from 'node:assert/strict';
import {
  defaultConfig,
  defaultState,
  normalizeConfig,
  normalizeState,
  dueEvents,
  upcomingEvents,
  chooseContent,
  buildPrompt,
  dayKey,
  splitCityHint,
  pickGeocodePlace,
  describePlace,
  ensureRandomPlan,
  plannedRandomCount,
  appendHistory,
} from '../lib/core.js';

const now = new Date(2026, 11, 8, 9, 3, 0); // Tuesday 2026-12-08 09:03

{
  const config = normalizeConfig({
    dailyTimes: ['09:00'],
    schedule: {
      wake: { enabled: true, time: '09:00' },
      offWork: { enabled: false, time: '18:00' },
      rest: { enabled: false, time: '23:00' },
    },
    restDays: [0],
  });
  const state = defaultState();
  const due = dueEvents(config, state, now);
  assert.deepEqual(due.map((event) => event.key), ['daily:09:00', 'schedule:wake']);
}

{
  const config = normalizeConfig({});
  const state = defaultState();
  const events = upcomingEvents(config, state, now, 5);
  assert.ok(events.length > 0);
  assert.ok(events.some((event) => event.type === 'random'));
}

{
  // Old three-row schedule objects migrate to the editable list.
  const config = normalizeConfig({
    schedule: {
      wake: { enabled: true, time: '08:30' },
      offWork: { enabled: false, time: '17:30' },
      rest: { enabled: true, time: '22:30' },
    },
  });
  assert.equal(config.scheduleItems.length, 3);
  assert.deepEqual(config.scheduleItems.map((item) => item.id), ['wake', 'offWork', 'rest']);
  assert.equal(config.scheduleItems[0].time, '08:30');
  assert.equal(config.scheduleItems[1].enabled, false);
}

{
  // Custom rows keep their id/label/order; duplicate ids are disambiguated.
  const config = normalizeConfig({
    scheduleItems: [
      { id: 'wake', label: '起床', time: '08:00', enabled: true },
      { id: 'wake', label: '午休', time: '13:00', enabled: true },
      { id: 'custom-1', label: '遛狗', time: '19:00', enabled: false },
    ],
  });
  assert.equal(config.scheduleItems.length, 3);
  assert.notEqual(config.scheduleItems[0].id, config.scheduleItems[1].id);
  assert.equal(config.scheduleItems[1].label, '午休');
  assert.equal(config.scheduleItems[2].label, '遛狗');
}

{
  // Fixed-time events can be caught up inside the configured window.
  const config = normalizeConfig({
    dailyTimes: ['09:00'],
    catchUpMinutes: 30,
    scheduleItems: [],
  });
  const state = defaultState();
  const late = dueEvents(config, state, new Date(2026, 11, 8, 9, 20, 0));
  assert.equal(late.length, 1);
  assert.equal(late[0].late, true);
  const tooLate = dueEvents(config, state, new Date(2026, 11, 8, 9, 40, 0));
  assert.equal(tooLate.length, 0);
}

{
  // History is normalized, newest-first, and capped.
  const state = defaultState();
  appendHistory(state, { status: 'sent', reason: '起床', target: 's1', content: '早安' }, 1000);
  appendHistory(state, { status: 'failed', reason: '下班', error: '目标不可用' }, 2000);
  assert.equal(state.history.length, 2);
  assert.equal(state.history[0].status, 'failed');
  assert.equal(state.history[1].status, 'sent');
  for (let i = 0; i < 120; i += 1) {
    appendHistory(state, { status: 'sent', reason: 'x' }, 3000 + i);
  }
  assert.equal(state.history.length, 100);
  const normalized = normalizeState({ history: [{ at: 1, status: 'bad' }, { at: 2, status: 'sent', reason: 'ok' }] });
  assert.equal(normalized.history.length, 1);
  assert.equal(normalized.history[0].reason, 'ok');
}

{
  // Multiple enabled ranges, each with a draw count, are interleaved and then
  // cut by the daily total cap. Times must be unique.
  const config = normalizeConfig({
    scheduleItems: [],
    randomWindows: [
      { id: 'a', start: '09:00', end: '09:10', draws: 3, enabled: true },
      { id: 'b', start: '14:00', end: '14:10', draws: 2, enabled: true },
    ],
    randomDailyLimitEnabled: true,
    randomDailyLimit: 3,
  });
  assert.equal(plannedRandomCount(config), 3);
  const state = defaultState();
  const times = ensureRandomPlan(config, state, new Date(2026, 11, 8, 0, 30, 0), () => 0);
  assert.equal(times.length, 3);
  assert.equal(new Set(times).size, 3);
  assert.deepEqual(times, ['09:00', '09:01', '14:00']);
}

{
  // The daily cap is optional; disabling it uses the sum of per-range draws.
  const config = normalizeConfig({
    scheduleItems: [],
    randomWindows: [
      { id: 'a', start: '09:00', end: '10:00', draws: 2, enabled: true },
      { id: 'b', start: '14:00', end: '15:00', draws: 2, enabled: true },
    ],
    randomDailyLimitEnabled: false,
  });
  assert.equal(plannedRandomCount(config), 4);
}

{
  // A plan reset after a config save still respects draws already delivered
  // today and does not reuse an already-sent minute.
  const config = normalizeConfig({
    scheduleItems: [],
    randomWindows: [{ start: '00:00', end: '23:59', draws: 3 }],
    randomDailyLimitEnabled: true,
    randomDailyLimit: 3,
  });
  const state = defaultState();
  state.fired = { date: '2026-12-08', keys: ['random:09:00'] };
  const times = ensureRandomPlan(config, state, new Date(2026, 11, 8, 10, 0, 0), () => 0);
  assert.equal(times.length, 2);
  assert.ok(!times.includes('09:00'));
}

{
  // A tiny range fills only its available unique minutes.
  const config = normalizeConfig({
    scheduleItems: [],
    randomWindows: [{ id: 'tiny', start: '09:00', end: '09:02', draws: 8, enabled: true }],
    randomDailyLimitEnabled: false,
  });
  const state = defaultState();
  const times = ensureRandomPlan(config, state, new Date(2026, 11, 8, 0, 30, 0), () => 0);
  assert.deepEqual(times, ['09:00', '09:01', '09:02']);
}

{
  // First calculation of the day is anchored after "now", so a late start
  // never picks an already-past time.
  const config = normalizeConfig({ scheduleItems: [], randomWindows: [{ start: '00:00', end: '23:59', draws: 1 }] });
  const state = defaultState();
  const late = new Date(2026, 11, 8, 13, 0, 0);
  assert.deepEqual(ensureRandomPlan(config, state, late, () => 0), ['13:01']);
}

{
  // A saved plan entry missed while DSH was closed is replaced by a future time.
  const config = normalizeConfig({ scheduleItems: [], randomWindows: [{ start: '00:00', end: '23:59', draws: 1 }] });
  const state = defaultState();
  state.randomPlan = { date: '2026-12-08', times: ['09:00'] };
  const late = new Date(2026, 11, 8, 13, 0, 0);
  assert.deepEqual(ensureRandomPlan(config, state, late, () => 0), ['13:01']);
  assert.equal(dueEvents(config, state, late).some((event) => event.type === 'random'), false);
}

{
  // Within the 5-minute grace window the saved plan entry is kept so it can fire.
  const config = normalizeConfig({ scheduleItems: [], randomWindows: [{ start: '00:00', end: '23:59', draws: 1 }] });
  const state = defaultState();
  state.randomPlan = { date: '2026-12-08', times: ['09:00'] };
  const close = new Date(2026, 11, 8, 9, 3, 0);
  assert.deepEqual(ensureRandomPlan(config, state, close, () => 0), ['09:00']);
  assert.equal(dueEvents(config, state, close).some((event) => event.type === 'random'), true);
}

{
  // Once delivered, a past plan entry is not replaced.
  const config = normalizeConfig({ scheduleItems: [], randomWindows: [{ start: '00:00', end: '23:59', draws: 1 }] });
  const state = defaultState();
  state.randomPlan = { date: '2026-12-08', times: ['09:00'] };
  state.fired = { date: '2026-12-08', keys: ['random:09:00'] };
  const late = new Date(2026, 11, 8, 13, 0, 0);
  assert.deepEqual(ensureRandomPlan(config, state, late, () => 0), ['09:00']);
}

{
  // No remaining window: drop the unfired entry instead of producing an invalid time.
  const config = normalizeConfig({ scheduleItems: [], randomWindows: [{ start: '00:00', end: '23:59', draws: 1 }] });
  const state = defaultState();
  state.randomPlan = { date: '2026-12-08', times: ['09:00'] };
  const endOfDay = new Date(2026, 11, 8, 23, 59, 0);
  assert.deepEqual(ensureRandomPlan(config, state, endOfDay, () => 0), []);
}

{
  // Old single-window config and old state migrate without losing the fired key.
  const config = normalizeConfig({ randomWindowStart: '08:00', randomWindowEnd: '10:00' });
  assert.equal(config.randomWindows.length, 1);
  assert.equal(config.randomWindows[0].start, '08:00');
  const state = normalizeState({
    random: { date: '2026-12-08', time: '09:00' },
    fired: { date: '2026-12-08', keys: ['random'] },
  });
  assert.deepEqual(state.randomPlan, { date: '2026-12-08', times: ['09:00'] });
  assert.deepEqual(state.fired.keys, ['random:09:00']);
}

{
  const config = normalizeConfig({ contents: ['A', 'B', 'C'], contentMode: 'rotate' });
  const state = defaultState();
  assert.equal(chooseContent(config, state, 0).text, 'A');
  assert.equal(chooseContent(config, state, 0).text, 'B');
  assert.equal(chooseContent(config, state, 0).text, 'C');
  assert.equal(chooseContent(config, state, 0).text, 'A');
}

{
  const config = normalizeConfig({
    contents: ['早安'],
    restDays: [0],
    schedule: { wake: { enabled: true, time: '09:00' }, offWork: { enabled: false, time: '18:00' }, rest: { enabled: false, time: '23:00' } },
  });
  const state = defaultState();
  const restNow = new Date(2026, 11, 13, 9, 3, 0); // Sunday
  const prompt = buildPrompt({
    config,
    state,
    events: [{ key: 'wake', type: 'wake', time: '09:00', minutes: 540, label: '起床', dateLabel: '今天' }],
    weather: { ok: true, text: '上海，多云，18~24°C' },
    content: { text: '早安', list: ['早安'], index: 0 },
    now: restNow,
  });
  assert.ok(prompt.includes('休息日'));
  assert.ok(prompt.includes('自行判断'));
  assert.ok(prompt.includes('上海'));
  assert.ok(prompt.includes('dsh_reminder_skip'));
}

{
  const config = normalizeConfig({ dailyTimes: ['09:00'], restDays: [0] });
  const state = defaultState();
  const prompt = buildPrompt({
    config,
    state,
    events: [{ key: 'daily:09:00', type: 'daily', time: '09:00', minutes: 540, label: '每日 09:00', dateLabel: '今天' }],
    weather: { ok: false, error: '网络错误' },
    content: { text: '你好', list: ['你好'], index: 0 },
    now,
  });
  assert.ok(prompt.includes('工作日'));
  assert.ok(prompt.includes('请现在主动'));
  assert.ok(!prompt.includes('自行判断'));
}

{
  assert.throws(() => normalizeConfig({ dailyTimes: ['25:00'] }), /HH:mm/);
  assert.throws(() => normalizeConfig({ randomWindowStart: '10:00', randomWindowEnd: '09:00' }), /早于/);
  assert.throws(() => normalizeConfig({ cooldownMinutes: 9999 }), /0–1440/);
}

assert.equal(dayKey(now), '2026-12-08');

{
  assert.deepEqual(splitCityHint('平阳,浙江'), { name: '平阳', hints: ['浙江'] });
  assert.deepEqual(splitCityHint(' 温州市 '), { name: '温州市', hints: [] });
  assert.deepEqual(splitCityHint('平阳、浙江'), { name: '平阳', hints: ['浙江'] });
  assert.deepEqual(splitCityHint(''), { name: '', hints: [] });
}

{
  const places = [
    { name: '平阳', admin1: '黑龙江', admin2: '齐齐哈尔', latitude: 47.1, longitude: 123.5 },
    { name: '平阳', admin1: '浙江', admin2: '温州', latitude: 27.6, longitude: 120.5 },
  ];
  const ambiguous = pickGeocodePlace(places, []);
  assert.equal(ambiguous.place, undefined);
  assert.equal(ambiguous.ambiguous, true);
  assert.equal(ambiguous.candidates.length, 2);

  const hinted = pickGeocodePlace(places, ['浙江']);
  assert.equal(hinted.place?.admin1, '浙江');

  const missing = pickGeocodePlace(places, ['福建']);
  assert.equal(missing.place, undefined);
  assert.equal(missing.noMatch, true);

  const empty = pickGeocodePlace([], []);
  assert.equal(empty.place, undefined);
  assert.equal(empty.candidates.length, 0);

  // A populated city dominates villages with the same name.
  const shanghai = pickGeocodePlace([
    { name: '上海', admin1: '上海市', population: 24_870_000, latitude: 31.2, longitude: 121.5 },
    { name: '上海', admin1: '浙江', admin2: '绍兴市', latitude: 29.9, longitude: 120.5 },
  ], []);
  assert.equal(shanghai.place?.admin1, '上海市');
  assert.equal(shanghai.ambiguous, false);
}

{
  assert.equal(describePlace({ name: '温州市', admin1: '浙江' }), '温州市·浙江');
  assert.equal(describePlace({ name: '平阳', admin1: '浙江', admin2: '温州' }), '平阳·温州·浙江');
  assert.equal(describePlace({ name: '温州市', admin1: '浙江', admin2: '浙江' }), '温州市·浙江');
  assert.equal(describePlace(null), '');
}

console.log('core tests passed');
