import {
    ALLOWED_ALGOS,
    ALLOWED_DIGITS,
    ALLOWED_PERIODS,
    Algorithm,
    Digits,
    Period,
    TOTPParams,
} from '@/components/TOTPCard/types';

const DEFAULT_PARAMS: TOTPParams = {
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
};

const ALGORITHM_CODES: Record<Algorithm, string> = {
    SHA1: '1',
    SHA256: '256',
    SHA512: '512',
};

const CODE_ALGORITHMS = Object.fromEntries(
    Object.entries(ALGORITHM_CODES).map(([algorithm, code]) => [code, algorithm]),
) as Record<string, Algorithm>;

export interface PublicShareState {
    secret: string;
    params: TOTPParams;
}

export function normalizeSecret(secret: string): string {
    return secret.replace(/\s/g, '').toUpperCase();
}

export function encodePublicShareFragment(secret: string, params: TOTPParams): string {
    const cleanSecret = normalizeSecret(secret);

    if (!cleanSecret) return '';

    if (
        params.algorithm === DEFAULT_PARAMS.algorithm
        && params.digits === DEFAULT_PARAMS.digits
        && params.period === DEFAULT_PARAMS.period
    ) {
        return cleanSecret;
    }

    return [
        cleanSecret,
        ALGORITHM_CODES[params.algorithm],
        params.digits,
        params.period,
    ].join('.');
}

export function decodePublicShareFragment(hash: string): PublicShareState | null {
    const fragment = hash.replace(/^#/, '');
    if (!fragment) return null;

    let decoded: string;

    try {
        decoded = decodeURIComponent(fragment);
    } catch {
        return null;
    }

    const [secretPart, algorithmCode, digitsPart, periodPart, ...extra] = decoded.split('.');
    const secret = normalizeSecret(secretPart ?? '');

    if (extra.length > 0 || !/^[A-Z2-7]+$/.test(secret)) return null;

    if (!algorithmCode && !digitsPart && !periodPart) {
        return { secret, params: DEFAULT_PARAMS };
    }

    const algorithm = CODE_ALGORITHMS[algorithmCode];
    const digits = Number(digitsPart);
    const period = Number(periodPart);

    if (
        !ALLOWED_ALGOS.includes(algorithm)
        || !ALLOWED_DIGITS.includes(digits as Digits)
        || !ALLOWED_PERIODS.includes(period as Period)
    ) {
        return null;
    }

    return {
        secret,
        params: {
            algorithm,
            digits: digits as Digits,
            period: period as Period,
        },
    };
}

export function readLegacyPublicShare(search: string): PublicShareState | null {
    const searchParams = new URLSearchParams(search);
    const secret = normalizeSecret(searchParams.get('secret') ?? '');

    if (!secret) return null;

    const algorithmCandidate = searchParams.get('algorithm')?.toUpperCase();
    const digitsCandidate = Number(searchParams.get('digits') ?? DEFAULT_PARAMS.digits);
    const periodCandidate = Number(searchParams.get('period') ?? DEFAULT_PARAMS.period);

    return {
        secret,
        params: {
            algorithm: ALLOWED_ALGOS.includes(algorithmCandidate as Algorithm)
                ? algorithmCandidate as Algorithm
                : DEFAULT_PARAMS.algorithm,
            digits: ALLOWED_DIGITS.includes(digitsCandidate as Digits)
                ? digitsCandidate as Digits
                : DEFAULT_PARAMS.digits,
            period: ALLOWED_PERIODS.includes(periodCandidate as Period)
                ? periodCandidate as Period
                : DEFAULT_PARAMS.period,
        },
    };
}

export function buildPublicShareUrl(
    origin: string,
    secret: string,
    params: TOTPParams,
): string {
    const fragment = encodePublicShareFragment(secret, params);
    const compactOrigin = origin.replace(/\/+$/, '');
    return fragment ? `${compactOrigin}#${fragment}` : compactOrigin;
}
