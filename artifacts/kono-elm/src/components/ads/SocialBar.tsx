'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { adsEnabled, socialBarSrc } from '@/lib/ads';

/**
 * Fallback for pages stored before the Social Bar tag existed.
 *
 * The tag ships in the HTML from the root layout, because the network refuses a
 * script that arrives after the page has loaded. Pages rendered before that tag
 * carry no reference to it, and they stay in the store until the nightly slice
 * reaches them, so this attaches the script as soon as the page hydrates. The
 * `data-huda-social-bar` attribute is shared with the tag, so a page that has
 * one never gets the other.
 */
export default function SocialBar(): null {
  const pathname = usePathname();
  const skip = pathname?.startsWith('/admin') || pathname?.startsWith('/reader');

  useEffect(() => {
    if (!adsEnabled || skip || !socialBarSrc) return;
    if (document.querySelector('script[data-huda-social-bar]')) return;

    const script = document.createElement('script');
    script.src = socialBarSrc;
    script.async = true;
    script.setAttribute('data-cfasync', 'false');
    script.setAttribute('data-huda-social-bar', 'fallback');
    (document.body || document.head).appendChild(script);
  }, [skip]);

  return null;
}
