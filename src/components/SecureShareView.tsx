import { useCallback, useEffect, useRef, useState } from 'react';
import {
    AlertCircle,
    ArrowLeft,
    Ban,
    Check,
    Clock,
    Copy,
    FileText,
    Flame,
    Link2Off,
    Loader2,
    X,
    XCircle,
} from 'lucide-react';
import { Link } from '@/lib/router';
import { useTranslations } from '@/i18n/provider';
import { BrandMark } from '@/components/BrandMark';
import { TokenDisplay } from '@/components/TOTPCard/TokenDisplay';

interface CodeData {
    code: string;
    digits: number;
    codes: string[];
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    allowRevoke: boolean;
    expiresAt: string;
}

type ShareErrorType = 'not_found' | 'expired' | 'burned' | 'revoked' | 'network' | 'server';

interface ErrorData {
    errorType?: ShareErrorType;
}

interface SecureShareViewProps {
    id: string;
}

const FOCUSABLE_SELECTOR = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function parseErrorType(value: unknown): ShareErrorType | undefined {
    if (
        value === 'not_found'
        || value === 'expired'
        || value === 'burned'
        || value === 'revoked'
        || value === 'server'
    ) {
        return value;
    }

    return undefined;
}

function trapDialogFocus(event: KeyboardEvent, container: HTMLElement | null) {
    if (event.key !== 'Tab' || !container) return;

    const focusable = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
}

function SharePageShell({ children }: { children: React.ReactNode }) {
    return (
        <main className="app-page min-h-dvh">
            <div className="safe-page-padding mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center justify-center">
                <Link href="/" className="focus-ring mb-6 inline-flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-bold text-ink">
                    <BrandMark className="h-8 w-8 rounded-lg" />
                    OTP Share
                </Link>
                {children}
            </div>
        </main>
    );
}

function StatusCard({ error }: { error: ErrorData }) {
    const t = useTranslations();
    const isNotFound = error.errorType === 'not_found';
    const isBurned = error.errorType === 'burned';
    const isRevoked = error.errorType === 'revoked';
    const isExpired = error.errorType === 'expired';
    const isNetwork = error.errorType === 'network';
    const isGeneric = !isNotFound && !isBurned && !isRevoked && !isExpired && !isNetwork;
    const Icon = isNotFound ? AlertCircle : isBurned ? Flame : isRevoked ? Ban : XCircle;
    const iconClass = isNotFound
        ? 'bg-muted-surface text-muted-ink'
        : isBurned
            ? 'bg-brand-soft text-brand'
            : isRevoked || isGeneric
                ? 'bg-danger-soft text-danger'
                : 'bg-warning-soft text-warning';
    const title = isNotFound
        ? t('secureShare.status.notFound.title')
        : isBurned
            ? t('secureShare.status.burned.title')
            : isRevoked
                ? t('secureShare.status.revoked.title')
                : isExpired
                    ? t('secureShare.status.expired.title')
                    : isNetwork
                        ? t('secureShare.status.network.title')
                        : t('secureShare.status.generic.title');
    const subtitle = isNotFound
        ? t('secureShare.status.notFound.description')
        : isBurned
            ? t('secureShare.status.burned.description')
            : isRevoked
                ? t('secureShare.status.revoked.description')
                : isExpired
                    ? t('secureShare.status.expired.description')
                    : isNetwork
                        ? t('secureShare.status.network.description')
                        : t('secureShare.status.generic.description');

    return (
        <div className="app-card w-full max-w-sm rounded-[1.75rem] border border-line bg-surface p-7 text-center sm:p-8">
            <div className={`mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl ${iconClass}`}>
                <Icon size={27} />
            </div>
            <h1 className="text-xl font-bold tracking-[-0.025em] text-ink">{title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-ink">{subtitle}</p>

            <Link
                href="/"
                className="focus-ring mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-soft-ink hover:bg-hover-surface hover:text-ink"
            >
                <ArrowLeft size={16} />
                {t('secureShare.backToGenerator')}
            </Link>
        </div>
    );
}

interface ModalCopyRowProps {
    label: string;
    value: string;
    copyLabel: string;
    copiedLabel: string;
}

function ModalCopyRow({ label, value, copyLabel, copiedLabel }: ModalCopyRowProps) {
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<number | null>(null);

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
            }
        };
    }, []);

    const handleCopy = async () => {
        if (!value) return;
        try {
            await navigator.clipboard.writeText(value);
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
            }
            setCopied(true);
            timerRef.current = window.setTimeout(() => {
                setCopied(false);
                timerRef.current = null;
            }, 1400);
        } catch {
            // Read-only input remains selectable for manual copy.
        }
    };

    return (
        <div className="space-y-1.5">
            <span className="ml-0.5 block text-xs font-semibold text-muted-ink">{label}</span>
            <div className="flex items-center gap-1.5 rounded-2xl bg-muted-surface p-1.5">
                <input
                    type="text"
                    readOnly
                    value={value}
                    aria-label={label}
                    className="min-w-0 flex-1 cursor-text truncate border-none bg-transparent px-2 font-mono text-xs text-soft-ink outline-none"
                    onClick={(event) => event.currentTarget.select()}
                />
                <button
                    type="button"
                    onClick={handleCopy}
                    disabled={!value}
                    aria-label={copied ? copiedLabel : copyLabel}
                    className="focus-ring inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl bg-raised text-muted-ink transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                    {copied ? <Check size={16} className="text-brand" /> : <Copy size={16} />}
                </button>
            </div>
        </div>
    );
}

