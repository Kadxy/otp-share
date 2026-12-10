import { useTranslations } from '@/i18n/provider';

export function HomeTagline() {
    const t = useTranslations('home');

    return <>{t('tagline')}</>;
}
