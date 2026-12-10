import { ClipboardPaste } from 'lucide-react';
import { useTranslations } from '@/i18n/provider';

interface Props {
    secret: string;
    setSecret: (s: string) => void;
    isError: boolean;
    errorMessage?: string | null;
}

export function InputSection({
    secret,
    setSecret,
    isError,
    errorMessage,
}: Props) {
    const t = useTranslations('generator.input');

    const handlePaste = async () => {
        try {
            const clipboardText = await navigator.clipboard.readText();
            if (clipboardText) setSecret(clipboardText.trim());
        } catch {
            // Clipboard read permission is browser-controlled; manual paste remains available.
        }
    };

    return (
        <div className="px-4 pb-2 pt-4 sm:px-8 sm:pt-7">
            <label htmlFor="setup-key" className="sr-only">{t('label')}</label>
            <div className="relative group">
                <input
                    id="setup-key"
                    name="otp-secret-query"
                    type="search"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder={t('placeholder')}
                    aria-invalid={isError}
                    aria-describedby={isError && errorMessage ? 'setup-key-error' : undefined}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="characters"
                    enterKeyHint="done"
                    spellCheck={false}
                    data-1p-ignore="true"
                    data-lpignore="true"
                    data-bwignore="true"
                    className="otp-secret-input min-h-14 w-full rounded-2xl border border-transparent bg-muted-surface py-3.5 pl-4 pr-16 font-mono text-base text-ink outline-none transition-colors duration-150 focus:bg-hover-surface placeholder:font-sans placeholder:font-medium placeholder:text-subtle-ink sm:text-lg"
                />
                <button
                    type="button"
                    onClick={handlePaste}
                    aria-label={t('paste')}
                    className="focus-ring absolute right-1.5 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-xl text-muted-ink transition-colors hover:bg-hover-surface hover:text-ink"
                >
                    <ClipboardPaste size={18} />
                </button>
            </div>
            {isError && errorMessage ? (
                <p id="setup-key-error" className="mt-1.5 px-1 text-[11px] font-medium text-muted-ink">
                    {errorMessage}
                </p>
            ) : null}
        </div>
    );
}