interface PlainTextModalProps {
    id: string;
    isOpen: boolean;
    onClose: () => void;
}

function PlainTextModal({ id, isOpen, onClose }: PlainTextModalProps) {
    const t = useTranslations('secureShare.plainTextModal');
    const dialogRef = useRef<HTMLDivElement>(null);
    const closeBtnRef = useRef<HTMLButtonElement>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!isOpen) return;

        const previouslyFocused = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        closeBtnRef.current?.focus();

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onCloseRef.current();
                return;
            }

            trapDialogFocus(event, dialogRef.current);
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousOverflow;
            previouslyFocused?.focus({ preventScroll: true });
        };
    }, [isOpen]);

    if (!isOpen) return null;

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const plainTextUrl = `${origin}/s/${encodeURIComponent(id)}?format=text`;
    const curlCommand = `curl -sS "${plainTextUrl}"`;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onClick={onClose}
                className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
            />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="plaintext-modal-title"
                aria-describedby="plaintext-modal-description"
                className="app-card relative z-10 w-full max-w-[27rem] rounded-3xl border border-line bg-surface p-6 text-left animate-in zoom-in-95 duration-150"
            >
                <div className="mb-4 flex items-start justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                        <FileText size={20} />
                    </div>
                    <button
                        ref={closeBtnRef}
                        type="button"
                        onClick={onClose}
                        aria-label={t('close')}
                        className="focus-ring -mr-1.5 -mt-1.5 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink sm:min-h-9 sm:min-w-9"
                    >
                        <X size={18} />
                    </button>
                </div>

                <h2 id="plaintext-modal-title" className="text-lg font-bold tracking-[-0.02em] text-ink">
                    {t('title')}
                </h2>
                <p id="plaintext-modal-description" className="mt-1 text-sm leading-relaxed text-muted-ink">
                    {t('description')}
                </p>

                <div className="mt-5 space-y-3">
                    <ModalCopyRow
                        label={t('urlLabel')}
                        value={plainTextUrl}
                        copyLabel={t('copy')}
                        copiedLabel={t('copied')}
                    />
                    <ModalCopyRow
                        label={t('curlLabel')}
                        value={curlCommand}
                        copyLabel={t('copy')}
                        copiedLabel={t('copied')}
                    />
                </div>
            </div>
        </div>
    );
}

interface RevokeModalProps {
    isOpen: boolean;
    isRevoking: boolean;
    hasError: boolean;
    onClose: () => void;
    onConfirm: () => void;
}

