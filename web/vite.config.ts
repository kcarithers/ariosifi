import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

// Media is served from the ariosifi R2 bucket through a same-origin path (/r2/...), so the browser
// never makes a cross-origin request and the bucket needs no CORS rule. Production does the same
// with the rewrite in ./vercel.json (or any host's reverse proxy).
const R2 = 'https://pub-d2fa6d1c290d40c29ca5098107e19ef1.r2.dev';
const proxy = { '/r2': { target: R2, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/r2/, '') } };

/**
 * The support / privacy address published on the info pages (Google Play links to them).
 * Kyle chose this address 2026-12-11. Leave it empty to show a highlighted "email pending" marker instead.
 */
const CONTACT_EMAIL = 'support@ariosifi.app';

/** Fills {{contact}} in the info pages with a mailto link (or the pending marker). */
const contact = (): Plugin => ({
  name: 'ariosifi-contact',
  transformIndexHtml: (html) =>
    html.replaceAll(
      '{{contact}}',
      CONTACT_EMAIL
        ? `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`
        : '<mark class="pending">[contact email pending]</mark>',
    ),
});

/**
 * The info pages describe accounts and Plus only once accounts are switched on (VITE_SUPABASE_URL set for the
 * build). Text between <!--if:accounts--> … <!--/if:accounts--> shows then; <!--if:no-accounts--> … shows before.
 */
const accountsBlocks = (on: boolean): Plugin => ({
  name: 'ariosifi-accounts-blocks',
  transformIndexHtml: (html) =>
    html
      .replace(/<!--if:(no-)?accounts-->([\s\S]*?)<!--\/if:(?:no-)?accounts-->/g, (_m, no, body) => ((!!no) !== on ? body : ''))
      .replace(on ? /Delete your data</g : /$^/, 'Delete your account<'),
});

// The app plus the public info pages Google Play links to (privacy, terms, delete data, support).
// On Vercel, cleanUrls serves /privacy from privacy.html (see vercel.json).
const pages = ['index', 'privacy', 'terms', 'delete-data', 'support'];

export default defineConfig(({ mode }) => {
  const accounts = !!(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL);
  return {
  server: { proxy },
  preview: { proxy },
  plugins: [contact(), accountsBlocks(accounts)],
  build: { rollupOptions: { input: Object.fromEntries(pages.map((p) => [p, fileURLToPath(new URL(`./${p}.html`, import.meta.url))])) } },
};
});
