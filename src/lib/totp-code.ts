import { authenticator } from 'otplib';
import type { Algorithm, TOTPParams } from '@/components/TOTPCard/types';

const OTPLIB_ALGORITHMS: Record<Algorithm, 'sha1' | 'sha256' | 'sha512'> = {
    SHA1: 'sha1',
    SHA256: 'sha256',
    SHA512: 'sha512',
};

export interface CurrentTOTPCode {
    code: string;
    algorithm: Algorithm;
    digits: number;
    period: number;
    remainingSeconds: number;
    validFrom: string;
    validUntil: string;
}

export function generateCurrentTOTPCode(
    secret: string,
    params: TOTPParams,
    now = Date.now(),
): CurrentTOTPCode {
    const generator = authenticator.clone({
        step: params.period,
        digits: params.digits,
        // otplib models these values as a string enum, while the public API uses
        // the conventional uppercase algorithm names.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        algorithm: OTPLIB_ALGORITHMS[params.algorithm] as any,
        epoch: now,
    });
    const nowSeconds = Math.floor(now / 1000);
    const validFromSeconds = Math.floor(nowSeconds / params.period) * params.period;
    const validUntilSeconds = validFromSeconds + params.period;

    return {
        code: generator.generate(secret),
        algorithm: params.algorithm,
        digits: params.digits,
        period: params.period,
        remainingSeconds: validUntilSeconds - nowSeconds,
        validFrom: new Date(validFromSeconds * 1000).toISOString(),
        validUntil: new Date(validUntilSeconds * 1000).toISOString(),
    };
}
