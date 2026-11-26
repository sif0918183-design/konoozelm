'use client';

import Image from 'next/image';
import { translations } from '@/lib/translations';

interface LogoProps {
  lang?: 'ar' | 'en';
  showText?: boolean;
  className?: string;
}

export default function Logo({ lang = 'ar', showText = true, className = '' }: LogoProps) {
  const t = translations[lang];

  return (
    <div className={`flex w-full flex-col items-center gap-4 md:gap-6 group ${className}`}>
      <div className="relative aspect-[2/1] w-full max-w-[300px] transition-transform duration-300 group-hover:scale-[1.02] sm:max-w-[420px] lg:max-w-[520px]">
        <Image
          src="/icon-top.webp"
          alt={t.title}
          fill
          sizes="(max-width: 640px) 300px, (max-width: 1024px) 420px, 560px"
          className="object-contain"
          priority
        />
      </div>

      {showText && (
        <div className="flex flex-col items-center text-center space-y-4 animate-fade-in">
          <div className="w-48 h-px bg-gradient-to-r from-transparent via-amber-500/60 to-transparent shadow-[0_0_8px_rgba(245,158,11,0.3)]" />
          <p className="text-[10px] md:text-sm font-tajawal font-bold tracking-[0.2em] md:tracking-[0.4em] bg-gradient-to-r from-amber-200 via-gold-500 to-amber-200 bg-clip-text text-transparent uppercase drop-shadow-sm">
            {t.global_digital_library}
          </p>
        </div>
      )}
    </div>
  );
}
