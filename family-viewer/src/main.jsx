import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { I18nProvider } from './i18n/I18nContext.jsx';
import { initI18n } from './i18n/index.js';
import { clearSharedExport, loadSharedExport } from './baobab-shared-storage.js';
import './styles.css';
import './family.css';
import './ancestry.css';
import './cloud.css';
import './i18n/i18n.css';

// Older Anafim exports do not record which saved file authorized the transfer.
{
  const shared = loadSharedExport();
  if (shared?.source === 'anafim' && !shared.meta?.fileId) clearSharedExport();
}

initI18n();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);

if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    const base = import.meta.env?.BASE_URL || '/';
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {});
  });
}
