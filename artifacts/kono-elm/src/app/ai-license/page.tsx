import { Metadata } from 'next';
import StaticPageLayout from '@/components/StaticPageLayout';
import LicensePanel from '@/components/ai-license/LicensePanel';
import { DEFAULT_LICENSE_WALLET } from '@/lib/ai-gate';

export const metadata: Metadata = {
  title: 'ترخيص استخدام المحتوى للذكاء الاصطناعي - مكتبة هدى',
  description:
    'شروط استخدام نماذج الذكاء الاصطناعي لمحتوى مكتبة هدى: محرّكات البحث مجانية، والزواحف الآلية تحتاج ترخيصًا مدفوعًا بعملة USDC على شبكة Base.',
  robots: { index: false, follow: false }
};

export default function AiLicensePage() {
  return (
    <StaticPageLayout title="ترخيص المحتوى للذكاء الاصطناعي" lang="ar">
      <p className="text-lg text-gray-800">
        مكتبة هدى مفتوحة للقرّاء ومحرّكات البحث. أما الزواحف الآلية التي تجمع النصوص لتدريب النماذج أو لبناء
        إجابات، فتحتاج ترخيصًا مدفوعًا. الطلب بلا ترخيص يُرفض بالرمز <code>402 Payment Required</code>.
      </p>

      <h2>من يُسمح له مجانًا</h2>
      <ul>
        <li>
          <strong>Googlebot</strong> و<strong>Bingbot</strong> ومعهما زواحف محرّكات البحث المعروفة: بلا مقابل،
          لأنها تجلب زوّارًا حقيقيين.
        </li>
        <li>الزوّار البشر وكل متصفح عادي: بلا قيود.</li>
      </ul>

      <h2>من يحتاج ترخيصًا</h2>
      <ul>
        <li>زواحف التدريب والجمع، مثل GPTBot وClaudeBot وCCBot وBytespider وPerplexityBot وغيرها.</li>
        <li>أي وكيل آلي يقرأ صفحات المكتبة على نطاق واسع، سواء للتدريب أو لبناء قاعدة إجابات.</li>
      </ul>

      <h2>كيف يعمل الترخيص</h2>
      <ol>
        <li>ادفع المبلغ المعلن أعلاه بعملة USDC على شبكة Base إلى محفظة الاستلام.</li>
        <li>أرسل رقم المعاملة إلى مسار الإصدار، فتتحقّق الخدمة من التحويل على الشبكة مباشرة.</li>
        <li>تستلم مفتاحًا موقّعًا ترسله في الترويسة <code>x-ai-license</code> مع كل طلب، أو في المعامل <code>?ai_key=</code>.</li>
      </ol>

      <p>
        المفتاح مرتبط بالدفعة نفسها: إعادة إرسال رقم المعاملة لا تصدر مفتاحًا ثانيًا، والمفتاح ينتهي بعد المدة
        المعلنة، فمن توقّف عن الدفع توقّف وصوله.
      </p>

      <div className="not-prose my-6 rounded-2xl border border-primary-900/10 bg-[#fcfcf8] p-4 text-sm text-gray-800">
        <p className="mb-1">
          <strong>المحفظة:</strong> <code dir="ltr">{DEFAULT_LICENSE_WALLET}</code>
        </p>
        <p className="mb-1">
          <strong>الشبكة:</strong> Base (8453) — <strong>العملة:</strong> USDC
        </p>
        <p>
          <strong>السعر والمدة:</strong> كما في بطاقة التسعيرة أدناه، ويُضبطان على العامل عبر{' '}
          <code dir="ltr">AI_LICENSE_PRICE_USD</code> و<code dir="ltr">AI_LICENSE_DAYS</code>.
        </p>
      </div>

      <LicensePanel lang="ar" />

      <h2>للوكلاء الآليين</h2>
      <p>
        نقطة البداية الآلية: <code>GET /api/ai-license/request</code> تعيد السعر والمحفظة والشبكة، ثم{' '}
        <code>POST /api/ai-license/claim</code> بجسم <code>{'{ "txHash": "0x…" }'}</code> تعيد المفتاح.
        الرفض يوضّح دائمًا السعر والمحفظة في جسم الاستجابة، فليس على الوكيل تخمين شيء.
      </p>

      <h2>ملاحظة على الصدق</h2>
      <p>
        البوابات لا تجبر أحدًا على الدفع: الزاحف الذي لا يقدّم مفتاحًا يُمنع، ولا شيء أكثر. أما الزاحف الذي
        يتنكّر في صورة Googlebot فمن الصعب تمييزه داخل العامل نفسه؛ لهذا تُستخدم قائمة الزواحف المعروفة
        وملف <code>robots.txt</code> معًا، ويبقى التحقّق الكامل من الهوية ممكنًا عبر سجلات Cloudflare.
      </p>
    </StaticPageLayout>
  );
}
