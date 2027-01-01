import { createHash } from 'node:crypto';
import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const SITE = 'https://vincenzo-afk.github.io/GRAVITY-ZERO/';
const ABOUT = 'Race at 300 km/h on floors, walls and ceilings. You choose which way is down.';

/** Keeps the whole game on the device, so that it starts without a connection. */
const worker = (
  files: string[],
) => `const NAME = 'gz-${createHash('sha256').update(files.join()).digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify(files)};
addEventListener('install', (e) => {
  skipWaiting();
  e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)));
});
addEventListener('activate', (e) =>
  e.waitUntil(
    caches.keys().then((all) =>
      Promise.all(all.filter((n) => n.startsWith('gz-') && n !== NAME).map((n) => caches.delete(n))),
    ),
  ),
);
addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  // The page itself comes from the network when there is one, so that updates arrive. The rest never changes.
  if (request.mode === 'navigate') e.respondWith(fetch(request).catch(() => caches.match('./')));
  else e.respondWith(caches.match(request).then((r) => r ?? fetch(request)));
});
`;

export default defineConfig(({ mode }) => ({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 5500 },
  plugins: [
    {
      // Inside a portal's frame the game cannot be installed as an app, so it needs no manifest.
      name: 'portal-page',
      transformIndexHtml: (html) =>
        mode === 'portal' || mode === 'crazygames' ? html.replace(/\s*<link rel="manifest"[^>]*>/, '') : html,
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
      // The public web page: installable, playable offline and with a picture when someone shares it.
      name: 'site-page',
      transformIndexHtml: (html) =>
        mode === 'site'
          ? html.replace(
              '</head>',
              `  <link rel="canonical" href="${SITE}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="GRAVITY ZERO" />
    <meta property="og:description" content="${ABOUT}" />
    <meta property="og:url" content="${SITE}" />
    <meta property="og:image" content="${SITE}cover.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <script>
      if ('serviceWorker' in navigator)
        addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
    </script>
  </head>`,
            )
          : html,
      writeBundle(options, bundle) {
        if (mode !== 'site') return;
        const from = (path: string) => fileURLToPath(new URL(path, import.meta.url));
        copyFileSync(from('../../store-assets/gamejolt/cover.jpg'), join(options.dir!, 'cover.jpg'));
        const built = Object.keys(bundle).filter((f) => f !== 'index.html');
        const files = ['./', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', ...built];
        writeFileSync(join(options.dir!, 'sw.js'), worker(files));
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
