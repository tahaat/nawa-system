# نشر «نَسيج» على Cloudflare (للموبايل والآيباد)

الفكرة: Worker واحد يخدم الواجهة وقاعدة البيانات (D1)، وتحميه بوابة **Cloudflare Access**؛ فيدخل الموظف ببريده ويرى ما تسمح به صلاحياته فقط.
نسخة الكمبيوتر (مزامنة OneDrive) تبقى كما هي على GitHub Pages.

## 1) الحساب والأدوات
1. أنشئ حساب Cloudflare مجانياً (من موقعهم، بنفسك).
2. على جهازك (يلزم Node 20+):
   ```
   git clone https://github.com/tahaat/nawa-system && cd nawa-system
   npm install
   npx wrangler login
   ```

## 2) قاعدة البيانات
```
npx wrangler d1 create naseej
```
انسخ `database_id` الظاهر وضعه في `wrangler.toml` مكان «ضع-معرّف-القاعدة-هنا»، ثم:
```
npx wrangler d1 execute naseej --remote --file=worker/schema.sql
```

## 3) بوابة Access (Zero Trust)
1. لوحة Cloudflare ▸ **Zero Trust** ▸ اختر اسم الفريق (يصبح `اسمك.cloudflareaccess.com`) ▸ الخطة المجانية.
2. **Settings ▸ Authentication ▸ Login methods**: أضف **One-time PIN** (رمز يصل للبريد) — أو **Microsoft Entra ID** لاحقاً لربط مجموعات M365.
3. بعد نشر الـ Worker (الخطوة 4): **Access ▸ Applications ▸ Add ▸ Self-hosted** على نطاق الـ Worker (`naseej.nawaculture.workers.dev`)، من تبويب Workers عند الإنشاء، وأضف سياسة Allow لبريد كل موظف (أو نطاق `@nawaculture.org`).
4. من صفحة التطبيق انسخ **Application Audience (AUD) Tag**.

## 4) النشر
**الطريقة المعتمدة (GitHub Actions):** كل `git push` إلى `main` ينشر تلقائياً عبر `.github/workflows/cloudflare.yml`.
1. Cloudflare ▸ My Profile ▸ API Tokens ▸ قالب **Edit Cloudflare Workers** ▸ انسخ الرمز (لا تلصقه في أي محادثة).
2. GitHub ▸ المستودع ▸ Settings ▸ Secrets and variables ▸ Actions ▸ سر باسم `CLOUDFLARE_API_TOKEN`.
3. إن شككت بتسرّب الرمز: **Roll** من Cloudflare ثم حدّث السر.

(يدوياً عند الحاجة: `npm run build && npx wrangler deploy`.)

ثم من لوحة Cloudflare ▸ Workers & Pages ▸ naseej ▸ **Settings ▸ Variables and secrets** أضف (تبقى محفوظة بين عمليات النشر لأن `keep_vars=true`):

| المتغير | القيمة الحالية |
|---|---|
| `TEAM_DOMAIN` | `nawaculture.cloudflareaccess.com` |
| `POLICY_AUD` | الـ AUD Tag من الخطوة 3 (تطبيق Access ▸ Additional settings) |
| `ADMIN_EMAIL` | `t.abunimer@nawaculture.org,Tahaana96@gmail.com` (يُنشأ كل منهما مديراً عند أول دخول) |

> لا تضع `DEV_EMAIL` في الإنتاج أبداً؛ هو للتطوير المحلي فقط (`.dev.vars`).
> لا تكتب قيم هذه المتغيرات في المستودع العام.

**الرابط الحالي:** `https://naseej.nawaculture.workers.dev` (النطاق الفرعي `nawaculture.workers.dev` يخص الحساب كله؛ تغييره يوقف الرابط القديم فوراً ويحتاج دقائق للانتشار).
اسم المؤسسة في صفحة الدخول: Zero Trust ▸ Reusable components ▸ Custom pages ▸ Access login page.

