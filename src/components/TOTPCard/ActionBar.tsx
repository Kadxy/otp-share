import { Settings2, QrCode, Share2 } from 'lucide-react';
import clsx from 'clsx';
import { useTranslations } from '@/i18n/provider';

export type PanelType = 'none' | 'qr' | 'settings' | 'share';

interface Props {
    activePanel: PanelType;
    onToggle: (panel: PanelType) => void;
}

export function ActionBar({ activePanel, onToggle }: Props) {
    const t = useTranslations('generator.actions');

    const btnClass = (isActive: boolean) => clsx(
        "group flex min-h-[68px] flex-col items-center justify-center gap-1.5 transition-colors focus-visible:outline-none",
        isActive ? "bg-raised" : "hover:bg-hover-surface focus-visible:bg-hover-surface",
    );

    const iconClass = (isActive: boolean) => clsx(
        isActive ? "text-brand" : "text-muted-ink group-hover:text-ink"
    );

    const textClass = (isActive: boolean) => clsx(
        "text-[11px] font-semibold",
        isActive ? "text-brand" : "text-muted-ink"
    );

    const handleToggle = (panel: PanelType) => {
        // Toggle behavior: if clicking the active panel, close it
        onToggle(activePanel === panel ? 'none' : panel);
    };

    return (
        <div className="grid h-[68px] grid-cols-3 bg-muted-surface" id="totp-actions">
            <button type="button" onClick={() => handleToggle('settings')} className={btnClass(activePanel === 'settings')} aria-expanded={activePanel === 'settings'} aria-pressed={activePanel === 'settings'} aria-controls="totp-panel">
                <Settings2 size={20} className={iconClass(activePanel === 'settings')} />
                <span className={textClass(activePanel === 'settings')}>{t('settings')}</span>
            </button>

            <button type="button" onClick={() => handleToggle('qr')} className={btnClass(activePanel === 'qr')} aria-expanded={activePanel === 'qr'} aria-pressed={activePanel === 'qr'} aria-controls="totp-panel">
                <QrCode size={20} className={iconClass(activePanel === 'qr')} />
                <span className={textClass(activePanel === 'qr')}>{t('qrCode')}</span>
            </button>

            <button type="button" onClick={() => handleToggle('share')} className={btnClass(activePanel === 'share')} aria-expanded={activePanel === 'share'} aria-pressed={activePanel === 'share'} aria-controls="totp-panel">
                <Share2 size={20} className={iconClass(activePanel === 'share')} />
                <span className={textClass(activePanel === 'share')}>{t('share')}</span>
            </button>
        </div>
    );
}
