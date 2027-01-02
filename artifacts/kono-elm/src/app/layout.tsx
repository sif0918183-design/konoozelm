import type { Metadata } from 'next';
import { Tajawal, Amiri, Inter } from 'next/font/google';
import './globals.css';
import PWAInstallPrompt from '@/components/PWAInstallPrompt';
import DonationWidget from '@/components/DonationWidget';
import SocialBar from '@/components/ads/SocialBar';
import LanguageRedirector from '@/components/LanguageRedirector';
import DocumentLanguageSetter from '@/components/DocumentLanguageSetter';
import { Analytics } from "@vercel/analytics/react";
import { adsEnabled, socialBarSrc } from '@/lib/ads';
import { getSiteUrl } from '@/lib/utils';

// One family carries the interface; Amiri is only used for display headings, so
// it loads on demand instead of competing with the first paint.
const tajawal = Tajawal({
  subsets: ['arabic'],
  weight: ['400', '700', '800'],
  variable: '--font-tajawal',
  display: 'swap',
});

const amiri = Amiri({
  subsets: ['arabic'],
  weight: ['400'],
  variable: '--font-amiri',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: 'مكتبة الهدى',
  description: 'موسوعة شاملة للكتب والرسائل والمخطوطات الإسلامية - قراءة مباشرة وتحميل من Archive.org',
  keywords: ['كتب إسلامية', 'مكتبة', 'تحميل كتب', 'قراءة كتب', 'Archive.org', 'مكتبة الهدى'],
  manifest: '/manifest.json?lang=ar',
  // The 512 px icon belongs to the manifest only: listing it here made every
  // page load fetch 56 KB for a favicon that the 3 KB one covers.
  icons: {
    icon: [{ url: '/favicon.png' }],
    apple: '/apple-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'مكتبة الهدى',
  },
  verification: {
    other: {
      'msvalidate.01': 'B3F0A80329F60E6CDAAF9BA26C5E2166',
    },
  },
};

export const viewport = {
  themeColor: '#154734',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html className={`${tajawal.variable} ${amiri.variable} ${inter.variable}`}>
      <head>
      </head>
      <body className="min-h-screen bg-[#f8f9fa] font-tajawal overflow-x-hidden">
        <LanguageRedirector />
        <DocumentLanguageSetter />
        {children}
        <PWAInstallPrompt />
        <DonationWidget lang="ar" />
        <SocialBar />
        {adsEnabled && socialBarSrc ? (
          // The Social Bar vendor ships a plain tag for the end of <body> and
          // serves nothing when the script arrives late: a dynamic injection
          // after hydration asked for it once the page had loaded, which the
          // network answered with an empty 403. The tag therefore ships in the
          // HTML, before the closing body tag, exactly as documented; the
          // component above only covers pages stored before this tag existed.
          <script
            src={socialBarSrc}
            async
            data-cfasync="false"
            data-huda-social-bar="static"
          />
        ) : null}
        <Analytics />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').then(function(registration) {
                    console.log('ServiceWorker registration successful with scope: ', registration.scope);
                  }, function(err) {
                    console.log('ServiceWorker registration failed: ', err);
                  });
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
