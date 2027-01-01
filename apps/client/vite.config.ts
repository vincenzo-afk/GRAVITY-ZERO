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
        mode !== 'production' && mode !== 'development'
          ? html.replace(/\s*<link rel="manifest"[^>]*>/, '')
          : html,
    },
    {
      // Only the CrazyGames build loads their SDK, and only it uses the entry file that talks to it.
      name: 'crazygames-page',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          mode === 'crazygames'
            ? html
                .replace(
                  '<title>',
                  '<script id="crazygames-sdk" async src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\n    <title>',
                )
                .replace('/src/main.ts', '/src/crazygames.ts')
            : html,
      },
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
