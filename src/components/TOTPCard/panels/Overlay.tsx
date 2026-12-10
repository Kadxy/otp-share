import { X } from 'lucide-react';
import { useEffect, useRef, type TouchEvent } from 'react';
import { useTranslations } from '@/i18n/provider';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    children: React.ReactNode;
}

export function Overlay({ isOpen, onClose, children }: Props) {
    const t = useTranslations('generator.overlay');
    const dialogRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    const touchStartYRef = useRef<number | null>(null);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!isOpen) return;

        const previouslyFocused = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const isDesktop = window.matchMedia('(min-width: 640px)').matches;

        if (!isDesktop) {
            dialogRef.current?.focus({ preventScroll: true });
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onCloseRef.current();
                return;
            }

            if (event.key !== 'Tab' || isDesktop || !dialogRef.current) return;

            const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
                'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ));

            if (focusable.length === 0) return;

            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            previouslyFocused?.focus({ preventScroll: true });
        };
    }, [isOpen]);

    if (!isOpen) return null;

    const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
        touchStartYRef.current = event.touches[0]?.clientY ?? null;
    };

    const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
        const startY = touchStartYRef.current;
        const endY = event.changedTouches[0]?.clientY;
        touchStartYRef.current = null;

        if (startY !== null && endY !== undefined && endY - startY > 72) {
            onClose();
        }
    };

    return (
        <div className="otp-panel-root animate-in fade-in duration-200">
            <button
                type="button"
                onClick={onClose}
                tabIndex={-1}
                aria-hidden="true"
                className="otp-panel-backdrop"
            />
            <div
                ref={dialogRef}
                id="totp-panel"
                role="dialog"
                aria-label={t('label')}
                tabIndex={-1}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                className="otp-panel-sheet outline-none animate-in slide-in-from-bottom-4 duration-200"
            >
                <div className="otp-panel-handle" aria-hidden="true" />
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t('close')}
                    className="focus-ring otp-panel-close absolute z-50 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink sm:hidden"
                >
                    <X size={20} />
                </button>
                <div className="otp-panel-content">
                    <div className="w-full max-w-sm">
                        {children}
                    </div>
                </div>
            </div>
        </div>
    );
}
