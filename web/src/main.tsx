import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import { App, appReady } from './App';

// A tracked link (?from=vnrock) is remembered for this visit, so a booking made
// later can say where the buyer came from (docs/spec.md 8.4).
try {
  const from = new URLSearchParams(location.search).get('from');
  if (from) sessionStorage.setItem('yrsk.from', from.slice(0, 40));
} catch {
  // storage refused: the visit simply is not counted
}

// The first screen renders once the pages it needs are here (App.tsx `appReady`); the boot
// splash in index.html covers the wait, so nothing appears half-loaded.
void appReady.then(() => {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
