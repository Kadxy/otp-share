import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import {
    ArrowRight,
    Check,
    ChevronLeft,
    ChevronsUpDown,
    Clock,
    Copy,
    FileText,
    Flame,
    Globe,
    Link2,
    Link2Off,
    Loader2,
    TimerReset,
} from 'lucide-react';
import clsx from 'clsx';
import { useTranslations } from '@/i18n/provider';
import { TOTPParams } from '../types';
import { generateShareCodesBase64 } from '@/lib/calculate-codes-client';
import { buildPublicShareUrl } from '@/lib/share-url';

interface Props {
    secret: string;
    params: TOTPParams;
}

interface CopyFieldProps {
    value: string;
    label: string;
    copyAria: string;
    copiedAria: string;
}

const EXPIRY_OPTIONS = [
    { key: '1h', seconds: 60 * 60, unit: 'hours', value: 1 },
    { key: '12h', seconds: 12 * 60 * 60, unit: 'hours', value: 12 },
    { key: '24h', seconds: 24 * 60 * 60, unit: 'hours', value: 24 },
    { key: '7d', seconds: 7 * 24 * 60 * 60, unit: 'days', value: 7 },
] as const;

type ExpiryOptionKey = typeof EXPIRY_OPTIONS[number]['key'];

interface ExpirySelectProps {
    value: ExpiryOptionKey;
    labelledBy: string;
    onChange: (value: ExpiryOptionKey) => void;
}

function ExpirySelect({ value, labelledBy, onChange }: ExpirySelectProps) {
    const t = useTranslations('share.temporary');
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const getLabel = (option: typeof EXPIRY_OPTIONS[number]) => (
        option.unit === 'days'
            ? t('expiryDays', { days: option.value })
            : t('expiryHours', { hours: option.value })
    );

    const selectedIndex = EXPIRY_OPTIONS.findIndex((opt) => opt.key === value);
    const selectedOption = EXPIRY_OPTIONS[selectedIndex] ?? EXPIRY_OPTIONS[0];

    useEffect(() => {
        if (!open) return;

        const frameId = window.requestAnimationFrame(() => {
            optionRefs.current[Math.max(0, selectedIndex)]?.focus();
        });

        const handlePointerDown = (event: MouseEvent | TouchEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };

        const handleKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
                triggerRef.current?.focus();
            } else if (event.key === 'Tab') {
                setOpen(false);
            }
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown, true);
        return () => {
            window.cancelAnimationFrame(frameId);
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('touchstart', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [open, selectedIndex]);

    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
        }
    };

    const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            optionRefs.current[(index + 1) % EXPIRY_OPTIONS.length]?.focus();
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            optionRefs.current[(index - 1 + EXPIRY_OPTIONS.length) % EXPIRY_OPTIONS.length]?.focus();
        } else if (event.key === 'Home') {
            event.preventDefault();
            optionRefs.current[0]?.focus();
        } else if (event.key === 'End') {
            event.preventDefault();
            optionRefs.current[EXPIRY_OPTIONS.length - 1]?.focus();
        }
    };

    const handleRootBlur = (event: FocusEvent<HTMLDivElement>) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null)) {
            setOpen(false);
        }
    };

    return (
        <div ref={rootRef} onBlur={handleRootBlur} className="relative shrink-0">
            <button
                ref={triggerRef}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-labelledby={labelledBy}
                onClick={() => setOpen((prev) => !prev)}
                onKeyDown={handleTriggerKeyDown}
                className={clsx(
                    "focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line bg-muted-surface px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-hover-surface sm:min-h-8",
                    open && "border-line-strong bg-hover-surface",
                )}
            >
                <span className="tabular-nums">{getLabel(selectedOption)}</span>
                <ChevronsUpDown
                    size={13}
                    aria-hidden="true"
                    className="text-muted-ink"
                />
            </button>

            {open ? (
                <div
                    role="listbox"
                    aria-labelledby={labelledBy}
                    className="app-card absolute right-0 top-[calc(100%+6px)] z-30 min-w-[8rem] rounded-xl border border-line-strong bg-raised p-1 animate-in fade-in zoom-in-95 duration-100"
                >
                    {EXPIRY_OPTIONS.map((option, index) => {
                        const isSelected = option.key === value;
                        return (
                            <button
                                key={option.key}
                                ref={(node) => {
                                    optionRefs.current[index] = node;
                                }}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onKeyDown={(event) => handleOptionKeyDown(event, index)}
                                onClick={() => {
                                    onChange(option.key);
                                    setOpen(false);
                                    triggerRef.current?.focus();
                                }}
                                className={clsx(
                                    "focus-ring flex min-h-10 w-full items-center justify-between gap-3 whitespace-nowrap rounded-lg px-2.5 text-left text-xs transition-colors sm:min-h-8",
                                    isSelected
                                        ? "bg-brand-soft font-bold text-brand"
                                        : "font-medium text-soft-ink hover:bg-hover-surface hover:text-ink",
                                )}
                            >
                                <span className="tabular-nums">{getLabel(option)}</span>
                                {isSelected ? <Check size={13} aria-hidden="true" /> : null}
                            </button>
                        );
                    })}
                </div>
            ) : null}
        </div>
    );
}

