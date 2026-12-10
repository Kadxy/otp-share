"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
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
import { isOtpAuthCandidate, parseOtpAuthUri } from '@/lib/otpauth';

export default function TOTPCard() {
    const tInput = useTranslations('generator.input');
    const [rawInput, setRawInput] = useState('');
    const [activePanel, setActivePanel] = useState<PanelType>('none');
    const [params, setParams] = useState<TOTPParams>({ period: 30, digits: 6, algorithm: 'SHA1' });

    useEffect(() => {
        const applyIncomingShare = () => {
            const fragmentShare = decodePublicShareFragment(window.location.hash);
            const legacyShare = fragmentShare ? null : readLegacyPublicShare(window.location.search);
            const incomingShare = fragmentShare ?? legacyShare;

            if (!incomingShare) return;

            // Initialize the client-only OTP state from the incoming share URL.
            setRawInput(incomingShare.secret);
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

    const parsedOtpAuth = useMemo(
        () => (isOtpAuthCandidate(rawInput) ? parseOtpAuthUri(rawInput) : null),
        [rawInput],
    );

    const handleSecretInput = (nextValue: string) => {
        setRawInput(nextValue);

        if (isOtpAuthCandidate(nextValue)) {
            const parsed = parseOtpAuthUri(nextValue);
            if (parsed.kind === 'ok') {
                setParams(parsed.params);
            }
        }
    };

    const resolvedSecret = parsedOtpAuth
        ? (parsedOtpAuth.kind === 'ok' ? parsedOtpAuth.secret : '')
        : rawInput;

    const { token, timeLeft, progress, isValid } = useTOTP(resolvedSecret, params);

    const isOtpAuthError = parsedOtpAuth?.kind === 'error';
    const isFormatError = !parsedOtpAuth && rawInput.length > 0 && !/^[A-Z2-7\s]+$/i.test(rawInput);
    const isError = isOtpAuthError || isFormatError;
    const errorMessage = parsedOtpAuth?.kind === 'error'
        ? tInput(`otpauthErrors.${parsedOtpAuth.code}`)
        : isFormatError
            ? tInput('invalidFormat')
            : null;
    const canGenerate = isValid && !isError;

    const otpURI = `otpauth://totp/OTPShare?secret=${resolvedSecret.replace(/\s/g, '')}&issuer=OTPShare&algorithm=${params.algorithm}&digits=${params.digits}&period=${params.period}`;

    return (
        <div className="relative w-full max-w-[27rem]">
            <div className="app-card relative isolate overflow-hidden rounded-3xl bg-surface sm:rounded-[2rem]">

                <InputSection
                    secret={rawInput}
                    setSecret={handleSecretInput}
                    isError={isError}
                    errorMessage={errorMessage}
                />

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
                    <SharePanel secret={resolvedSecret} params={params} />
                )}
            </Overlay>
        </div>
    );
}
