import { defineConfig } from 'vite';

// Media is served from the ariosifi R2 bucket through a same-origin path (/r2/...), so the browser
// never makes a cross-origin request and the bucket needs no CORS rule. Production does the same
// with the rewrite in ../vercel.json (or any host's reverse proxy).
const R2 = 'https://pub-d2fa6d1c290d40c29ca5098107e19ef1.r2.dev';
const proxy = { '/r2': { target: R2, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/r2/, '') } };

export default defineConfig({ server: { proxy }, preview: { proxy } });
