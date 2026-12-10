import { useState, useRef, useEffect } from 'react';
import { Check, KeyRound } from 'lucide-react';
import clsx from 'clsx';
import { useTranslations } from '@/i18n/provider';

interface Props {
    token: string;
    progress: number;
    timeLeft: number;
    isValid: boolean;
}

export function TokenDisplay({ token, progress, timeLeft, isValid }: Props) {
    const t = useTranslations('generator.token');
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<number | null>(null);

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        };
    }, []);

    const handleCopy = async () => {
        if (!isValid) return;

        try {
            await navigator.clipboard.writeText(token);
        } catch {
            return;
        }

        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        setCopied(true);
        timerRef.current = window.setTimeout(() => {
            setCopied(false);
            timerRef.current = null;
        }, 1200);
    };

    const isUrgent = timeLeft < 5;
    const activeColorClass = isUrgent ? "text-warning" : "text-ink";
    const activeBgClass = isUrgent ? "bg-warning" : "bg-brand-strong";
    const firstHalf = token.slice(0, Math.ceil(token.length / 2));
    const secondHalf = token.slice(Math.ceil(token.length / 2));

    return (
        <div className="relative flex min-h-[168px] w-full flex-col justify-center p-4 pt-2 sm:min-h-[180px] sm:p-8 sm:pt-4">
            <button
                type="button"
                onClick={handleCopy}
                disabled={!isValid}
                aria-label={isValid ? t('copyWithValue', { token }) : t('enterKey')}
                title={isValid ? t('copyTitle') : undefined}
                className={clsx(
                    "focus-ring group relative h-[8.75rem] w-full select-none rounded-2xl text-left transition-all duration-200 sm:h-40",
                    isValid && "cursor-pointer active:scale-[0.985] active:brightness-95",
                    "bg-transparent"
                )}
            >
                <div className={clsx(
                    "relative isolate h-full w-full overflow-hidden rounded-2xl bg-muted-surface transition-colors [mask-image:linear-gradient(white,white)]",
                    isValid && "group-hover:bg-hover-surface"
                )}>

                    {isValid ? (
                        <>
                            <div
                                className="absolute left-0 top-0 z-0 h-1.5 w-full bg-transparent"
                                role="progressbar"
                                aria-label={t('validity')}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(progress)}
                            >
                                <div
                                    className={clsx("h-full rounded-tl-[14px] transition-all duration-1000 ease-linear", activeBgClass)}
                                    style={{ width: `${progress}%` }}
                                />
                            </div>

                            <div className="absolute inset-0 z-0 flex flex-col items-center justify-center px-3">
                                <div className={clsx(
                                    "flex max-w-full items-center justify-center gap-[clamp(0.45rem,2.5vw,1rem)] whitespace-nowrap font-mono text-[clamp(1.85rem,10vw,3rem)] font-bold leading-none tracking-[clamp(0.06em,1.2vw,0.15em)] tabular-nums transition-colors duration-300",
                                    activeColorClass,
                                )}>
                                    <span>{firstHalf}</span>
                                    <span>{secondHalf}</span>
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="absolute inset-0 z-0 flex flex-col items-center justify-center space-y-3 text-subtle-ink">
                            <KeyRound size={32} strokeWidth={1.5} className="opacity-50" />
                            <div className="text-sm font-medium text-muted-ink">{t('empty')}</div>
                        </div>
                    )}

                    <div className={clsx(
                        "absolute inset-0 z-10 flex flex-col items-center justify-center bg-muted-surface transition-all duration-200",
                        copied ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
                    )} aria-live="polite">
                        <div className="flex flex-col items-center gap-3 animate-in zoom-in-50 duration-300">
                            <Check size={44} className="text-success" strokeWidth={3} />
                            <span className="text-xs font-extrabold uppercase tracking-[0.22em] text-ink">{t('copied')}</span>
                        </div>
                    </div>
                </div>
            </button>
        </div>
    );
}
