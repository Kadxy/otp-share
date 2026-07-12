"use client";

import { useEffect, useState } from 'react';
import {
    AlertCircle,
    ArrowLeft,
    Clock,
    Flame,
    ShieldCheck,
    XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { BrandMark } from '@/components/BrandMark';
import { TokenDisplay } from '@/components/TOTPCard/TokenDisplay';

interface CodeData {
    codes: string[];
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    expiresAt: string;
}

interface ErrorData {
    errorType?: 'not_found' | 'expired' | 'burned' | 'network' | 'server';
}

interface SecureShareViewProps {
    id: string;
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
    const isExpired = error.errorType === 'expired';
    const isNetwork = error.errorType === 'network';
    const isGeneric = !isNotFound && !isBurned && !isExpired && !isNetwork;
    const Icon = isNotFound ? AlertCircle : isBurned ? Flame : XCircle;
    const iconClass = isNotFound
        ? 'bg-muted-surface text-muted-ink'
        : isBurned
            ? 'bg-brand-soft text-brand'
            : isGeneric
                ? 'bg-danger-soft text-danger'
                : 'bg-warning-soft text-warning';
    const title = isNotFound
        ? t('secureShare.status.notFound.title')
        : isBurned
            ? t('secureShare.status.burned.title')
            : isExpired
                ? t('secureShare.status.expired.title')
                : isNetwork
                    ? t('secureShare.status.network.title')
                    : t('secureShare.status.generic.title');
    const subtitle = isNotFound
        ? t('secureShare.status.notFound.description')
        : isBurned
            ? t('secureShare.status.burned.description')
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

export function SecureShareView({ id }: SecureShareViewProps) {
    const t = useTranslations();
    const [codeData, setCodeData] = useState<CodeData | null>(null);
    const [error, setError] = useState<ErrorData | null>(null);
    const [loading, setLoading] = useState(true);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [timeLeft, setTimeLeft] = useState(30);

    useEffect(() => {
        const controller = new AbortController();

        const fetchCodes = async () => {
            try {
                const response = await fetch(`/api/share/${id}`, {
                    cache: 'no-store',
                    signal: controller.signal,
                });

                if (!response.ok) {
                    const errorData = await response.json().catch(() => null) as { errorType?: unknown } | null;
                    const errorType = errorData?.errorType;

                    setError({
                        errorType: errorType === 'not_found'
                            || errorType === 'expired'
                            || errorType === 'burned'
                            || errorType === 'server'
                            ? errorType
                            : undefined,
                    });
                    return;
                }

                setCodeData(await response.json());
            } catch (fetchError) {
                if (controller.signal.aborted) return;
                setError({ errorType: 'network' });
                console.error(fetchError);
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };

        fetchCodes();
        return () => controller.abort();
    }, [id]);

    useEffect(() => {
        if (!codeData) return;

        const update = () => {
            const now = Math.floor(Date.now() / 1000);
            const elapsed = now - codeData.firstCodeTimestamp;
            const periodIndex = Math.max(0, Math.floor(elapsed / codeData.period));
            const timeIntoCurrentPeriod = ((elapsed % codeData.period) + codeData.period) % codeData.period;

            setTimeLeft(codeData.period - timeIntoCurrentPeriod);
            setCurrentIndex(periodIndex);
        };

        update();
        const interval = window.setInterval(update, 250);
        return () => window.clearInterval(interval);
    }, [codeData]);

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
    const hoursUntilExpiry = Math.floor(totalMinutesUntilExpiry / 60);
    const minutesUntilExpiry = totalMinutesUntilExpiry % 60;

    return (
        <SharePageShell>
            <div className="w-full max-w-[27rem]">
                <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
                    <div className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-soft-ink">
                        <ShieldCheck size={14} className="text-success" />
                        {t('secureShare.badge.secure')}
                    </div>

                    {codeData.burnAfterReading ? (
                        <div className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft px-3 text-xs font-semibold text-brand">
                            <Flame size={14} />
                            {t('secureShare.badge.oneTime')}
                        </div>
                    ) : (
                        <div className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-3 text-xs font-semibold text-warning">
                            <Clock size={14} />
                            {hoursUntilExpiry > 0 && minutesUntilExpiry > 0
                                ? t('secureShare.remaining.hoursMinutes', {
                                    hours: hoursUntilExpiry,
                                    minutes: minutesUntilExpiry,
                                })
                                : hoursUntilExpiry > 0
                                    ? t('secureShare.remaining.hours', { hours: hoursUntilExpiry })
                                    : t('secureShare.remaining.minutes', { minutes: minutesUntilExpiry })}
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

                <p className="mt-5 text-center text-xs leading-relaxed text-muted-ink">
                    {t('secureShare.secretNeverUploaded')}
                </p>
            </div>
        </SharePageShell>
    );
}
