import { NextResponse } from 'next/server';
import { readResponseFormat, type ResponseFormat } from '@/lib/http-format';
import { consumeShare, revokeShare } from '@/lib/share-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SHARE_ID_PATTERN = /^[0-9A-Za-z]{7}$/;
const NO_STORE_HEADERS = {
    'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
    'CDN-Cache-Control': 'no-store',
    'Surrogate-Control': 'no-store',
    'Vary': 'Accept',
    'X-Content-Type-Options': 'nosniff',
};

function errorResponse(
    error: string,
    errorType: string,
    status: number,
    format: ResponseFormat,
) {
    if (format === 'text') {
        return new Response(`${error}\n`, {
            status,
            headers: {
                ...NO_STORE_HEADERS,
                'Content-Type': 'text/plain; charset=utf-8',
            },
        });
    }

    return NextResponse.json(
        { error, errorType },
        { status, headers: NO_STORE_HEADERS },
    );
}

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    const { searchParams } = new URL(request.url);
    const format = readResponseFormat(request, searchParams.get('format'));

    if (!format) {
        return errorResponse('INVALID_FORMAT', 'invalid', 400, 'json');
    }

    const { id } = await params;

    if (!SHARE_ID_PATTERN.test(id)) {
        return errorResponse('SHARE_NOT_FOUND', 'not_found', 404, format);
    }

    try {
        const result = await consumeShare(id);

        switch (result.status) {
            case 'ok': {
                const { data } = result;
                if (format === 'text') {
                    const body = data.burnAfterReading
                        ? `${data.codes.join('\n')}\n`
                        : `${data.code}\n`;
                    return new Response(body, {
                        headers: {
                            ...NO_STORE_HEADERS,
                            'Content-Type': 'text/plain; charset=utf-8',
                            'X-OTP-Remaining-Seconds': String(data.remainingSeconds),
                            'X-OTP-Valid-From': data.validFrom,
                            'X-OTP-Valid-Until': data.validUntil,
                            'X-OTP-Period': String(data.period),
                            'X-OTP-Count': String(data.burnAfterReading ? data.codes.length : 1),
                            'X-OTP-Burn-After-Reading': String(data.burnAfterReading),
                            'X-OTP-Allow-Revoke': String(data.allowRevoke),
                            'X-OTP-Expires-At': data.expiresAt,
                        },
                    });
                }

                return NextResponse.json(data, { headers: NO_STORE_HEADERS });
            }
            case 'burned':
                return errorResponse('SHARE_BURNED', 'burned', 410, format);
            case 'revoked':
                return errorResponse('SHARE_REVOKED', 'revoked', 410, format);
            case 'out_of_sync':
                return errorResponse('SHARE_EXPIRED', 'expired', 400, format);
            case 'not_found':
                return errorResponse('SHARE_NOT_FOUND', 'not_found', 404, format);
        }
    } catch (error) {
        console.error('Get link error:', error);
        return errorResponse('INTERNAL_SERVER_ERROR', 'server', 500, format);
    }
}

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    const { searchParams } = new URL(request.url);
    const format = readResponseFormat(request, searchParams.get('format'));

    if (!format) {
        return errorResponse('INVALID_FORMAT', 'invalid', 400, 'json');
    }

    const { id } = await params;

    if (!SHARE_ID_PATTERN.test(id)) {
        return errorResponse('SHARE_NOT_FOUND', 'not_found', 404, format);
    }

    try {
        const result = await revokeShare(id);

        switch (result.status) {
            case 'revoked':
                if (format === 'text') {
                    return new Response('REVOKED\n', {
                        headers: {
                            ...NO_STORE_HEADERS,
                            'Content-Type': 'text/plain; charset=utf-8',
                        },
                    });
                }
                return NextResponse.json({ revoked: true }, { headers: NO_STORE_HEADERS });
            case 'already_revoked':
                return errorResponse('SHARE_REVOKED', 'revoked', 410, format);
            case 'burned':
                return errorResponse('SHARE_BURNED', 'burned', 410, format);
            case 'revoke_disabled':
                return errorResponse('SHARE_REVOKE_DISABLED', 'revoke_disabled', 403, format);
            case 'not_found':
                return errorResponse('SHARE_NOT_FOUND', 'not_found', 404, format);
        }
    } catch (error) {
        console.error('Revoke link error:', error);
        return errorResponse('INTERNAL_SERVER_ERROR', 'server', 500, format);
    }
}
