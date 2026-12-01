import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The site talks to the server through one address, set in an env file later.
// Nothing here knows the domain.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: false },
  preview: { port: 4173 },
  build: { target: 'es2022', sourcemap: true },
});
