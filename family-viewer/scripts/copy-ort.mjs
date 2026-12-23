// Copies the ONNX runtime files that Transformers.js needs into dist/ort/,
// so the site serves them itself instead of loading them from a CDN.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const src = 'node_modules/@huggingface/transformers/dist';
const dest = 'dist/ort';
mkdirSync(dest, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
  cpSync(`${src}/${f}`, `${dest}/${f}`);
}
console.log('copied ONNX runtime to', dest);

// Vite also emits the ONNX wasm into dist/assets/ (referenced by
// Transformers.js), but ort-config.js points the runtime at dist/ort/,
// so the bundled copy is never loaded. Remove it to avoid shipping
// the same 21MB file twice.
for (const f of readdirSync('dist/assets')) {
  if (/^ort-wasm.*\.wasm$/.test(f)) {
    rmSync(`dist/assets/${f}`);
    console.log('removed duplicate bundled wasm', f);
  }
}