## 5) الاستخدام
- افتح رابط الـ Worker ◂ أدخل بريدك ◂ يصلك رمز ◂ تدخل.
- من «المستخدمون» أضف الموظفين **بالبريد** مع الدور والتكليفات (مشروع + مركز + فترة).
- من لم يُضَف يرى رسالة «حسابك غير مُضاف».
- تحديث النظام: `git push` فقط (النشر تلقائي عبر GitHub Actions).

## تجربة محلية
```
printf 'DEV_EMAIL=admin@test.local\nADMIN_EMAIL=admin@test.local\n' > .dev.vars
npx wrangler d1 execute naseej --local --file=worker/schema.sql
npx wrangler dev --local --port 8799
node test/worker_api.mjs        # اختبار الصلاحيات
```
(الترويسة `x-dev-email` تبدّل المستخدم أثناء الاختبار المحلي فقط.)

## حدود الخطة المجانية (تحقق منها في صفحة الأسعار)
- الـ Worker: نحو 100 ألف طلب يومياً، 10ms CPU لكل طلب؛ استعلامات D1 محدودة لكل طلب، لذا تُدفع التغييرات على دفعات من 25 سجلاً وتُسحب على دفعات من 300.
- D1: 5GB تخزين. Access: حتى 50 مستخدماً.
- احتفظ بنسخة احتياطية دورية: `npx wrangler d1 export naseej --remote --output=backup.sql`.

## النسخ الاحتياطي والاستعادة
- من «السحابة والمزامنة» (للمدير): اختر مجلدًا داخل OneDrive فتُحفظ نسخة JSON يوميًا تلقائيًا عند فتح النظام من ذلك الجهاز (Chrome/Edge)، ويُحتفظ بآخر 30 نسخة. زر «حفظ نسخة الآن» و«تنزيل ملف النسخة» متاحان دائمًا. الواجهة: `GET /api/backup` (للمدير فقط وتُسجَّل في سجل التدقيق).
- الاستعادة (سكربت `scripts/backup-to-sql.mjs`): `node scripts/backup-to-sql.mjs نسخة.json [--mode=missing|newer|full] [--coll=sessions] [--project=ID] [--since=2026-10-01] > restore.sql` ثم `npx wrangler d1 execute naseej --remote --file=restore.sql`.
  - `missing` (الافتراضي): يعيد فقط ما حُذف أو فُقد ولا يمسّ الموجود. `newer`: يعيد أيضًا ما نسختُه أحدث. `full`: استبدال كامل.
  - كل سجل مُعاد يأخذ تسلسلًا جديدًا ليصل لكل الأجهزة عند المزامنة.

## الدخول من «بوابة النوى الرقمية» (من 2026-12-07)
- `PORTAL_URL` (في wrangler.toml، ليس سرّاً) يجعل البوابة مصدر الهوية: بطاقة «نسيج» في البوابة تصدر تذكرة موقّعة ← `/sso` هنا يفتح جلسة كوكي (`__Host-naseej`، 12 ساعة). فتح نسيج بلا جلسة يحوّل إلى البوابة.
- المستخدمون وأدوارهم وتكليفاتهم تُدار من البوابة («صلاحيات نسيج»). تعديلها هنا ممنوع (409 managed). المزامنة كل ساعة (cron) وعند الدخول وبزر «مزامنة من البوابة الآن».
- المراكز تصل كسجلات `pc<رقم>`، ومشاريع البوابة تُربط من شاشة المشروع (`portalId`).
- لا أسرار مشتركة: مفتاح نسيج في جدول `kv` ومنشور العام على `/api/sso/key`. اختبار التكامل اليدوي: `test/portal_sso.mjs` (البوابة على 8787 ونسيج على 8799 محلياً).
- Cloudflare Access ما زال مقبولاً ما دام أمام النظام، ويُزال بعد التجربة.
