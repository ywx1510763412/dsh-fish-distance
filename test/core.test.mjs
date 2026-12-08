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
console.log('core tests passed');
