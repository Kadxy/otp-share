import { QRCodeSVG } from 'qrcode.react';
import { ShieldCheck } from 'lucide-react';
import { useTranslations } from '@/i18n/provider';

export function QRPanel({ uri }: { uri: string }) {
    const t = useTranslations('qr');

    return (
        <div className="flex w-full flex-col items-center animate-in fade-in zoom-in-95 duration-200">

            <div className="rounded-2xl bg-white p-2.5 shadow-lg shadow-black/10">
                <QRCodeSVG
                    value={uri}
                    size={128}
                    level="M"
                    marginSize={1}
                    bgColor="#ffffff"
                    fgColor="#111827"
                    title={t('scanDescription')}
                    className="rounded-lg"
                />
            </div>

            <div className="mt-3 flex w-full max-w-[13rem] flex-col gap-2">

                <div className="text-center text-[10px] font-bold uppercase tracking-widest text-subtle-ink">
                    {t('separator')}
                </div>

                <a
                    href={uri}
                    className="group flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-muted-surface px-4 text-decoration-none transition-colors hover:bg-brand-soft focus-visible:outline-none focus-visible:bg-brand-soft"
                    title={t('openTitle')}
                >
                    <ShieldCheck size={16} className="text-muted-ink transition-colors group-hover:text-brand" />
                    <span className="text-sm font-semibold text-soft-ink transition-colors group-hover:text-brand">
                        {t('openAuthenticator')}
                    </span>
                </a>
            </div>
        </div>
    );
}