function RevokeModal({
    isOpen,
    isRevoking,
    hasError,
    onClose,
    onConfirm,
}: RevokeModalProps) {
    const t = useTranslations('secureShare.revoke');
    const dialogRef = useRef<HTMLDivElement>(null);
    const cancelBtnRef = useRef<HTMLButtonElement>(null);
    const onCloseRef = useRef(onClose);
    const isRevokingRef = useRef(isRevoking);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        isRevokingRef.current = isRevoking;
    }, [isRevoking]);

    useEffect(() => {
        if (!isOpen) return;

        const previouslyFocused = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        cancelBtnRef.current?.focus();

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !isRevokingRef.current) {
                event.preventDefault();
                onCloseRef.current();
                return;
            }

            trapDialogFocus(event, dialogRef.current);
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousOverflow;
            previouslyFocused?.focus({ preventScroll: true });
        };
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                disabled={isRevoking}
                onClick={onClose}
                className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
            />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="revoke-modal-title"
                aria-describedby="revoke-modal-description"
                className="app-card relative z-10 w-full max-w-sm rounded-3xl border border-line bg-surface p-6 text-left animate-in zoom-in-95 duration-150"
            >
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-danger-soft text-danger">
                    <Link2Off size={21} />
                </div>

                <h2 id="revoke-modal-title" className="text-lg font-bold tracking-[-0.02em] text-ink">
                    {t('modalTitle')}
                </h2>
                <p id="revoke-modal-description" className="mt-1.5 text-sm leading-relaxed text-muted-ink">
                    {t('modalDescription')}
                </p>

                {hasError ? (
                    <p role="alert" className="mt-3 text-xs font-medium text-danger">
                        {t('failed')}
                    </p>
                ) : null}

                <div className="mt-6 grid grid-cols-2 gap-2.5">
                    <button
                        ref={cancelBtnRef}
                        type="button"
                        onClick={onClose}
                        disabled={isRevoking}
                        className="focus-ring inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-raised px-4 text-sm font-semibold text-soft-ink transition-colors hover:bg-hover-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {t('cancel')}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={isRevoking}
                        className="focus-ring inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-danger-strong px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {isRevoking ? <Loader2 size={15} className="animate-spin" /> : null}
                        <span>{isRevoking ? t('revoking') : t('confirm')}</span>
                    </button>
                </div>
            </div>
        </div>
    );
}

