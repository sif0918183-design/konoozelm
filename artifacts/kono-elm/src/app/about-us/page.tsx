import { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, Compass, Sparkles } from 'lucide-react';
import StaticPageLayout from '@/components/StaticPageLayout';

export const metadata: Metadata = {
  title: 'من نحن - مكتبة هدى',
  description: 'تعرف على مكتبة هدى، منصة رقمية تهدف إلى تسهيل الوصول إلى المعرفة من خلال توفير مجموعة واسعة من الكتب الإسلامية والعلمية والثقافية والتعليمية.',
};

const highlights = [
  { icon: BookOpen, title: 'مكتبة متكاملة', text: 'كتب إسلامية وعلمية وثقافية وتعليمية في مكان واحد.' },
  { icon: Compass, title: 'وصول سهل', text: 'بحث سريع وتصفح منظم يوصل الباحث إلى مصدره بأقل خطوات.' },
  { icon: Sparkles, title: 'تطوير مستمر', text: 'إضافة كتب جديدة وتحسين الخدمة بشكل دائم.' }
];

export default function AboutUs() {
  return (
    <StaticPageLayout title="من نحن" lang="ar">
      <p className="text-lg text-gray-800">
        مرحباً بكم في مكتبة هدى، منصة رقمية تهدف إلى تسهيل الوصول إلى المعرفة من خلال توفير مجموعة واسعة من الكتب الإسلامية والعلمية والثقافية والتعليمية.
      </p>

      <div className="not-prose my-8 grid gap-3 sm:grid-cols-3">
        {highlights.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-2xl border border-primary-900/10 bg-[#fcfcf8] p-4">
            <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-900 text-gold-200">
              <Icon className="h-4 w-4" />
            </div>
            <h3 className="mb-1 text-sm font-bold text-primary-900">{title}</h3>
            <p className="text-xs leading-relaxed text-gray-600">{text}</p>
          </div>
        ))}
      </div>

      <h2>رسالتنا</h2>
      <p>
        نسعى إلى بناء مكتبة إلكترونية متكاملة تساعد القراء والباحثين والطلاب على الوصول إلى مصادر المعرفة بسهولة وسرعة، مع تقديم تجربة استخدام مريحة ومنظمة.
      </p>

      <h2>عملنا اليومي</h2>
      <p>
        تعمل مكتبة هدى باستمرار على تطوير محتواها وتحسين خدماتها لتلبية احتياجات القراء وتعزيز ثقافة القراءة والتعلم المستمر.
      </p>

      <p>
        نشكر جميع زوار الموقع ونتطلع إلى أن تكون مكتبة هدى وجهتكم المفضلة للمعرفة والاطلاع.
      </p>

      <div className="not-prose mt-8 flex flex-wrap gap-3">
        <Link
          href="/"
          className="rounded-xl bg-primary-900 px-5 py-2.5 text-sm font-bold text-gold-100 transition hover:bg-primary-800"
        >
          تصفح الأقسام
        </Link>
        <Link
          href="/contact-us"
          className="rounded-xl border border-primary-900/15 px-5 py-2.5 text-sm font-bold text-primary-900 transition hover:bg-primary-50"
        >
          تواصل معنا
        </Link>
      </div>
    </StaticPageLayout>
  );
}
