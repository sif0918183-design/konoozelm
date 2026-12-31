'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { SOCIAL_BAR_DELAY_MS, adsEnabled, socialBarSrc } from '@/lib/ads';

/**
 * Adsterra Social Bar. It needs no container: the script draws a floating icon
 * and counts an impression on its own, so it earns where the native zones stay
 * empty (unsold geos, a page whose slots never entered the viewport).
 *
 * Attached once per document, after the page has settled, and never on the
 * pages whose own controls it would sit on top of: the reader keeps its toolbar
 * and the admin screens are not for readers.
 */
export default function SocialBar(): null {
  const pathname = usePathname();
  const skip = pathname?.startsWith('/admin') || pathname?.startsWith('/reader');

  useEffect(() => {
    if (!adsEnabled || skip || !socialBarSrc) return;
    if (document.querySelector('script[data-huda-social-bar]')) return;

    let timer = 0;
    const attach = () => {
      if (document.querySelector('script[data-huda-social-bar]')) return;
      const script = document.createElement('script');
      script.src = socialBarSrc;
      script.async = true;
      script.setAttribute('data-cfasync', 'false');
      script.setAttribute('data-huda-social-bar', '1');
      (document.body || document.head).appendChild(script);
    };

    const idle = window.requestIdleCallback;
    if (typeof idle === 'function') {
      const handle = idle(attach, { timeout: SOCIAL_BAR_DELAY_MS + 2_000 });
      return () => {
        window.cancelIdleCallback?.(handle);
      };
    }

    timer = window.setTimeout(attach, SOCIAL_BAR_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [skip]);

  return null;
}
