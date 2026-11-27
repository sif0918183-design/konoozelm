'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, ChevronDown, Heart, Menu, Search, X } from 'lucide-react';
import { translations } from '@/lib/translations';
import LanguageSwitcher from '@/components/LanguageSwitcher';

export interface NavCategory {
  title: string;
  slug: string;
  section_type?: 'islamic' | 'general';
}

interface SiteHeaderProps {
  lang?: 'ar' | 'en';
  categories?: NavCategory[];
}

/**
 * Sticky header shared by every page. Before this the only navigation was the
 * oversized brand image, so a reader inside a book page had no search box and no
 * way to reach another section.
 */
export default function SiteHeader({ lang = 'ar', categories }: SiteHeaderProps) {
  const t = translations[lang];
  const router = useRouter();
  const home = lang === 'en' ? '/en' : '/';
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<NavCategory[]>(categories || []);
  const [openMenu, setOpenMenu] = useState<'none' | 'sections' | 'mobile'>('none');

  useEffect(() => {
    if (categories && categories.length > 0) return;
    fetch('/api/admin/categories')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setItems(data);
      })
      .catch(() => {});
  }, [categories]);

  const islamic = items.filter((c) => c.section_type !== 'general');
  const general = items.filter((c) => c.section_type === 'general');

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    setOpenMenu('none');
    router.push(`${home}/?q=${encodeURIComponent(term)}`);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-primary-900/10 bg-[#fcfcf8]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-4 sm:px-4">
        <Link href={home} className="flex shrink-0 items-center gap-2.5">
          <Image
            src="/logo-mark.webp"
            alt={t.title}
            width={40}
            height={40}
            className="h-9 w-9 rounded-xl ring-1 ring-primary-900/10 sm:h-10 sm:w-10"
            priority
          />
          <span className="hidden flex-col leading-tight sm:flex">
            <span className="font-amiri text-base font-bold text-primary-900">{lang === 'en' ? 'Huda Library' : 'مكتبة الهدى'}</span>
            <span className="text-[10px] font-medium tracking-wide text-gold-700">
              {lang === 'en' ? 'Islamic Encyclopedia' : 'الموسوعة الإسلامية'}
            </span>
          </span>
        </Link>

        <form onSubmit={submitSearch} className="relative hidden min-w-0 flex-1 md:block" role="search">
          <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary-900/40" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.search_placeholder}
            aria-label={t.search_placeholder}
            className="w-full rounded-full border border-primary-900/10 bg-white py-2 pe-9 ps-4 text-sm text-gray-900 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/30"
          />
        </form>

        <div className="ms-auto flex items-center gap-1.5 sm:gap-2">
          <div className="relative hidden lg:block">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'sections' ? 'none' : 'sections')}
              className="flex items-center gap-1 rounded-full px-3 py-2 text-sm font-bold text-primary-900 transition hover:bg-primary-900/5"
              aria-expanded={openMenu === 'sections'}
            >
              <BookOpen className="h-4 w-4" />
              {lang === 'en' ? 'Sections' : 'الأقسام'}
              <ChevronDown className={`h-4 w-4 transition ${openMenu === 'sections' ? 'rotate-180' : ''}`} />
            </button>

            {openMenu === 'sections' && (
              <div className="absolute end-0 top-full mt-2 max-h-[70vh] w-[42rem] overflow-auto rounded-2xl border border-primary-900/10 bg-white p-5 shadow-2xl">
                <SectionGroup title={lang === 'en' ? 'Islamic Library' : 'أقسام المكتبة الإسلامية'} links={islamic} home={home} lang={lang} />
                <SectionGroup title={lang === 'en' ? 'General Library' : t.general_library_categories} links={general} home={home} lang={lang} />
              </div>
            )}
          </div>

          <Link
            href={lang === 'en' ? '/en/donate' : '/donate'}
            className="hidden items-center gap-1.5 rounded-full bg-primary-900 px-3.5 py-2 text-sm font-bold text-gold-100 transition hover:bg-primary-800 sm:flex"
          >
            <Heart className="h-4 w-4 fill-gold-400 text-gold-400" />
            {lang === 'en' ? 'Support' : 'ادعم'}
          </Link>

          <LanguageSwitcher inline light={false} />

          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'mobile' ? 'none' : 'mobile')}
            className="rounded-full p-2 text-primary-900 transition hover:bg-primary-900/5 md:hidden"
            aria-label={t.search_placeholder}
          >
            <Search className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'mobile' ? 'none' : 'mobile')}
            className="rounded-full p-2 text-primary-900 transition hover:bg-primary-900/5 lg:hidden"
            aria-label={lang === 'en' ? 'Menu' : 'القائمة'}
          >
            {openMenu === 'mobile' ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {openMenu === 'mobile' && (
        <div className="border-t border-primary-900/10 bg-white px-4 py-4 lg:hidden">
          <form onSubmit={submitSearch} className="relative mb-4" role="search">
            <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary-900/40" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.search_placeholder}
              aria-label={t.search_placeholder}
              className="w-full rounded-full border border-primary-900/10 bg-[#fcfcf8] py-2.5 pe-9 ps-4 text-sm focus:border-gold-400 focus:outline-none"
            />
          </form>
          <SectionGroup title={lang === 'en' ? 'Islamic Library' : 'أقسام المكتبة الإسلامية'} links={islamic} home={home} lang={lang} />
          <SectionGroup title={lang === 'en' ? 'General Library' : t.general_library_categories} links={general} home={home} lang={lang} />
        </div>
      )}
    </header>
  );
}

function SectionGroup({ title, links, home, lang }: { title: string; links: NavCategory[]; home: string; lang: 'ar' | 'en' }) {
  if (links.length === 0) return null;

  return (
    <div className="mb-4 last:mb-0">
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-gold-700">{title}</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-3">
        {links.map((category) => (
          <Link
            key={category.slug}
            href={`${home}/${encodeURIComponent(category.slug)}`}
            className="truncate rounded-lg px-2 py-1.5 text-sm text-gray-700 transition hover:bg-primary-50 hover:text-primary-900"
          >
            {category.title}
          </Link>
        ))}
      </div>
    </div>
  );
}
