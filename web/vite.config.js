import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev: the frontend runs on http://127.0.0.1:5173 and forwards /api and
// /s to the API on http://127.0.0.1:4000.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      // trailing slash: only /s/<token> share links, not /src/... modules
      '/s/': 'http://127.0.0.1:4000',
    },
  },
});
