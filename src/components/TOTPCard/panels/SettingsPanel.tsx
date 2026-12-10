import clsx from 'clsx';
import { useTranslations } from '@/i18n/provider';
import {
    ALLOWED_ALGOS,
    ALLOWED_DIGITS,
    ALLOWED_PERIODS,
    TOTPParams
} from '../types';

interface SettingsPanelProps {
    params: TOTPParams;
    setParams: (params: TOTPParams) => void;
}

export function SettingsPanel({ params, setParams }: SettingsPanelProps) {
    const t = useTranslations('settings');

    return (
        <div className="flex w-full flex-col justify-center space-y-3 animate-in fade-in zoom-in-95 duration-200">

            <fieldset className="space-y-1.5">
                <legend className="ml-1 text-xs font-semibold text-muted-ink">
                    {t('algorithm')}
                </legend>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted-surface p-1">
                    {ALLOWED_ALGOS.map((algo) => (
                        <button
                            key={algo}
                            type="button"
                            aria-pressed={params.algorithm === algo}
                            onClick={() => setParams({ ...params, algorithm: algo })}
                            className={clsx(
                                "focus-ring min-h-11 rounded-lg text-xs font-bold transition-colors sm:min-h-10",
                                params.algorithm === algo
                                    ? "bg-raised text-ink"
                                    : "text-muted-ink hover:bg-hover-surface hover:text-ink"
                            )}
                        >
                            {algo}
                        </button>
                    ))}
                </div>
            </fieldset>

            <fieldset className="space-y-1.5">
                <legend className="ml-1 text-xs font-semibold text-muted-ink">
                    {t('digits')}
                </legend>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted-surface p-1">
                    {ALLOWED_DIGITS.map((d) => (
                        <button
                            key={d}
                            type="button"
                            aria-pressed={params.digits === d}
                            onClick={() => setParams({ ...params, digits: d })}
                            className={clsx(
                                "focus-ring min-h-11 rounded-lg text-xs font-bold transition-colors sm:min-h-10",
                                params.digits === d
                                    ? "bg-raised text-ink"
                                    : "text-muted-ink hover:bg-hover-surface hover:text-ink"
                            )}
                        >
                            {t('digitsValue', { digits: d })}
                        </button>
                    ))}
                </div>
            </fieldset>

            <fieldset className="space-y-1.5">
                <legend className="ml-1 text-xs font-semibold text-muted-ink">
                    {t('period')}
                </legend>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted-surface p-1">
                    {ALLOWED_PERIODS.map((p) => (
                        <button
                            key={p}
                            type="button"
                            aria-pressed={params.period === p}
                            onClick={() => setParams({ ...params, period: p })}
                            className={clsx(
                                "focus-ring min-h-11 rounded-lg text-xs font-bold transition-colors sm:min-h-10",
                                params.period === p
                                    ? "bg-raised text-ink"
                                    : "text-muted-ink hover:bg-hover-surface hover:text-ink"
                            )}
                        >
                            {t('periodSeconds', { period: p })}
                        </button>
                    ))}
                </div>
            </fieldset>
        </div>
    );
}
