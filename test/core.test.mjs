import assert from 'node:assert/strict';
import {
  defaultConfig,
  defaultState,
  normalizeConfig,
  dueEvents,
  upcomingEvents,
  chooseContent,
  buildPrompt,
  dayKey,
  splitCityHint,
  pickGeocodePlace,
  describePlace,
  ensureRandomPick,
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
  assert.deepEqual(due.map((event) => event.key), ['daily:09:00', 'wake']);
}

{
  const config = normalizeConfig({ dailyTimes: [], randomWindowStart: '00:00', randomWindowEnd: '23:59' });
  const state = defaultState();
  const events = upcomingEvents(config, state, now, 5);
  assert.ok(events.length > 0);
  assert.ok(events.some((event) => event.type === 'random'));
}

{
  // First calculation of the day is also anchored after "now", so a late
  // start never picks an already-past time.
  const config = normalizeConfig({ dailyTimes: [], randomWindowStart: '00:00', randomWindowEnd: '23:59' });
  const state = defaultState();
  const late = new Date(2026, 11, 8, 13, 0, 0);
  assert.equal(ensureRandomPick(config, state, late, 0), '13:01');
}

{
  // A saved pick that was missed while DSH was closed is replaced by a future
  // pick later the same day.
  const config = normalizeConfig({ dailyTimes: [], randomWindowStart: '00:00', randomWindowEnd: '23:59' });
  const state = defaultState();
  state.random = { date: '2026-12-08', time: '09:00' };
  const late = new Date(2026, 11, 8, 13, 0, 0);
  const picked = ensureRandomPick(config, state, late, 0);
  assert.equal(picked, '13:01');
  assert.equal(state.random.time, '13:01');
  assert.equal(dueEvents(config, state, late).some((event) => event.type === 'random'), false);
}

{
  // Within the 5-minute grace window the saved pick is kept so it can fire.
  const config = normalizeConfig({ dailyTimes: [], randomWindowStart: '00:00', randomWindowEnd: '23:59' });
  const state = defaultState();
  state.random = { date: '2026-12-08', time: '09:00' };
  const close = new Date(2026, 11, 8, 9, 3, 0);
  assert.equal(ensureRandomPick(config, state, close, 0), '09:00');
  assert.equal(dueEvents(config, state, close).some((event) => event.type === 'random'), true);
}

{
  // Once delivered, a past random pick is not replaced.
  const config = normalizeConfig({ dailyTimes: [], randomWindowStart: '00:00', randomWindowEnd: '23:59' });
  const state = defaultState();
  state.random = { date: '2026-12-08', time: '09:00' };
  state.fired = { date: '2026-12-08', keys: ['random'] };
  const late = new Date(2026, 11, 8, 13, 0, 0);
  assert.equal(ensureRandomPick(config, state, late, 0), '09:00');
}

{
  // No remaining window: skip today instead of producing an invalid time.
  const config = normalizeConfig({ dailyTimes: [], randomWindowStart: '00:00', randomWindowEnd: '23:59' });
  const state = defaultState();
  state.random = { date: '2026-12-08', time: '09:00' };
  const endOfDay = new Date(2026, 11, 8, 23, 59, 0);
  assert.equal(ensureRandomPick(config, state, endOfDay, 0), null);
  assert.equal(state.random.time, null);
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
