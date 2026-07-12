import { NextResponse } from 'next/server';
import {
    ALLOWED_ALGOS,
    ALLOWED_DIGITS,
    ALLOWED_PERIODS,
    Algorithm,
    Digits,
    Period,
    TOTPParams,
} from '@/components/TOTPCard/types';
import { generateCurrentTOTPCode } from '@/lib/totp-code';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_PARAMS: TOTPParams = {
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
};
const MAX_SECRET_LENGTH = 1024;
const ALLOWED_BASE32_REMAINDERS = new Set([0, 2, 4, 5, 7]);
const NO_STORE_HEADERS = {
    'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
    'CDN-Cache-Control': 'no-store',
    'Surrogate-Control': 'no-store',
    'Vary': 'Accept',
    'X-Content-Type-Options': 'nosniff',
};

type ResponseFormat = 'json' | 'text';

function errorResponse(error: string, status: number, format: ResponseFormat) {
    if (format === 'text') {
        return new Response(`${error}\n`, {
            status,
            headers: {
                ...NO_STORE_HEADERS,
                'Content-Type': 'text/plain; charset=utf-8',
            },
        });
    }

    return NextResponse.json({ error }, { status, headers: NO_STORE_HEADERS });
}

function readFormat(request: Request, value: string | null): ResponseFormat | null {
    if (value !== null) {
        const normalized = value.toLowerCase();
        return normalized === 'json' || normalized === 'text' ? normalized : null;
    }

    const accept = request.headers.get('accept')?.toLowerCase() ?? '';

    for (const range of accept.split(',')) {
        const [mediaType, ...parameters] = range.split(';').map((part) => part.trim());

        if (mediaType !== 'text/plain') continue;

        const qualityValue = parameters
            .find((parameter) => parameter.startsWith('q='))
            ?.slice(2);
        const quality = qualityValue === undefined ? 1 : Number(qualityValue);

        if (Number.isFinite(quality) && quality > 0) return 'text';
    }

    return 'json';
}

function normalizeSecret(value: string): string | null {
    if (value.length > MAX_SECRET_LENGTH) return null;

    const encodedSecret = value.replace(/\s/g, '').toUpperCase();
    const match = /^([A-Z2-7]+)(=*)$/.exec(encodedSecret);

    if (!match) return null;

    const [, secret, padding] = match;
    const remainder = secret.length % 8;
    const expectedPadding = remainder === 0 ? 0 : 8 - remainder;

    if (!ALLOWED_BASE32_REMAINDERS.has(remainder)) return null;

    if (padding.length > 0 && padding.length !== expectedPadding) return null;

    return secret;
}

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const explicitFormat = searchParams.get('format');
    const format = readFormat(request, explicitFormat);

    if (!format) {
        return errorResponse('INVALID_FORMAT', 400, 'json');
    }

    const rawSecret = searchParams.get('secret') ?? searchParams.get('token');

    if (rawSecret === null) {
        return errorResponse('MISSING_SECRET', 400, format);
    }

    const secret = normalizeSecret(rawSecret);

    if (!secret) {
        return errorResponse('INVALID_SECRET', 400, format);
    }

    const algorithmValue = searchParams.get('algorithm')?.toUpperCase()
        ?? DEFAULT_PARAMS.algorithm;
    const digitsValue = searchParams.has('digits')
        ? Number(searchParams.get('digits'))
        : DEFAULT_PARAMS.digits;
    const periodValue = searchParams.has('period')
        ? Number(searchParams.get('period'))
        : DEFAULT_PARAMS.period;

    if (!ALLOWED_ALGOS.includes(algorithmValue as Algorithm)) {
        return errorResponse('INVALID_ALGORITHM', 400, format);
    }

    if (!ALLOWED_DIGITS.includes(digitsValue as Digits)) {
        return errorResponse('INVALID_DIGITS', 400, format);
    }

    if (!ALLOWED_PERIODS.includes(periodValue as Period)) {
        return errorResponse('INVALID_PERIOD', 400, format);
    }

    try {
        const result = generateCurrentTOTPCode(secret, {
            algorithm: algorithmValue as Algorithm,
            digits: digitsValue as Digits,
            period: periodValue as Period,
        });

        if (format === 'text') {
            return new Response(`${result.code}\n`, {
                headers: {
                    ...NO_STORE_HEADERS,
                    'Content-Type': 'text/plain; charset=utf-8',
                    'X-OTP-Remaining-Seconds': String(result.remainingSeconds),
                    'X-OTP-Valid-Until': result.validUntil,
                },
            });
        }

        return NextResponse.json(result, { headers: NO_STORE_HEADERS });
    } catch (error) {
        console.error('TOTP code generation failed:', error);
        return errorResponse('INTERNAL_SERVER_ERROR', 500, format);
    }
}
