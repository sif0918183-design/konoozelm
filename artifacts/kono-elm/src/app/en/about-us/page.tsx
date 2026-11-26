import { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, Compass, Sparkles } from 'lucide-react';
import StaticPageLayout from '@/components/StaticPageLayout';

export const metadata: Metadata = {
  title: 'About Us - Huda Library',
  description: 'Learn about Huda Library, a digital platform aimed at facilitating access to knowledge by providing a wide range of Islamic, scientific, cultural, and educational books.',
};

const highlights = [
  { icon: BookOpen, title: 'Complete library', text: 'Islamic, scientific, cultural and educational books in one place.' },
  { icon: Compass, title: 'Easy access', text: 'Fast search and organised browsing that lead you to the source.' },
  { icon: Sparkles, title: 'Always growing', text: 'New books and better service, continuously.' }
];

export default function AboutUs() {
  return (
    <StaticPageLayout title="About Us" lang="en">
      <p className="text-lg text-gray-800">
        Welcome to Huda Library, a digital platform aimed at facilitating access to knowledge by providing a wide range of Islamic, scientific, cultural, and educational books.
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

      <h2>Our Mission</h2>
      <p>
        We strive to build an integrated electronic library that helps readers, researchers, and students access sources of knowledge easily and quickly, while providing a comfortable and organized user experience.
      </p>

      <h2>Our Work</h2>
      <p>
        Huda Library continuously works on developing its content and improving its services to meet the needs of readers and promote a culture of reading and continuous learning.
      </p>

      <p>
        We thank all our visitors and look forward to Huda Library being your preferred destination for knowledge and information.
      </p>

      <div className="not-prose mt-8 flex flex-wrap gap-3">
        <Link
          href="/en"
          className="rounded-xl bg-primary-900 px-5 py-2.5 text-sm font-bold text-gold-100 transition hover:bg-primary-800"
        >
          Browse sections
        </Link>
        <Link
          href="/en/contact-us"
          className="rounded-xl border border-primary-900/15 px-5 py-2.5 text-sm font-bold text-primary-900 transition hover:bg-primary-50"
        >
          Contact us
        </Link>
      </div>
    </StaticPageLayout>
  );
}
