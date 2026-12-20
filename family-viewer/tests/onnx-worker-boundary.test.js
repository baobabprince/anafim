import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('the published ONNX proxy dispatcher is installed only in its dedicated worker', async () => {
  const docs = new URL('../../docs/', import.meta.url);
  const html = await readFile(new URL('index.html', docs), 'utf8');
  const [, entry] = html.match(/src="\/anafim\/(assets\/index-[^"]+\.js)"/);
  const app = await readFile(new URL(entry, docs), 'utf8');
  const [, chunk] = app.match(/import\("\.\/(transformers\.web-[^"]+\.js)"\)/);
  const bundle = await readFile(new URL(`assets/${chunk}`, docs));
  const moduleUrl = `data:text/javascript;base64,${bundle.toString('base64')}`;

  // This test file runs in its own Node process. Only check handler registration;
  // no model, WASM initialization, or window messages are needed.
  const existingHandler = () => {};
  globalThis.self = globalThis;
  globalThis.window = globalThis;
  globalThis.name = 'ort-wasm-proxy-worker';
  globalThis.onmessage = existingHandler;
  await import(`${moduleUrl}#window`);
  assert.equal(globalThis.onmessage, existingHandler);

  delete globalThis.window;
  class DedicatedWorkerGlobalScope {}
  globalThis.DedicatedWorkerGlobalScope = DedicatedWorkerGlobalScope;
  Object.setPrototypeOf(globalThis, DedicatedWorkerGlobalScope.prototype);
  globalThis.name = 'other-worker';
  await import(`${moduleUrl}#other-worker`);
  assert.equal(globalThis.onmessage, existingHandler);

  globalThis.name = 'ort-wasm-proxy-worker';
  await import(`${moduleUrl}#proxy-worker`);
  assert.equal(typeof globalThis.onmessage, 'function');
  assert.notEqual(globalThis.onmessage, existingHandler);
});