function CopyField({ value, label, copyAria, copiedAria }: CopyFieldProps) {
    const [copiedValue, setCopiedValue] = useState<string | null>(null);
    const timerRef = useRef<number | null>(null);
    const copied = copiedValue !== null && copiedValue === value;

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
            setCopiedValue(value);
            timerRef.current = window.setTimeout(() => {
                setCopiedValue((prev) => (prev === value ? null : prev));
                timerRef.current = null;
            }, 1400);
        } catch {
            // The read-only field still supports manual selection and copy.
        }
    };

    return (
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
                aria-label={copied ? copiedAria : copyAria}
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
    const [secureConfig, setSecureConfig] = useState<{
        oneTime: boolean;
        allowRevoke: boolean;
        expiresIn: ExpiryOptionKey;
    }>({
        oneTime: true,
        allowRevoke: false,
        expiresIn: '1h',
    });
    const [resultMode, setResultMode] = useState<'web' | 'text'>('web');
    const [generatedLink, setGeneratedLink] = useState('');
    const [publicLink, setPublicLink] = useState('');
    const [publicCopied, setPublicCopied] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [createError, setCreateError] = useState(false);

    const publicCopyTimerRef = useRef<number | null>(null);
    const createAbortRef = useRef<AbortController | null>(null);
    const createTimeoutRef = useRef<number | null>(null);

    useEffect(() => {
        setPublicLink(buildPublicShareUrl(window.location.origin, secret, params));
    }, [secret, params]);

    useEffect(() => {
        return () => {
            if (publicCopyTimerRef.current !== null) {
                window.clearTimeout(publicCopyTimerRef.current);
            }
            if (createTimeoutRef.current !== null) {
                window.clearTimeout(createTimeoutRef.current);
            }
            createAbortRef.current?.abort();
        };
    }, []);

    const cancelActiveCreation = () => {
        if (createTimeoutRef.current !== null) {
            window.clearTimeout(createTimeoutRef.current);
            createTimeoutRef.current = null;
        }
        createAbortRef.current?.abort();
        createAbortRef.current = null;
    };

    const handleCopyPublicLink = async () => {
        if (!publicLink) return;

        try {
            await navigator.clipboard.writeText(publicLink);
            if (publicCopyTimerRef.current !== null) {
                window.clearTimeout(publicCopyTimerRef.current);
            }
            setPublicCopied(true);
            publicCopyTimerRef.current = window.setTimeout(() => {
                setPublicCopied(false);
                publicCopyTimerRef.current = null;
            }, 1200);
        } catch {
            // Clipboard access is browser-controlled.
        }
    };

    const handleCreateSecureLink = async () => {
        if (isCreating) return;

        cancelActiveCreation();
        setIsCreating(true);
        setCreateError(false);

        const controller = new AbortController();
        createAbortRef.current = controller;
        createTimeoutRef.current = window.setTimeout(() => controller.abort(), 15_000);

        try {
            const selectedExpiry = EXPIRY_OPTIONS.find((item) => item.key === secureConfig.expiresIn)
                ?? EXPIRY_OPTIONS[0];
            const now = Math.floor(Date.now() / 1000);
            const firstCodeTimestamp = Math.floor(now / params.period) * params.period;
            const count = Math.ceil(selectedExpiry.seconds / params.period);
            const codesB64 = await generateShareCodesBase64(
                {
                    secret,
                    period: params.period,
                    digits: params.digits,
                    algorithm: params.algorithm,
                    count,
                    startTimestamp: firstCodeTimestamp,
                },
                controller.signal,
            );

            const response = await fetch('/api/share', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    codesB64,
                    digits: params.digits,
                    period: params.period,
                    startTime: firstCodeTimestamp,
                    expiresIn: secureConfig.expiresIn,
                    burnAfterReading: secureConfig.oneTime,
                    allowRevoke: secureConfig.oneTime ? false : secureConfig.allowRevoke,
                }),
                signal: controller.signal,
            });

            const data = await response.json().catch(() => null) as { id?: unknown; error?: unknown } | null;

            if (!response.ok) throw new Error('CREATE_FAILED');

            if (!data || typeof data.id !== 'string') {
                throw new Error('INVALID_RESPONSE');
            }

            if (controller.signal.aborted) return;
            setGeneratedLink(`${window.location.origin}/s/${data.id}`);
            setResultMode('web');
            setStep('result');
        } catch {
            if (!controller.signal.aborted) {
                setCreateError(true);
            }
        } finally {
            if (createTimeoutRef.current !== null) {
                window.clearTimeout(createTimeoutRef.current);
                createTimeoutRef.current = null;
            }
            if (createAbortRef.current === controller) {
                createAbortRef.current = null;
            }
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
        const effectiveAllowRevoke = !secureConfig.oneTime && secureConfig.allowRevoke;

        return (
            <div className="w-full space-y-2.5 animate-in slide-in-from-right-4 duration-150">
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => {
                            cancelActiveCreation();
                            setStep('menu');
                        }}
                        aria-label={t('share.temporary.back')}
                        className="-ml-2 inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink focus-visible:outline-none focus-visible:bg-hover-surface"
                    >
                        <ChevronLeft size={18} />
                    </button>
                    <h2 className="text-sm font-bold tracking-[-0.015em] text-ink">{t('share.temporary.title')}</h2>
                </div>

                <div className="rounded-2xl border border-line bg-raised divide-y divide-line">
                    <div className="flex min-h-11 items-center gap-3 rounded-t-2xl px-3 py-2">
                        <span
                            aria-hidden="true"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-direct-soft text-direct"
                        >
                            <Clock size={15} />
                        </span>
                        <span
                            id="share-expires-label"
                            className="min-w-0 flex-1 text-[13px] font-semibold text-ink"
                        >
                            {t('share.temporary.expiresAfter')}
                        </span>
                        <ExpirySelect
                            value={secureConfig.expiresIn}
                            labelledBy="share-expires-label"
                            onChange={(expiresIn) => setSecureConfig((prev) => ({ ...prev, expiresIn }))}
                        />
                    </div>

                    <button
                        type="button"
                        role="switch"
                        aria-checked={secureConfig.oneTime}
                        onClick={() => setSecureConfig((prev) => {
                            const nextOneTime = !prev.oneTime;
                            return {
                                ...prev,
                                oneTime: nextOneTime,
                                allowRevoke: nextOneTime ? false : prev.allowRevoke,
                            };
                        })}
                        className="focus-ring flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-muted-surface/70"
                    >
                        <span
                            aria-hidden="true"
                            className={clsx(
                                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150",
                                secureConfig.oneTime
                                    ? "bg-brand-soft text-brand"
                                    : "bg-muted-surface text-muted-ink",
                            )}
                        >
                            <Flame size={15} />
                        </span>
                        <span className="min-w-0 flex-1 text-[13px] font-semibold text-ink">
                            {t('share.temporary.burnTitle')}
                        </span>
                        <span
                            aria-hidden="true"
                            className={clsx(
                                "relative ml-2 h-5.5 w-9.5 shrink-0 rounded-full transition-colors duration-150",
                                secureConfig.oneTime ? "bg-brand-strong" : "bg-line-strong",
                            )}
                        >
                            <span
                                className={clsx(
                                    "absolute left-0.5 top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150",
                                    secureConfig.oneTime && "translate-x-4",
                                )}
                            />
                        </span>
                    </button>

                    <button
                        type="button"
                        role="switch"
                        disabled={secureConfig.oneTime}
                        aria-checked={effectiveAllowRevoke}
                        onClick={() => setSecureConfig((prev) => ({ ...prev, allowRevoke: !prev.allowRevoke }))}
                        className={clsx(
                            "focus-ring flex min-h-11 w-full items-center gap-3 rounded-b-2xl px-3 py-2 text-left transition-all duration-150",
                            secureConfig.oneTime
                                ? "cursor-not-allowed opacity-45"
                                : "hover:bg-muted-surface/70",
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={clsx(
                                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150",
                                effectiveAllowRevoke
                                    ? "bg-warning-soft text-warning"
                                    : "bg-muted-surface text-muted-ink",
                            )}
                        >
                            <Link2Off size={15} />
                        </span>
                        <span className="min-w-0 flex-1 text-[13px] font-semibold text-ink">
                            {t('share.temporary.allowRevokeTitle')}
                        </span>
                        <span
                            aria-hidden="true"
                            className={clsx(
                                "relative ml-2 h-5.5 w-9.5 shrink-0 rounded-full transition-colors duration-150",
                                effectiveAllowRevoke ? "bg-brand-strong" : "bg-line-strong",
                            )}
                        >
                            <span
                                className={clsx(
                                    "absolute left-0.5 top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150",
                                    effectiveAllowRevoke && "translate-x-4",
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

    const plainTextLink = generatedLink ? `${generatedLink}?format=text` : '';
    const activeCopyValue = resultMode === 'web' ? generatedLink : plainTextLink;

    return (
        <div className="w-full space-y-2.5 text-center animate-in slide-in-from-right-4 duration-150">
            <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <Check size={19} />
            </div>
            <h2 className="text-base font-bold text-ink">{t('share.result.title')}</h2>

            <div className="mx-auto inline-grid grid-cols-2 gap-1 rounded-xl bg-muted-surface p-1" role="group">
                <button
                    type="button"
                    aria-pressed={resultMode === 'web'}
                    onClick={() => setResultMode('web')}
                    className={clsx(
                        "focus-ring inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors sm:min-h-7",
                        resultMode === 'web'
                            ? "bg-raised text-brand shadow-xs"
                            : "text-muted-ink hover:text-ink",
                    )}
                >
                    <Globe size={13} aria-hidden="true" />
                    <span>{t('share.result.modeWeb')}</span>
                </button>
                <button
                    type="button"
                    aria-pressed={resultMode === 'text'}
                    onClick={() => setResultMode('text')}
                    className={clsx(
                        "focus-ring inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors sm:min-h-7",
                        resultMode === 'text'
                            ? "bg-raised text-brand shadow-xs"
                            : "text-muted-ink hover:text-ink",
                    )}
                >
                    <FileText size={13} aria-hidden="true" />
                    <span>{t('share.result.modeText')}</span>
                </button>
            </div>

            <CopyField
                value={activeCopyValue}
                label={resultMode === 'web' ? t('share.result.linkLabel') : t('share.result.textLinkLabel')}
                copyAria={resultMode === 'web' ? t('share.result.copy') : t('share.result.copyText')}
                copiedAria={resultMode === 'web' ? t('share.result.copied') : t('share.result.copiedText')}
            />

            <button
                type="button"
                onClick={() => setStep('config')}
                className="min-h-9 rounded-lg px-3 text-sm font-semibold text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink focus-visible:outline-none focus-visible:bg-hover-surface"
            >
                {t('share.result.createAnother')}
            </button>
        </div>
    );
}
