import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { useTranslations } from '@/i18n/provider';

type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'otp-share-theme';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const THEME_COLORS: Record<ResolvedTheme, string> = {
    light: '#f7f8fc',
    dark: '#090b12',
};

function getResolvedTheme(): ResolvedTheme {
    const savedTheme = document.cookie
        .split('; ')
        .find((entry) => entry.startsWith(`${STORAGE_KEY}=`))
        ?.split('=')[1];

    if (savedTheme === 'light' || savedTheme === 'dark') {
        return savedTheme;
    }

    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme: ResolvedTheme) {
    const color = THEME_COLORS[theme];
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.documentElement.style.backgroundColor = color;
    const themeColorMeta = document.querySelector<HTMLMetaElement>('#theme-color');
    if (themeColorMeta) {
        themeColorMeta.removeAttribute('media');
        themeColorMeta.setAttribute('content', color);
    }
    document.querySelector('#theme-color-dark')?.remove();
}

export function ThemeToggle() {
    const t = useTranslations('theme');
    const [theme, setTheme] = useState<ResolvedTheme | null>(null);

    useEffect(() => {
        const media = window.matchMedia('(prefers-color-scheme: dark)');
        const syncTheme = () => {
            const resolvedTheme = getResolvedTheme();
            applyTheme(resolvedTheme);
            setTheme(resolvedTheme);
        };

        syncTheme();
        media.addEventListener('change', syncTheme);
        return () => media.removeEventListener('change', syncTheme);
    }, []);

    const toggleTheme = () => {
        const nextTheme: ResolvedTheme = theme === 'dark' ? 'light' : 'dark';
        const commitTheme = () => {
            window.localStorage.setItem(STORAGE_KEY, nextTheme);
            document.cookie = `${STORAGE_KEY}=${nextTheme}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
            applyTheme(nextTheme);
            flushSync(() => setTheme(nextTheme));
        };
        const startViewTransition = document.startViewTransition?.bind(document);
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (startViewTransition && !reduceMotion) {
            document.documentElement.classList.add('theme-switching');
            const transition = startViewTransition(commitTheme);
            void transition.finished.finally(() => {
                document.documentElement.classList.remove('theme-switching');
            });
            return;
        }

        commitTheme();
    };

    const useDarkMode = theme !== 'dark';

    return (
        <button
            type="button"
            onClick={toggleTheme}
            aria-label={useDarkMode ? t('useDarkMode') : t('useLightMode')}
            title={useDarkMode ? t('darkModeTitle') : t('lightModeTitle')}
            className="group inline-flex h-11 w-11 items-center justify-center text-muted-ink hover:text-ink focus-visible:outline-none"
        >
            <span className="relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors group-hover:bg-surface group-focus-visible:bg-surface">
                <Moon
                    size={16}
                    className={`absolute transition-all duration-150 ease-linear ${theme && useDarkMode ? 'scale-100 rotate-0 opacity-100' : 'scale-75 -rotate-45 opacity-0'}`}
                />
                <Sun
                    size={16}
                    className={`absolute transition-all duration-150 ease-linear ${theme && !useDarkMode ? 'scale-100 rotate-0 opacity-100' : 'scale-75 rotate-45 opacity-0'}`}
                />
            </span>
        </button>
    );
}
