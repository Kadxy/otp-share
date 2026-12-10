import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type AnchorHTMLAttributes,
    type MouseEvent,
    type ReactNode,
} from 'react';

interface RouterContextValue {
    pathname: string;
    navigate: (to: string) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
    const [pathname, setPathname] = useState(() => (
        typeof window !== 'undefined' ? window.location.pathname : '/'
    ));

    useEffect(() => {
        const handlePopState = () => {
            setPathname(window.location.pathname);
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    const navigate = useCallback((to: string) => {
        if (typeof window === 'undefined') return;
        const target = new URL(to, window.location.origin);
        window.history.pushState(null, '', target.pathname + target.search + target.hash);
        setPathname(target.pathname);
    }, []);

    const value = useMemo(() => ({ pathname, navigate }), [pathname, navigate]);

    return (
        <RouterContext.Provider value={value}>
            {children}
        </RouterContext.Provider>
    );
}

export function usePathname(): string {
    const ctx = useContext(RouterContext);
    return ctx?.pathname ?? '/';
}

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
    href: string;
}

export function Link({ href, onClick, target, ...rest }: LinkProps) {
    const ctx = useContext(RouterContext);
    const isInternal = href.startsWith('/') && !target;

    const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (
            event.defaultPrevented
            || !isInternal
            || !ctx
            || event.button !== 0
            || event.metaKey
            || event.ctrlKey
            || event.shiftKey
            || event.altKey
        ) {
            return;
        }
        event.preventDefault();
        ctx.navigate(href);
    };

    return <a href={href} target={target} onClick={handleClick} {...rest} />;
}
