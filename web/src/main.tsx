import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import { App, appReady } from './App';
import { apiReady } from './api';

// A tracked link (?from=vnrock) is remembered for this visit, so a booking made
// later can say where the buyer came from (docs/spec.md 8.4).
try {
  const from = new URLSearchParams(location.search).get('from');
  if (from) sessionStorage.setItem('yrsk.from', from.slice(0, 40));
} catch {
  // storage refused: the visit simply is not counted
}

// The first screen renders once the pages it needs are here (App.tsx `appReady`) and the
// backend can answer (api/index.ts `apiReady`). For a teaser visitor on the real backend both
// are ready at once. The boot splash in index.html covers any wait.
void Promise.all([appReady, apiReady]).then(() => {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
