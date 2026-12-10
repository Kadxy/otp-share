import { NextResponse } from 'next/server';
import type { Digits } from '@/components/TOTPCard/types';
import {
    base64ToUint8Array,
    bytesPerCode,
    encodeCodesToBcd,
    MAX_SHARE_REQUEST_BYTES,
    validateBcdBytes,
} from '@/lib/share-codes';
import {
    createShare,
    getExpirySeconds,
    parseExpiresIn,
    ShareStoreTimeoutError,
} from '@/lib/share-store';

export const runtime = 'nodejs';
export const maxDuration = 10;

const ALLOWED_PERIODS = new Set([15, 30, 60]);
const ALLOWED_DIGITS = new Set([6, 8]);
const CODE_PATTERN = /^\d{6}(?:\d{2})?$/;
const NO_STORE_HEADERS = {
    'Cache-Control': 'private, no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Surrogate-Control': 'no-store',
};

class RequestTooLargeError extends Error {}

async function readJsonBody(request: Request): Promise<unknown> {
    if (!request.body) {
        throw new SyntaxError('Missing request body');
    }

    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        totalBytes += value.byteLength;

        if (totalBytes > MAX_SHARE_REQUEST_BYTES) {
            await reader.cancel();
            throw new RequestTooLargeError('Request too large');
        }

        chunks.push(value);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return JSON.parse(new TextDecoder().decode(bytes));
}

function parseCodesPayload(
    body: Record<string, unknown>,
    maxCodes: number,
): { bcdCodes: Uint8Array; digits: Digits } | null {
    const rawB64 = body.codesB64;

    if (rawB64 !== undefined) {
        const rawDigits = body.digits ?? 6;
        if (
            typeof rawB64 !== 'string'
            || typeof rawDigits !== 'number'
            || !Number.isInteger(rawDigits)
            || !ALLOWED_DIGITS.has(rawDigits)
        ) {
            return null;
        }

        const digits = rawDigits as Digits;
        const bcdCodes = base64ToUint8Array(rawB64);
        if (!bcdCodes || !validateBcdBytes(bcdCodes, digits)) {
            return null;
        }

        const count = bcdCodes.byteLength / bytesPerCode(digits);
        if (count === 0 || count > maxCodes) {
            return null;
        }

        return { bcdCodes, digits };
    }

    const codes = body.codes;
    if (
        !Array.isArray(codes)
        || codes.length === 0
        || codes.length > maxCodes
        || !codes.every((code) => typeof code === 'string' && CODE_PATTERN.test(code))
    ) {
        return null;
    }

    const firstLength = codes[0].length;
    if (!ALLOWED_DIGITS.has(firstLength) || !codes.every((code) => code.length === firstLength)) {
        return null;
    }

    const digits = firstLength as Digits;
    return {
        bcdCodes: encodeCodesToBcd(codes, digits),
        digits,
    };
}

export async function POST(request: Request) {
    const contentLength = Number(request.headers.get('content-length') ?? 0);

    if (contentLength > MAX_SHARE_REQUEST_BYTES) {
        return NextResponse.json(
            { error: 'REQUEST_TOO_LARGE' },
            { status: 413, headers: NO_STORE_HEADERS },
        );
    }

    let body: Record<string, unknown>;

    try {
        const parsedBody = await readJsonBody(request);

        if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
            throw new Error('Invalid JSON body');
        }

        body = parsedBody as Record<string, unknown>;
    } catch (error) {
        if (error instanceof RequestTooLargeError) {
            return NextResponse.json(
                { error: 'REQUEST_TOO_LARGE' },
                { status: 413, headers: NO_STORE_HEADERS },
            );
        }

        return NextResponse.json(
            { error: 'INVALID_JSON_BODY' },
            { status: 400, headers: NO_STORE_HEADERS },
        );
    }

    try {
        const expiresIn = parseExpiresIn(body.expiresIn ?? '24h');
        const period = body.period ?? 30;
        const startTime = body.startTime;
        const burnAfterReading = body.burnAfterReading ?? true;
        const rawAllowRevoke = body.allowRevoke ?? false;

        if (!expiresIn) {
            return NextResponse.json(
                { error: 'INVALID_EXPIRATION' },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        if (
            typeof period !== 'number'
            || !Number.isInteger(period)
            || !ALLOWED_PERIODS.has(period)
        ) {
            return NextResponse.json(
                { error: 'INVALID_PERIOD' },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        if (
            typeof startTime !== 'number'
            || !Number.isSafeInteger(startTime)
            || startTime <= 0
        ) {
            return NextResponse.json(
                { error: 'INVALID_START_TIME' },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        if (typeof burnAfterReading !== 'boolean' || typeof rawAllowRevoke !== 'boolean') {
            return NextResponse.json(
                { error: 'INVALID_RESTRICTION' },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        const allowRevoke = burnAfterReading ? false : rawAllowRevoke;

        const maxCodes = Math.ceil(getExpirySeconds(expiresIn) / period);
        const parsedCodes = parseCodesPayload(body, maxCodes);

        if (!parsedCodes) {
            return NextResponse.json(
                { error: 'INVALID_CODES' },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        let id: string;

        try {
            id = await createShare({
                bcdCodes: parsedCodes.bcdCodes,
                digits: parsedCodes.digits,
                period,
                firstCodeTimestamp: startTime,
                burnAfterReading,
                allowRevoke,
                expiresIn,
            });
        } catch (error) {
            console.error('Create share storage error:', error);

            if (error instanceof ShareStoreTimeoutError) {
                return NextResponse.json(
                    { error: 'SHARE_SERVICE_TIMEOUT' },
                    { status: 504, headers: NO_STORE_HEADERS },
                );
            }

            return NextResponse.json(
                { error: 'SHARE_SERVICE_UNAVAILABLE' },
                { status: 503, headers: NO_STORE_HEADERS },
            );
        }

        return NextResponse.json({ id }, { headers: NO_STORE_HEADERS });
    } catch (error) {
        console.error('Create link error:', error);
        return NextResponse.json(
            { error: 'INTERNAL_SERVER_ERROR' },
            { status: 500, headers: NO_STORE_HEADERS },
        );
    }
}
