import { Metadata } from 'next';
import StaticPageLayout from '@/components/StaticPageLayout';
import ThankYouContent from '@/components/ThankYouContent';

export const metadata: Metadata = {
  title: 'شكراً لدعمكم | مكتبة الهدى الإسلامية',
  description: 'جزاكم الله خيراً على مساهمتكم الكريمة في دعم مكتبة الهدى ونشر العلم الشرعي والمعرفي.',
  robots: {
    index: false,
    follow: false
  }
};

export default function ThankYouPage() {
  return (
    <StaticPageLayout title="شكراً لدعمكم" lang="ar">
      <ThankYouContent lang="ar" />
    </StaticPageLayout>
  );
}
