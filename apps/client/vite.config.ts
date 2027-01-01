import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 5500 },
  plugins: [
    {
      // Inside a portal's frame the game cannot be installed as an app, so it needs no manifest.
      name: 'portal-page',
      transformIndexHtml: (html) =>
        mode === 'portal' ? html.replace(/\s*<link rel="manifest"[^>]*>/, '') : html,
    },
    {
      // Multiplayer works in development too, on the same port as the page.
      name: 'races',
      apply: 'serve',
      async configureServer(s) {
        if (!s.httpServer) return;
        const file = fileURLToPath(new URL('../../server/socket.ts', import.meta.url));
        const { attachRaces } = (await s.ssrLoadModule(file)) as typeof import('../../server/socket');
        attachRaces(s.httpServer as Parameters<typeof attachRaces>[0]);
      },
    },
  ],
}));
