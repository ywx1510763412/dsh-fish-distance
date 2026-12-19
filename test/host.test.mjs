import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-fish-distance-test-'));
process.env.DSH_HOME = home;

const { apply } = await import('../lib/index.js');

let capturedMessage;
let routeConfig;
let routeTest;
let toolDefinition;

const agent = {
  session: { id: 'session-test', header: { cwd: 'C:/tmp' } },
  followup(message) {
    capturedMessage = message;
  },
};

const toolCtx = {
  tools: {
    register(definition) {
      toolDefinition = definition;
      return () => {};
    },
  },
};

const ctx = {
  logger: { info() {}, warn() {} },
  effect(fn) {
    fn();
  },
  get(name) {
    if (name === 'connection') return undefined;
    if (name === 'sessionTitle') return undefined;
    if (name === 'sessionController') return undefined;
    return undefined;
  },
  inject(_names, callback) {
    callback(toolCtx);
  },
  agents: {
    get() {
      return undefined;
    },
    roots() {
      return [agent];
    },
  },
  sessions: {
    async flush() {
      return true;
    },
  },
  webServer: {
    register(route) {
      if (route.path === '/dsh-fish-distance/api/config') routeConfig = route.handler;
      if (route.path === '/dsh-fish-distance/api/test') routeTest = route.handler;
      return () => {};
    },
  },
};

function request(method, body) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = method;
  req.url = '/';
  req.headers = { host: '127.0.0.1:1234' };
  return req;
}

function response() {
  return {
    statusCode: 0,
    headers: {},
    headersSent: false,
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
    },
    end(body) {
      this.body = body;
      this.headersSent = true;
    },
  };
}

apply(ctx);
await new Promise((resolve) => setTimeout(resolve, 100));
assert.ok(routeConfig, 'config route registered');
assert.ok(routeTest, 'test route registered');
assert.ok(toolDefinition, 'skip tool registered');
assert.equal(toolDefinition.name, 'dsh_reminder_skip');

{
  const res = response();
  await routeConfig(request('GET'), res);
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.equal(body.config.enabled, false);
  assert.ok(body.status);
}

{
  const res = response();
  await routeConfig(request('PUT', {
    config: {
      enabled: true,
      weatherEnabled: false,
      dailyTimes: [],
      contents: ['测试内容'],
      cooldownMinutes: 0,
      modelDecides: false,
      restDays: [0],
      schedule: {
        wake: { enabled: true, time: '09:00' },
        offWork: { enabled: false, time: '18:00' },
        rest: { enabled: false, time: '23:00' },
      },
    },
  }), res);
  assert.equal(res.statusCode, 200, res.body);
  const body = JSON.parse(res.body);
  assert.equal(body.config.enabled, true);
  assert.equal(body.config.contents[0], '测试内容');
  assert.equal(body.config.weatherEnabled, false);
}

{
  // A configured target that is not live must fail loudly instead of falling
  // back to another conversation.
  const res = response();
  await routeConfig(request('PUT', {
    config: {
      enabled: true,
      weatherEnabled: false,
      dailyTimes: [],
      contents: ['测试内容'],
      cooldownMinutes: 0,
      modelDecides: false,
      restDays: [0],
      targetSessionId: 'session-missing',
      schedule: {
        wake: { enabled: true, time: '09:00' },
        offWork: { enabled: false, time: '18:00' },
        rest: { enabled: false, time: '23:00' },
      },
    },
  }), res);
  assert.equal(res.statusCode, 200, res.body);
}

{
  const res = response();
  await routeTest(request('POST', {}), res);
  assert.equal(res.statusCode, 409, res.body);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, false);
  assert.ok(body.error.includes('目标会话不可用'), body.error);
}

{
  // Clear the target so the remaining test exercises the automatic mode.
  const res = response();
  await routeConfig(request('PUT', {
    config: {
      enabled: true,
      weatherEnabled: false,
      dailyTimes: [],
      contents: ['测试内容'],
      cooldownMinutes: 0,
      modelDecides: false,
      restDays: [0],
      targetSessionId: '',
      schedule: {
        wake: { enabled: true, time: '09:00' },
        offWork: { enabled: false, time: '18:00' },
        rest: { enabled: false, time: '23:00' },
      },
    },
  }), res);
  assert.equal(res.statusCode, 200, res.body);
}

