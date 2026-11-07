import { Metadata } from 'next';
import StaticPageLayout from '@/components/StaticPageLayout';
import ThankYouContent from '@/components/ThankYouContent';

export const metadata: Metadata = {
  title: 'Thank You for Your Support | Huda Islamic Library',
  description: 'Thank you for your generous contribution to Huda Islamic Library in supporting knowledge for all.',
  robots: {
    index: false,
    follow: false
  }
};

export default function EnglishThankYouPage() {
  return (
    <StaticPageLayout title="Thank You for Your Support" lang="en">
      <ThankYouContent lang="en" />
    </StaticPageLayout>
  );
}
