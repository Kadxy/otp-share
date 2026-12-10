import { useState, useEffect } from 'react';
import type { TOTPParams } from '@/components/TOTPCard/types';
import { generateCurrentTOTPCode } from '@/lib/fast-totp';

const DEFAULT_OPTIONS: TOTPParams = {
    period: 30,
    digits: 6,
    algorithm: 'SHA1',
};

const ALLOWED_BASE32_REMAINDERS = new Set([0, 2, 4, 5, 7]);

export function useTOTP(secret: string, options: TOTPParams = DEFAULT_OPTIONS) {
    const { period, digits, algorithm } = options;
    const [token, setToken] = useState<string>('------');
    const [timeLeft, setTimeLeft] = useState<number>(0);
    const [progress, setProgress] = useState<number>(0);
    const [isValid, setIsValid] = useState<boolean>(false);

    useEffect(() => {
        const cleanSecret = secret.replace(/\s/g, '').toUpperCase();

        if (
            cleanSecret.length < 2
            || !/^[A-Z2-7]+$/.test(cleanSecret)
            || !ALLOWED_BASE32_REMAINDERS.has(cleanSecret.length % 8)
        ) {
            setIsValid(false);
            setToken('------');
            setProgress(0);
            setTimeLeft(0);
            return;
        }

        const params: TOTPParams = { period, digits, algorithm };
        const update = () => {
            try {
                const now = Date.now();
                const res = generateCurrentTOTPCode(cleanSecret, params, now);
                setToken(res.code);
                setIsValid(true);
                setTimeLeft(res.remainingSeconds);
                setProgress((res.remainingSeconds / period) * 100);
            } catch {
                setIsValid(false);
            }
        };

        update();
        const interval = window.setInterval(update, 100);
        return () => window.clearInterval(interval);
    }, [secret, period, digits, algorithm]);

    return { token, timeLeft, progress, isValid };
}
