import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from 'react';
import enMessages from '../../messages/en.json';
import zhMessages from '../../messages/zh-CN.json';
import {
    isAppLocale,
    LOCALE_COOKIE_NAME,
    resolveAcceptLanguage,
    type AppLocale,
} from './config';
import { matchSharePath, usePathname } from '@/lib/router';

type MessageTree = Record<string, unknown>;
type TranslationValues = Record<string, string | number>;

const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const MESSAGES_BY_LOCALE: Record<AppLocale, MessageTree> = {
    en: enMessages as MessageTree,
    'zh-CN': zhMessages as MessageTree,
};

interface I18nContextValue {
    locale: AppLocale;
    setLocale: (locale: AppLocale) => void;
    messages: MessageTree;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLocale(): AppLocale {
    if (typeof document !== 'undefined') {
        const cookieMatch = document.cookie
            .split('; ')
            .find((entry) => entry.startsWith(`${LOCALE_COOKIE_NAME}=`))
            ?.split('=')[1];
        if (isAppLocale(cookieMatch)) return cookieMatch;

        const ssrLocale = document.documentElement.dataset.ssrLocale;
        if (isAppLocale(ssrLocale)) return ssrLocale;
    }

    if (typeof navigator !== 'undefined') {
        return resolveAcceptLanguage(navigator.languages?.join(',') || navigator.language || null);
    }

    return 'en';
}

function lookupMessage(tree: MessageTree, path: string): string {
    let current: unknown = tree;
    for (const part of path.split('.')) {
        if (!current || typeof current !== 'object' || !Object.hasOwn(current, part)) {
            return path;
        }
        current = (current as MessageTree)[part];
    }
    return typeof current === 'string' ? current : path;
}

function formatMessage(template: string, values?: TranslationValues): string {
    if (!values) return template;

    // Resolve ICU plural blocks: {key, plural, one {# hour} other {# hours}}
    const withPlurals = template.replace(
        /\{(\w+),\s*plural,\s*one\s*\{([^}]*)\}\s*other\s*\{([^}]*)\}\}/g,
        (_match, key: string, oneForm: string, otherForm: string) => {
            const raw = values[key];
            const num = typeof raw === 'number' ? raw : Number(raw);
            const chosen = num === 1 ? oneForm : otherForm;
            return chosen.replaceAll('#', String(raw ?? ''));
        },
    );

    return withPlurals.replace(/\{(\w+)\}/g, (_match, key: string) => (
        key in values ? String(values[key]) : `{${key}}`
    ));
}

function DocumentLocaleSync({ locale }: { locale: AppLocale }) {
    const pathname = usePathname();
    const t = useTranslations('metadata');

    useEffect(() => {
        const isSecureShare = matchSharePath(pathname) !== null;
        const title = isSecureShare ? t('secureShareTitle') : t('title');
        const description = isSecureShare ? t('secureShareDescription') : t('description');

        document.documentElement.lang = locale;
        document.title = title;
        document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', description);

        if (!isSecureShare) {
            document.querySelector('meta[name="robots"][content*="noindex"]')?.remove();
        }
    }, [locale, pathname, t]);

    return null;
}

export function AppI18nProvider({ children }: { children: ReactNode }) {
    const [locale, setLocaleState] = useState<AppLocale>(detectInitialLocale);

    const setLocale = useCallback((nextLocale: AppLocale) => {
        document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`;
        document.documentElement.lang = nextLocale;
        setLocaleState(nextLocale);
    }, []);

    const contextValue = useMemo<I18nContextValue>(
        () => ({
            locale,
            setLocale,
            messages: MESSAGES_BY_LOCALE[locale],
        }),
        [locale, setLocale],
    );

    return (
        <I18nContext.Provider value={contextValue}>
            <DocumentLocaleSync locale={locale} />
            {children}
        </I18nContext.Provider>
    );
}

export function useAppLocale() {
    const context = useContext(I18nContext);
    if (!context) {
        throw new Error('useAppLocale must be used within AppI18nProvider');
    }
    return { locale: context.locale, setLocale: context.setLocale };
}

export function useTranslations(namespace?: string) {
    const context = useContext(I18nContext);
    if (!context) {
        throw new Error('useTranslations must be used within AppI18nProvider');
    }

    const { messages } = context;

    return useCallback(
        (key: string, values?: TranslationValues): string => {
            const fullKey = namespace ? `${namespace}.${key}` : key;
            return formatMessage(lookupMessage(messages, fullKey), values);
        },
        [messages, namespace],
    );
}
