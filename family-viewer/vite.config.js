import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data: https://*.supabase.co wss://*.supabase.co https://generativelanguage.googleapis.com https://openrouter.ai https://huggingface.co https://*.huggingface.co https://*.hf.co http://localhost:11434 http://127.0.0.1:11434",
  "worker-src 'self' blob:",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

function productionCspPlugin() {
  return {
    name: 'anafim-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) return html;
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`,
      );
    },
  };
}

function onnxProxyWorkerGuard() {
  return {
    name: 'anafim-onnx-proxy-worker-guard',
    transform(code, id) {
      if (!id.split('?', 1)[0].endsWith('/onnxruntime-web/dist/ort.bundle.min.mjs')) return;

      // The locked ONNX browser build checks only self.name, which a Window also has.
      // Dedicated workers receive messages through their creator's Worker object.
      const nameCheck = /("ort-wasm-proxy-worker",\w+=)(globalThis\.self\?\.name===\w+);/g;
      if ([...code.matchAll(nameCheck)].length !== 1) {
        this.error('ONNX proxy worker guard no longer matches; verify the dispatcher before updating the runtime.');
      }
      return code.replace(nameCheck,
        '$1typeof DedicatedWorkerGlobalScope!=="undefined"&&globalThis instanceof DedicatedWorkerGlobalScope&&$2;');
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (key) {
    let safe = /^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(key);
    if (!safe) {
      try {
        safe = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon';
      } catch {}
    }
    if (!safe) {
      throw new Error('Cloud configuration must contain only a public publishable/anon key. Server secrets must never be bundled.');
    }
  }
  return {
    base: '/anafim/',
    plugins: [react(), productionCspPlugin(), onnxProxyWorkerGuard()],
    // Let the transform guard the runtime in dev as well as production.
    optimizeDeps: { exclude: ['onnxruntime-web'] },
    server: {
      host: '0.0.0.0',
      allowedHosts: true,
      port: 5173,
    },
    preview: {
      host: '0.0.0.0',
      allowedHosts: true,
    },
  };
});
