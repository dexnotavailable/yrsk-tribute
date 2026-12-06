import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function htmlMetaPlugin(isTeaser: boolean, hasPin: boolean): Plugin {
  const allowIndexing = isTeaser && !hasPin;
  const colorScheme = isTeaser ? 'dark' : 'only light';
  const dataColorScheme = isTeaser ? 'dark' : 'light';
  const themeColor = isTeaser ? '#191B20' : '#ffffff';
  const bootBg = isTeaser ? '#191B20' : '#ffffff';
  const bootColor = isTeaser ? '#F6F5F1' : '#14224a';
  const robotsMeta = allowIndexing
    ? ''
    : '\n    <meta name="robots" content="noindex, nofollow" />';

  return {
    name: 'kodomare-html-meta',
    transformIndexHtml(html) {
      return html
        .replaceAll('%ROBOTS_META%', robotsMeta)
        .replaceAll('%COLOR_SCHEME%', colorScheme)
        .replaceAll('%DATA_COLOR_SCHEME%', dataColorScheme)
        .replaceAll('%THEME_COLOR%', themeColor)
        .replaceAll('%BOOT_BG%', bootBg)
        .replaceAll('%BOOT_COLOR%', bootColor);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const isTeaser = (env.VITE_SITE_MODE ?? '').trim().toLowerCase() === 'teaser';
  const hasPin = Boolean(
    (env.VITE_PREVIEW_PIN ?? '').trim() || (env.VITE_PREVIEW_PIN_HASH ?? '').trim(),
  );

  return {
    plugins: [react(), htmlMetaPlugin(isTeaser, hasPin)],
    server: { port: 5173, strictPort: false },
    preview: { port: 4173 },
    build: { target: 'es2022', sourcemap: !isTeaser },
  };
});
