'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import type { AbstractIntlMessages } from 'next-intl';
import { usePathname } from 'next/navigation';
import { APP_TIME_ZONE, LOCALE_COOKIE_NAME } from '@/i18n/config';
import type { AppLocale } from '@/i18n/config';

const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

interface LocaleContextValue {
    locale: AppLocale;
    setLocale: (locale: AppLocale) => void;
}

interface AppI18nProviderProps {
    children: React.ReactNode;
    initialLocale: AppLocale;
    messagesByLocale: Record<AppLocale, AbstractIntlMessages>;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function DocumentLocaleSync({ locale }: { locale: AppLocale }) {
    const pathname = usePathname();
    const t = useTranslations('metadata');

    useEffect(() => {
        const isSecureShare = pathname.startsWith('/s/');
        const title = isSecureShare ? t('secureShareTitle') : t('title');
        const description = isSecureShare ? t('secureShareDescription') : t('description');

        document.documentElement.lang = locale;
        document.title = title;
        document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', description);
    }, [locale, pathname, t]);

    return null;
}

export function AppI18nProvider({
    children,
    initialLocale,
    messagesByLocale,
}: AppI18nProviderProps) {
    const [locale, setLocaleState] = useState(initialLocale);

    const setLocale = useCallback((nextLocale: AppLocale) => {
        document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`;
        document.documentElement.lang = nextLocale;
        setLocaleState(nextLocale);
    }, []);

    const contextValue = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);

    return (
        <LocaleContext.Provider value={contextValue}>
            <NextIntlClientProvider
                locale={locale}
                messages={messagesByLocale[locale]}
                timeZone={APP_TIME_ZONE}
            >
                <DocumentLocaleSync locale={locale} />
                {children}
            </NextIntlClientProvider>
        </LocaleContext.Provider>
    );
}

export function useAppLocale() {
    const context = useContext(LocaleContext);

    if (!context) {
        throw new Error('useAppLocale must be used within AppI18nProvider');
    }

    return context;
}
