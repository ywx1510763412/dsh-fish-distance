import assert from 'node:assert/strict';

let loaded;
let registered;

const ReactStub = {
  memo: (component) => component,
  createElement: () => null,
  useState: () => [null, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: () => ({ current: null }),
};

globalThis.window = {
  __ModuleLoader__: {
    load(options) {
      loaded = options;
    },
  },
};

globalThis.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, textContent: '' }),
  head: { appendChild: () => {} },
};

await import('../lib/client.js');

assert.ok(loaded, 'module loader called');
assert.equal(loaded.id, 'dsh-fish-distance');
const exports = loaded.factory((name) => {
  assert.equal(name, 'react');
  return ReactStub;
});
assert.equal(typeof exports.apply, 'function');
assert.deepEqual(exports.inject, ['slots']);

const ctx = {
  slots: {
    inject(name, callback) {
      assert.equal(name, 'settings.section');
      callback();
    },
    register(options, component) {
      registered = { options, component };
      return () => {};
    },
  },
};

exports.apply(ctx);
assert.ok(registered);
assert.equal(registered.options.id, 'dsh-fish-distance');
assert.equal(registered.options.order, 40);
assert.equal(registered.options.label(), '鱼的距离');
assert.equal(typeof registered.component, 'function');
console.log('client tests passed');