export function SecureShareView({ id }: SecureShareViewProps) {
    const t = useTranslations();
    const [codeData, setCodeData] = useState<CodeData | null>(null);
    const [error, setError] = useState<ErrorData | null>(null);
    const [loading, setLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [timeLeft, setTimeLeft] = useState(30);
    const [plainTextModalOpen, setPlainTextModalOpen] = useState(false);
    const [revokeModalOpen, setRevokeModalOpen] = useState(false);
    const [isRevoking, setIsRevoking] = useState(false);
    const [revokeError, setRevokeError] = useState(false);

    const refreshingRef = useRef(false);
    const lastRefreshAttemptRef = useRef(0);
    const activeAbortRef = useRef<AbortController | null>(null);

    const fetchShare = useCallback(async (mode: 'initial' | 'refresh') => {
        if (mode === 'refresh') {
            if (refreshingRef.current) return;
            const nowMs = Date.now();
            if (nowMs - lastRefreshAttemptRef.current < 4_000) return;
            refreshingRef.current = true;
            lastRefreshAttemptRef.current = nowMs;
            setIsRefreshing(true);
        }

        const controller = new AbortController();
        activeAbortRef.current?.abort();
        activeAbortRef.current = controller;

        try {
            const response = await fetch(`/api/share/${encodeURIComponent(id)}`, {
                cache: 'no-store',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => null) as { errorType?: unknown } | null;
                const errorType = parseErrorType(errorData?.errorType);

                if (mode === 'initial' || errorType === 'revoked' || errorType === 'not_found' || errorType === 'expired') {
                    setCodeData(null);
                    setPlainTextModalOpen(false);
                    setRevokeModalOpen(false);
                    setError({ errorType });
                }
                return;
            }

            const nextData = await response.json() as CodeData;
            setCodeData(nextData);
            setError(null);
        } catch (fetchError) {
            if (controller.signal.aborted) return;
            if (mode === 'initial') {
                setError({ errorType: 'network' });
            }
            console.error(fetchError);
        } finally {
            if (mode === 'refresh') {
                refreshingRef.current = false;
                if (!controller.signal.aborted) {
                    setIsRefreshing(false);
                }
            }
            if (mode === 'initial' && !controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, [id]);

    useEffect(() => {
        fetchShare('initial');
        return () => {
            activeAbortRef.current?.abort();
        };
    }, [fetchShare]);

    useEffect(() => {
        if (!codeData || error) return;

        const shouldPrefetch = (periodIndex: number) => {
            if (codeData.burnAfterReading) return false;
            const expiresMs = new Date(codeData.expiresAt).getTime();
            if (Date.now() >= expiresMs) return false;

            // Only prefetch proactively when the server returned a multi-code buffer
            // (avoids 4s polling loops during the share's very last period where codes.length === 1),
            // or when the local buffer has already been exhausted (e.g. after returning to a tab).
            return (
                (codeData.codes.length > 1 && periodIndex >= codeData.codes.length - 1)
                || periodIndex >= codeData.codes.length
            );
        };

        const update = () => {
            const now = Math.floor(Date.now() / 1000);
            const elapsed = now - codeData.firstCodeTimestamp;
            const periodIndex = Math.max(0, Math.floor(elapsed / codeData.period));
            const timeIntoCurrentPeriod = ((elapsed % codeData.period) + codeData.period) % codeData.period;

            setTimeLeft(codeData.period - timeIntoCurrentPeriod);
            setCurrentIndex(periodIndex);

            if (document.visibilityState === 'visible' && shouldPrefetch(periodIndex)) {
                void fetchShare('refresh');
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && !codeData.burnAfterReading) {
                const now = Math.floor(Date.now() / 1000);
                const periodIndex = Math.max(0, Math.floor((now - codeData.firstCodeTimestamp) / codeData.period));
                if (shouldPrefetch(periodIndex)) {
                    lastRefreshAttemptRef.current = 0;
                    void fetchShare('refresh');
                }
            }
        };

        update();
        const interval = window.setInterval(update, 250);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('online', handleVisibilityChange);
        return () => {
            window.clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('online', handleVisibilityChange);
        };
    }, [codeData, error, fetchShare]);

    // Warn before refreshing/closing while a one-time code window is still active.
    const isOneTimeActive = Boolean(
        codeData
        && codeData.burnAfterReading
        && !error
        && currentIndex < codeData.codes.length,
    );

    useEffect(() => {
        if (!isOneTimeActive) return;

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [isOneTimeActive]);

    const handleRevoke = async () => {
        activeAbortRef.current?.abort();
        setIsRevoking(true);
        setRevokeError(false);

        try {
            const response = await fetch(`/api/share/${encodeURIComponent(id)}`, {
                method: 'DELETE',
                cache: 'no-store',
                headers: { Accept: 'application/json' },
            });

            if (response.ok) {
                setRevokeModalOpen(false);
                setPlainTextModalOpen(false);
                setCodeData(null);
                setError({ errorType: 'revoked' });
                return;
            }

            const data = await response.json().catch(() => null) as { errorType?: unknown } | null;
            const errorType = parseErrorType(data?.errorType);

            if (errorType === 'revoked' || errorType === 'not_found' || errorType === 'burned') {
                setRevokeModalOpen(false);
                setPlainTextModalOpen(false);
                setCodeData(null);
                setError({ errorType });
                return;
            }

            setRevokeError(true);
        } catch {
            setRevokeError(true);
        } finally {
            setIsRevoking(false);
        }
    };

    const handleClosePlainTextModal = useCallback(() => {
        setPlainTextModalOpen(false);
    }, []);

    const handleCloseRevokeModal = useCallback(() => {
        setRevokeModalOpen(false);
        setRevokeError(false);
    }, []);

    if (loading) {
        return (
            <SharePageShell>
                <div className="flex flex-col items-center gap-3 text-muted-ink" role="status">
                    <div className="h-9 w-9 animate-spin rounded-full border-2 border-line border-t-brand" />
                    <span className="text-sm font-medium">{t('secureShare.loading')}</span>
                </div>
            </SharePageShell>
        );
    }

    if (error) {
        return (
            <SharePageShell>
                <StatusCard error={error} />
            </SharePageShell>
        );
    }

    if (!codeData || currentIndex >= codeData.codes.length) {
        if (codeData && !codeData.burnAfterReading && isRefreshing) {
            return (
                <SharePageShell>
                    <div className="flex flex-col items-center gap-3 text-muted-ink" role="status">
                        <div className="h-9 w-9 animate-spin rounded-full border-2 border-line border-t-brand" />
                        <span className="text-sm font-medium">{t('secureShare.loading')}</span>
                    </div>
                </SharePageShell>
            );
        }

        return (
            <SharePageShell>
                <div className="app-card w-full max-w-sm rounded-[1.75rem] border border-line bg-surface p-8 text-center">
                    <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted-surface text-muted-ink">
                        <Clock size={27} />
                    </div>
                    <h1 className="text-xl font-bold text-ink">{t('secureShare.status.windowEnded.title')}</h1>
                    <p className="mt-2 text-sm leading-relaxed text-muted-ink">
                        {t('secureShare.status.windowEnded.description')}
                    </p>
                </div>
            </SharePageShell>
        );
    }

    const progress = (timeLeft / codeData.period) * 100;
    const currentCode = codeData.codes[currentIndex];
    const timeUntilExpiry = Math.max(0, new Date(codeData.expiresAt).getTime() - Date.now());
    const totalMinutesUntilExpiry = Math.max(1, Math.ceil(timeUntilExpiry / (1000 * 60)));
    const totalHoursUntilExpiry = Math.floor(totalMinutesUntilExpiry / 60);
    const daysUntilExpiry = Math.floor(totalHoursUntilExpiry / 24);
    const remainingHoursAfterDays = totalHoursUntilExpiry % 24;
    const minutesUntilExpiry = totalMinutesUntilExpiry % 60;

    const remainingLabel = daysUntilExpiry > 0
        ? remainingHoursAfterDays > 0
            ? t('secureShare.remaining.daysHours', {
                days: daysUntilExpiry,
                hours: remainingHoursAfterDays,
            })
            : t('secureShare.remaining.days', { days: daysUntilExpiry })
        : totalHoursUntilExpiry > 0 && minutesUntilExpiry > 0
            ? t('secureShare.remaining.hoursMinutes', {
                hours: totalHoursUntilExpiry,
                minutes: minutesUntilExpiry,
            })
            : totalHoursUntilExpiry > 0
                ? t('secureShare.remaining.hours', { hours: totalHoursUntilExpiry })
                : t('secureShare.remaining.minutes', { minutes: minutesUntilExpiry });

    const canRevoke = !codeData.burnAfterReading && codeData.allowRevoke;

    return (
        <SharePageShell>
            <div className="w-full max-w-[27rem]">
                <div className="mb-4 flex items-center justify-center">
                    {codeData.burnAfterReading ? (
                        <div className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft px-3 text-xs font-semibold text-brand">
                            <Flame size={14} />
                            {t('secureShare.badge.oneTime')}
                        </div>
                    ) : (
                        <div className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-3 text-xs font-semibold text-warning">
                            <Clock size={14} />
                            {remainingLabel}
                        </div>
                    )}
                </div>

                <div className="app-card overflow-hidden rounded-[1.75rem] border border-line bg-surface sm:rounded-[2rem]">
                    <div className="border-b border-line px-5 py-4 sm:px-8">
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-ink">{t('secureShare.currentCode')}</p>
                    </div>
                    <TokenDisplay
                        token={currentCode}
                        progress={progress}
                        timeLeft={timeLeft}
                        isValid
                    />
                </div>

                {!codeData.burnAfterReading ? (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                            type="button"
                            onClick={() => setPlainTextModalOpen(true)}
                            className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-xs font-semibold text-soft-ink transition-colors hover:bg-hover-surface hover:text-ink sm:min-h-9 sm:px-3"
                        >
                            <FileText size={14} aria-hidden="true" />
                            <span>{t('secureShare.plainTextLink')}</span>
                        </button>

                        {canRevoke ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setRevokeError(false);
                                    setRevokeModalOpen(true);
                                }}
                                className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-xs font-semibold text-soft-ink transition-colors hover:border-danger/35 hover:bg-danger-soft hover:text-danger sm:min-h-9 sm:px-3"
                            >
                                <Link2Off size={14} aria-hidden="true" />
                                <span>{t('secureShare.revoke.action')}</span>
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </div>

            <PlainTextModal
                id={id}
                isOpen={plainTextModalOpen}
                onClose={handleClosePlainTextModal}
            />

            <RevokeModal
                isOpen={revokeModalOpen}
                isRevoking={isRevoking}
                hasError={revokeError}
                onClose={handleCloseRevokeModal}
                onConfirm={handleRevoke}
            />
        </SharePageShell>
    );
}
