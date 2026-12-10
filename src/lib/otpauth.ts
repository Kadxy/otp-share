import {
    ALLOWED_ALGOS,
    ALLOWED_DIGITS,
    ALLOWED_PERIODS,
    type Algorithm,
    type Digits,
    type Period,
    type TOTPParams,
} from '@/components/TOTPCard/types.ts';

const DEFAULT_PARAMS: TOTPParams = {
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
};

const ALLOWED_BASE32_REMAINDERS = new Set([0, 2, 4, 5, 7]);

export type OtpAuthErrorCode =
    | 'hotp_unsupported'
    | 'invalid_uri'
    | 'missing_secret'
    | 'invalid_secret'
    | 'unsupported_algorithm'
    | 'unsupported_digits'
    | 'unsupported_period';

export type ParseOtpAuthResult =
    | { kind: 'not_otpauth' }
    | {
        kind: 'ok';
        secret: string;
        params: TOTPParams;
    }
    | {
        kind: 'error';
        code: OtpAuthErrorCode;
    };

function normalizeBase32Secret(raw: string): string | null {
    const cleaned = raw.replace(/\s/g, '').toUpperCase();
    const match = /^([A-Z2-7]+)(=*)$/.exec(cleaned);
    if (!match) return null;

    const [, secret, padding] = match;
    const remainder = secret.length % 8;
    const expectedPadding = remainder === 0 ? 0 : 8 - remainder;

    if (!ALLOWED_BASE32_REMAINDERS.has(remainder)) return null;
    if (padding.length > 0 && padding.length !== expectedPadding) return null;

    return secret;
}

export function isOtpAuthCandidate(rawInput: string): boolean {
    return /^otpauth:\/\//i.test(rawInput.trim());
}

export function parseOtpAuthUri(rawInput: string): ParseOtpAuthResult {
    const trimmed = rawInput.trim();
    if (!/^otpauth:\/\//i.test(trimmed)) {
        return { kind: 'not_otpauth' };
    }

    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        return { kind: 'error', code: 'invalid_uri' };
    }

    const type = url.hostname.toLowerCase();
    if (type === 'hotp') {
        return { kind: 'error', code: 'hotp_unsupported' };
    }

    if (type !== 'totp') {
        return { kind: 'error', code: 'invalid_uri' };
    }

    const rawSecret = url.searchParams.get('secret');
    if (rawSecret === null || rawSecret.trim() === '') {
        return { kind: 'error', code: 'missing_secret' };
    }

    const secret = normalizeBase32Secret(rawSecret);
    if (!secret) {
        return { kind: 'error', code: 'invalid_secret' };
    }

    const rawAlgorithm = url.searchParams.get('algorithm');
    let algorithm: Algorithm = DEFAULT_PARAMS.algorithm;
    if (rawAlgorithm !== null && rawAlgorithm.trim() !== '') {
        const normalizedAlgo = rawAlgorithm.trim().toUpperCase().replace(/^SHA-/, 'SHA');
        if (!ALLOWED_ALGOS.includes(normalizedAlgo as Algorithm)) {
            return { kind: 'error', code: 'unsupported_algorithm' };
        }
        algorithm = normalizedAlgo as Algorithm;
    }

    const rawDigits = url.searchParams.get('digits');
    let digits: Digits = DEFAULT_PARAMS.digits;
    if (rawDigits !== null && rawDigits.trim() !== '') {
        const parsedDigits = Number(rawDigits.trim());
        if (!Number.isInteger(parsedDigits) || !ALLOWED_DIGITS.includes(parsedDigits as Digits)) {
            return { kind: 'error', code: 'unsupported_digits' };
        }
        digits = parsedDigits as Digits;
    }

    const rawPeriod = url.searchParams.get('period');
    let period: Period = DEFAULT_PARAMS.period;
    if (rawPeriod !== null && rawPeriod.trim() !== '') {
        const parsedPeriod = Number(rawPeriod.trim());
        if (!Number.isInteger(parsedPeriod) || !ALLOWED_PERIODS.includes(parsedPeriod as Period)) {
            return { kind: 'error', code: 'unsupported_period' };
        }
        period = parsedPeriod as Period;
    }

    return {
        kind: 'ok',
        secret,
        params: { algorithm, digits, period },
    };
}