{
  const res = response();
  await routeTest(request('POST', {}), res);
  assert.equal(res.statusCode, 200, res.body);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.equal(body.sessionId, 'session-test');
  assert.ok(capturedMessage);
  assert.equal(capturedMessage.role, 'user');
  assert.equal(capturedMessage.source.kind, 'schedule');
  assert.ok(capturedMessage.content[0].text.includes('[鱼的距离]'));
  assert.ok(capturedMessage.content[0].text.includes('测试内容'));
  assert.ok(capturedMessage.content[0].text.includes('测试消息'));
}

{
  // Bridge mode: deliver into the bridge's current QQ session instead of
  // calling agent.followup directly, and follow the session id it reports.
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init };
    return { ok: true, status: 200, json: async () => ({ ok: true, sessionId: 'session-bridge', queued: true }) };
  };
  try {
    const putRes = response();
    await routeConfig(request('PUT', {
      config: {
        enabled: true,
        weatherEnabled: false,
        dailyTimes: [],
        contents: ['测试内容'],
        cooldownMinutes: 0,
        modelDecides: false,
        restDays: [0],
        targetSessionId: 'session-bridge-old',
        bridgeUrl: 'http://127.0.0.1:3100/',
        bridgeToken: 'secret-token',
        schedule: {
          wake: { enabled: true, time: '09:00' },
          offWork: { enabled: false, time: '18:00' },
          rest: { enabled: false, time: '23:00' },
        },
      },
    }), putRes);
    assert.equal(putRes.statusCode, 200, putRes.body);
    const saved = JSON.parse(putRes.body);
    assert.equal(saved.config.bridgeUrl, 'http://127.0.0.1:3100/');
    assert.equal(saved.config.bridgeToken, 'secret-token');

    const testRes = response();
    await routeTest(request('POST', {}), testRes);
    assert.equal(testRes.statusCode, 200, testRes.body);
    const body = JSON.parse(testRes.body);
    assert.equal(body.ok, true);
    assert.equal(body.sessionId, 'session-bridge');
    assert.ok(body.targetTitle.includes('SurfCore 桥接'));
    assert.ok(captured, 'bridge was called');
    assert.equal(captured.url, 'http://127.0.0.1:3100/api/fish-distance/wake');
    assert.equal(captured.init.method, 'POST');
    assert.equal(captured.init.headers['x-console-token'], 'secret-token');
    const sent = JSON.parse(captured.init.body);
    assert.equal(sent.sessionId, 'session-bridge-old');
    assert.equal(sent.test, true);
    assert.ok(sent.prompt.includes('[鱼的距离 · 到点提醒]'));
    assert.ok(sent.prompt.includes('测试消息'));
    assert.ok(!sent.prompt.includes('要发给主人的消息：'));

    const after = response();
    await routeConfig(request('GET'), after);
    const cfgNow = JSON.parse(after.body);
    assert.equal(cfgNow.config.targetSessionId, 'session-bridge', 'plugin follows the session reported by the bridge');

    // A refusal from the bridge is surfaced as an error, not swallowed.
    globalThis.fetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ ok: false, code: 'BUSY', error: 'QQ 会话正在处理上一轮，请稍后重试' }),
    });
    const failedRes = response();
    await routeTest(request('POST', {}), failedRes);
    assert.equal(failedRes.statusCode, 409);
    const failed = JSON.parse(failedRes.body);
    assert.equal(failed.ok, false);
    assert.ok(failed.error.includes('桥接到 QQ 会话失败'));
    assert.ok(failed.error.includes('正在处理上一轮'));
  } finally {
    globalThis.fetch = originalFetch;
  }
}

{
  const configFile = path.join(home, 'dsh-fish-distance.json');
  const saved = JSON.parse(await fs.readFile(configFile, 'utf8'));
  assert.equal(saved.config.enabled, true);
  assert.equal(saved.config.weatherEnabled, false);
  // Atomic writes keep the previous good copy as .bak.
  const backup = JSON.parse(await fs.readFile(`${configFile}.bak`, 'utf8'));
  assert.ok(backup.config, 'backup config exists');
}

await fs.rm(home, { recursive: true, force: true });
console.log('host tests passed');
