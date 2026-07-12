export const APP_LOCALES = ['en', 'zh-CN'] as const;

export type AppLocale = (typeof APP_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en';
export const LOCALE_COOKIE_NAME = 'otp-share-locale';
export const APP_TIME_ZONE = 'UTC';

export function isAppLocale(value: unknown): value is AppLocale {
    return typeof value === 'string' && APP_LOCALES.includes(value as AppLocale);
}

export function resolveAcceptLanguage(value: string | null): AppLocale {
    if (!value) return DEFAULT_LOCALE;

    const preferences = value
        .split(',')
        .map((entry, index) => {
            const [languageTag, ...parameters] = entry.trim().split(';');
            const qualityParameter = parameters.find((parameter) => parameter.trim().startsWith('q='));
            const parsedQuality = qualityParameter
                ? Number.parseFloat(qualityParameter.trim().slice(2))
                : 1;

            return {
                languageTag: languageTag.toLowerCase(),
                quality: Number.isFinite(parsedQuality) ? parsedQuality : 0,
                index,
            };
        })
        .filter(({ languageTag, quality }) => languageTag && quality > 0)
        .sort((a, b) => b.quality - a.quality || a.index - b.index);

    for (const { languageTag } of preferences) {
        if (languageTag === 'zh' || languageTag.startsWith('zh-')) return 'zh-CN';
        if (languageTag === 'en' || languageTag.startsWith('en-')) return 'en';
    }

    return DEFAULT_LOCALE;
}
