import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
// الوضع الافتراضي: ملف HTML واحد يعمل بالنقر المزدوج دون خادم أو إنترنت
// نسخة Cloudflare (NAWA_SERVER=1): علامات الخادم تُكتب في الملف وقت البناء بدل تعديله في كل طلب،
// فيبقى الملف كما هو ويُرسل الخادم «لم يتغير» (304) بدل 3 ميغابايت في كل فتح.
const serverMeta = { name: 'nawa-server-meta', transformIndexHtml: (html) => (process.env.NAWA_SERVER ? html.replace('<head>', '<head><meta name="nawa-server" content="1"><meta name="nawa-access" content="1">') : html) };
export default defineConfig({ base: './', plugins: [serverMeta, viteSingleFile()], assetsInclude: ['**/*.xlsx'], build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 100000000 }, server: { host: '0.0.0.0', port: 5173 } });
