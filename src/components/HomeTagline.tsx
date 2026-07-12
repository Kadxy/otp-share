'use client';

import { useTranslations } from 'next-intl';

export function HomeTagline() {
    const t = useTranslations('home');

    return <>{t('tagline')}</>;
}
