import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import {
    APP_TIME_ZONE,
    isAppLocale,
    LOCALE_COOKIE_NAME,
    resolveAcceptLanguage,
} from './config';

export default getRequestConfig(async () => {
    const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
    const savedLocale = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
    const locale = isAppLocale(savedLocale)
        ? savedLocale
        : resolveAcceptLanguage(headerStore.get('accept-language'));

    return {
        locale,
        messages: (await import(`../../messages/${locale}.json`)).default,
        timeZone: APP_TIME_ZONE,
    };
});
