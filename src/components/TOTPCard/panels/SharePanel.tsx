import { useEffect, useState } from 'react';
import {
    ArrowRight,
    Check,
    ChevronLeft,
    Copy,
    Link2,
    Loader2,
    TimerReset,
} from 'lucide-react';
import clsx from 'clsx';
import { useTranslations } from 'next-intl';
import { TOTPParams } from '../types';
import { calculateCodes } from '../utils';
import { buildPublicShareUrl } from '@/lib/share-url';

interface Props {
    secret: string;
    params: TOTPParams;
}

interface CopyFieldProps {
    url: string;
    label: string;
}

function CopyField({ url, label }: CopyFieldProps) {
    const t = useTranslations();
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        if (!url) return;

        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1400);
        } catch {
            // The read-only field still supports manual selection and copy.
        }
    };

    return (
        <div className="flex items-center gap-1.5 rounded-2xl bg-muted-surface p-1.5">
            <input
                type="text"
                readOnly
                value={url}
                aria-label={label}
                className="min-w-0 flex-1 cursor-text truncate border-none bg-transparent px-2 font-mono text-xs text-soft-ink outline-none"
                onClick={(event) => event.currentTarget.select()}
            />
            <button
                type="button"
                onClick={handleCopy}
                disabled={!url}
                aria-label={copied ? t('share.result.copied') : t('share.result.copy')}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-raised text-muted-ink transition-colors hover:text-ink focus-visible:outline-none focus-visible:text-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
                {copied ? <Check size={17} className="text-brand" /> : <Copy size={17} />}
            </button>
        </div>
    );
}

