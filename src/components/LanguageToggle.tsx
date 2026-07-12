'use client';

import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/components/AppI18nProvider';
import type { AppLocale } from '@/i18n/config';

export function LanguageToggle() {
    const { locale, setLocale } = useAppLocale();
    const t = useTranslations('language');
    const nextLocale: AppLocale = locale === 'zh-CN' ? 'en' : 'zh-CN';
    const label = nextLocale === 'zh-CN' ? t('switchToChinese') : t('switchToEnglish');

    return (
        <button
            type="button"
            onClick={() => setLocale(nextLocale)}
            aria-label={label}
            title={label}
            className="group inline-flex h-11 min-w-11 items-center justify-center px-1 text-muted-ink hover:text-ink focus-visible:outline-none"
        >
            <span className="flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-[11px] font-extrabold tracking-[-0.02em] transition-colors group-hover:bg-surface group-focus-visible:bg-surface">
                {nextLocale === 'zh-CN' ? '中' : 'EN'}
            </span>
        </button>
    );
}
