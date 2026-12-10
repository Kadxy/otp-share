import { useState, useEffect } from 'react';
import type { TOTPParams } from '@/components/TOTPCard/types';
import { generateCurrentTOTPCode } from '@/lib/fast-totp';

const DEFAULT_OPTIONS: TOTPParams = {
    period: 30,
    digits: 6,
    algorithm: 'SHA1',
};

export function useTOTP(secret: string, options: TOTPParams = DEFAULT_OPTIONS) {
    const [token, setToken] = useState<string>('------');
    const [timeLeft, setTimeLeft] = useState<number>(0);
    const [progress, setProgress] = useState<number>(0);
    const [isValid, setIsValid] = useState<boolean>(false);

    useEffect(() => {
        const cleanSecret = secret.replace(/\s/g, '').toUpperCase();

        if (!cleanSecret || !/^[A-Z2-7]+$/.test(cleanSecret)) {
            setIsValid(false);
            setToken('------');
            setProgress(0);
            setTimeLeft(0);
            return;
        }

        const update = () => {
            try {
                const now = Date.now();
                const res = generateCurrentTOTPCode(cleanSecret, options, now);
                setToken(res.code);
                setIsValid(true);
                setTimeLeft(res.remainingSeconds);
                setProgress((res.remainingSeconds / options.period) * 100);
            } catch {
                setIsValid(false);
            }
        };

        update();
        const interval = window.setInterval(update, 100);
        return () => window.clearInterval(interval);
    }, [secret, options.period, options.digits, options.algorithm, options]);

    return { token, timeLeft, progress, isValid };
}
