'use client';

import { useState } from 'react';

/**
 * Section descriptions are long paragraphs written for search engines; on the
 * page they pushed the book grid below the fold, so they now open on demand.
 */
export default function ExpandableText({
  text,
  lang = 'ar',
  className = ''
}: {
  text: string;
  lang?: 'ar' | 'en';
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const needsToggle = text.length > 130;

  return (
    <div className={className}>
      <p className={`mx-auto max-w-2xl text-sm leading-relaxed text-primary-100/90 md:text-base ${expanded ? '' : 'line-clamp-2'}`}>
        {text}
      </p>
      {needsToggle && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-2 text-xs font-bold text-gold-300 underline-offset-4 transition hover:text-gold-200 hover:underline md:text-sm"
        >
          {expanded ? (lang === 'en' ? 'Show less' : 'أقل') : lang === 'en' ? 'Read more' : 'اقرأ المزيد'}
        </button>
      )}
    </div>
  );
}
