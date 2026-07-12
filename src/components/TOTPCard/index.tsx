"use client";

import React, { useState, useEffect } from 'react';
import { useTOTP } from '@/hooks/useTOTP';
import { TOTPParams } from './types';
import { InputSection } from './InputSection';
import { TokenDisplay } from './TokenDisplay';
import { ActionBar, PanelType } from './ActionBar';
import { Overlay } from './panels/Overlay';
import { SharePanel } from './panels/SharePanel';
import { QRPanel } from './panels/QRPanel';
import { SettingsPanel } from './panels/SettingsPanel';
import {
    decodePublicShareFragment,
    encodePublicShareFragment,
    readLegacyPublicShare,
} from '@/lib/share-url';

export default function TOTPCard() {
    const [secret, setSecret] = useState('');
    const [activePanel, setActivePanel] = useState<PanelType>('none');
    const [params, setParams] = useState<TOTPParams>({ period: 30, digits: 6, algorithm: 'SHA1' });

    useEffect(() => {
        const applyIncomingShare = () => {
            const fragmentShare = decodePublicShareFragment(window.location.hash);
            const legacyShare = fragmentShare ? null : readLegacyPublicShare(window.location.search);
            const incomingShare = fragmentShare ?? legacyShare;

            if (!incomingShare) return;

            // Initialize the client-only OTP state from the incoming share URL.
            setSecret(incomingShare.secret);
            setParams(incomingShare.params);

            if (legacyShare) {
                const fragment = encodePublicShareFragment(legacyShare.secret, legacyShare.params);
                window.history.replaceState(null, '', `${window.location.pathname}#${fragment}`);
            }

            window.requestAnimationFrame(() => {
                if (document.activeElement instanceof HTMLElement) {
                    document.activeElement.blur();
                }
            });
        };

        applyIncomingShare();
        window.addEventListener('hashchange', applyIncomingShare);
        return () => window.removeEventListener('hashchange', applyIncomingShare);
    }, []);

    const { token, timeLeft, progress, isValid } = useTOTP(secret, params);

    const isError = secret.length > 0 && !/^[A-Z2-7\s]+$/i.test(secret);
    const canGenerate = isValid && !isError;

    const otpURI = `otpauth://totp/OTPShare?secret=${secret.replace(/\s/g, '')}&issuer=OTPShare&algorithm=${params.algorithm}&digits=${params.digits}&period=${params.period}`;

    return (
        <div className="relative w-full max-w-[27rem]">
            <div className="app-card relative isolate overflow-hidden rounded-3xl bg-surface sm:rounded-[2rem]">

                <InputSection secret={secret} setSecret={setSecret} isError={isError} />

                <TokenDisplay
                    token={token}
                    progress={progress}
                    timeLeft={timeLeft}
                    isValid={canGenerate}
                />

                {canGenerate && (
                    <ActionBar activePanel={activePanel} onToggle={setActivePanel} />
                )}

            </div>

            <Overlay
                isOpen={activePanel !== 'none'}
                onClose={() => setActivePanel('none')}
            >
                {activePanel === 'qr' && (
                    <QRPanel uri={otpURI} />
                )}

                {activePanel === 'settings' && (
                    <SettingsPanel params={params} setParams={setParams} />
                )}

                {activePanel === 'share' && (
                    <SharePanel secret={secret} params={params} />
                )}
            </Overlay>
        </div>
    );
}