export function SharePanel({ secret, params }: Props) {
    const t = useTranslations();
    const [step, setStep] = useState<'menu' | 'config' | 'result'>('menu');
    const [secureConfig, setSecureConfig] = useState({ oneTime: true, expiresIn: '1h' });
    const [generatedLink, setGeneratedLink] = useState('');
    const [publicLink, setPublicLink] = useState('');
    const [publicCopied, setPublicCopied] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [createError, setCreateError] = useState(false);

    useEffect(() => {
        setPublicLink(buildPublicShareUrl(window.location.origin, secret, params));
    }, [secret, params]);

    const handleCopyPublicLink = async () => {
        if (!publicLink) return;

        try {
            await navigator.clipboard.writeText(publicLink);
            setPublicCopied(true);
            window.setTimeout(() => setPublicCopied(false), 1200);
        } catch {
            // Clipboard access is browser-controlled.
        }
    };

    const handleCreateSecureLink = async () => {
        setIsCreating(true);
        setCreateError(false);
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

        try {
            const hoursMap: Record<string, number> = { '1h': 1, '12h': 12, '24h': 24 };
            const hours = hoursMap[secureConfig.expiresIn] || 1;
            const now = Math.floor(Date.now() / 1000);
            const firstCodeTimestamp = Math.floor(now / params.period) * params.period;
            const codes = calculateCodes(
                secret,
                params.period,
                params.digits,
                params.algorithm,
                hours,
                firstCodeTimestamp,
            );

            const response = await fetch('/api/share', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    codes,
                    period: params.period,
                    startTime: firstCodeTimestamp,
                    expiresIn: secureConfig.expiresIn,
                    burnAfterReading: secureConfig.oneTime,
                }),
                signal: controller.signal,
            });

            const data = await response.json().catch(() => null) as { id?: unknown; error?: unknown } | null;

            if (!response.ok) throw new Error('CREATE_FAILED');

            if (!data || typeof data.id !== 'string') {
                throw new Error('INVALID_RESPONSE');
            }

            setGeneratedLink(`${window.location.origin}/s/${data.id}`);
            setStep('result');
        } catch {
            setCreateError(true);
        } finally {
            window.clearTimeout(timeoutId);
            setIsCreating(false);
        }
    };

    if (step === 'menu') {
        return (
            <div className="w-full space-y-1.5 animate-in fade-in zoom-in-95 duration-150">
                <button
                    type="button"
                    onClick={handleCopyPublicLink}
                    disabled={!publicLink}
                    aria-label={publicCopied ? t('share.setup.copiedAria') : t('share.setup.copyAria')}
                    className="group flex min-h-16 w-full items-center gap-3 rounded-xl border border-line bg-raised px-2.5 py-3 text-left transition-colors hover:bg-muted-surface focus-visible:bg-muted-surface focus-visible:outline-none disabled:opacity-50"
                >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-direct-soft text-direct">
                        <Link2 size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink">{t('share.setup.copyTitle')}</span>
                        <span className="mt-0.5 block truncate font-mono text-xs text-muted-ink">
                            {publicLink}
                        </span>
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center text-muted-ink transition-colors group-hover:text-ink">
                        {publicCopied ? <Check size={17} className="text-direct" /> : <Copy size={17} />}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setCreateError(false);
                        setStep('config');
                    }}
                    className="group flex min-h-16 w-full items-center gap-3 rounded-xl border border-line bg-raised px-2.5 py-3 text-left transition-colors hover:bg-muted-surface focus-visible:bg-muted-surface focus-visible:outline-none"
                >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
                        <TimerReset size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink">{t('share.temporary.menuTitle')}</span>
                        <span className="mt-0.5 block truncate text-xs text-muted-ink">{t('share.temporary.menuDescription')}</span>
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center text-muted-ink">
                        <ArrowRight size={17} className="transition-colors group-hover:text-ink" />
                    </span>
                </button>
            </div>
        );
    }

    if (step === 'config') {
        const createButtonLabel = isCreating
            ? t('share.temporary.creating')
            : t('share.temporary.create');

        return (
            <div className="w-full space-y-4 animate-in slide-in-from-right-4 duration-150">
                <div className="flex items-start gap-1">
                    <button
                        type="button"
                        onClick={() => setStep('menu')}
                        aria-label={t('share.temporary.back')}
                        className="-ml-2 inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink focus-visible:outline-none focus-visible:bg-hover-surface"
                    >
                        <ChevronLeft size={19} />
                    </button>
                    <div className="pt-2">
                        <h2 className="text-sm font-bold text-ink">{t('share.temporary.title')}</h2>
                    </div>
                </div>

                <div className="space-y-1">
                    <div className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)] items-center gap-4 px-1">
                        <span className="text-sm font-semibold text-ink">
                            {t('share.temporary.expiresAfter')}
                        </span>
                        <div
                            className="grid grid-cols-3 gap-1 rounded-xl bg-muted-surface p-1"
                            role="group"
                            aria-label={t('share.temporary.expiresAfter')}
                        >
                            {['1h', '12h', '24h'].map((time) => (
                                <button
                                    key={time}
                                    type="button"
                                    aria-pressed={secureConfig.expiresIn === time}
                                    onClick={() => setSecureConfig({ ...secureConfig, expiresIn: time })}
                                    className={clsx(
                                        "focus-ring min-h-9 whitespace-nowrap rounded-lg px-1 text-xs font-semibold transition-colors",
                                        secureConfig.expiresIn === time
                                            ? "bg-raised text-brand shadow-sm"
                                            : "text-muted-ink hover:bg-hover-surface hover:text-ink",
                                    )}
                                >
                                    {t('share.temporary.expiryHours', { hours: Number.parseInt(time, 10) })}
                                </button>
                            ))}
                        </div>
                    </div>

                    <button
                        type="button"
                        role="switch"
                        aria-checked={secureConfig.oneTime}
                        onClick={() => setSecureConfig({ ...secureConfig, oneTime: !secureConfig.oneTime })}
                        className="focus-ring flex min-h-12 w-full items-center justify-between rounded-xl px-1 text-left transition-colors hover:bg-hover-surface"
                    >
                        <span className="text-sm font-semibold text-ink">{t('share.temporary.burnTitle')}</span>
                        <span
                            aria-hidden="true"
                            className={clsx(
                                "relative ml-4 h-6 w-10 shrink-0 rounded-full transition-colors duration-150",
                                secureConfig.oneTime ? "bg-brand-strong" : "bg-line-strong",
                            )}
                        >
                            <span
                                className={clsx(
                                    "absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150",
                                    secureConfig.oneTime && "translate-x-4",
                                )}
                            />
                        </span>
                    </button>
                </div>

                <div className="flex min-h-10 items-center gap-3">
                    <div className="min-w-0 flex-1">
                        {createError ? (
                            <p role="alert" className="text-xs font-medium text-danger">
                                {t('share.temporary.createFailed')}
                            </p>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        onClick={handleCreateSecureLink}
                        disabled={isCreating}
                        className="focus-ring inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-strong px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand disabled:cursor-not-allowed disabled:opacity-55"
                    >
                        {isCreating ? <Loader2 size={15} className="animate-spin" /> : null}
                        <span>{createButtonLabel}</span>
                        {!isCreating ? <ArrowRight size={15} /> : null}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full space-y-3 text-center animate-in slide-in-from-right-4 duration-150">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <Check size={20} />
            </div>
            <h2 className="text-base font-bold text-ink">{t('share.result.title')}</h2>

            <CopyField url={generatedLink} label={t('share.result.linkLabel')} />

            <button
                type="button"
                onClick={() => setStep('config')}
                className="min-h-10 rounded-lg px-3 text-sm font-semibold text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink focus-visible:outline-none focus-visible:bg-hover-surface"
            >
                {t('share.result.createAnother')}
            </button>
        </div>
    );
}
