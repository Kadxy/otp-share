import { NextResponse } from 'next/server';
import { consumeShare } from '@/lib/share-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
    'Cache-Control': 'private, no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Surrogate-Control': 'no-store',
};

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    const { id } = await params;

    if (!/^[0-9A-Za-z]{7}$/.test(id)) {
        return NextResponse.json({
            error: 'SHARE_NOT_FOUND',
            errorType: 'not_found',
        }, { status: 404, headers: NO_STORE_HEADERS });
    }

    try {
        const result = await consumeShare(id);

        switch (result.status) {
            case 'ok':
                return NextResponse.json(result.data, { headers: NO_STORE_HEADERS });
            case 'burned':
                return NextResponse.json({
                    error: 'SHARE_BURNED',
                    errorType: 'burned',
                }, { status: 410, headers: NO_STORE_HEADERS });
            case 'out_of_sync':
                return NextResponse.json({
                    error: 'SHARE_EXPIRED',
                    errorType: 'expired',
                }, { status: 400, headers: NO_STORE_HEADERS });
            case 'not_found':
                return NextResponse.json({
                    error: 'SHARE_NOT_FOUND',
                    errorType: 'not_found',
                }, { status: 404, headers: NO_STORE_HEADERS });
        }
    } catch (error) {
        console.error('Get link error:', error);
        return NextResponse.json(
            { error: 'INTERNAL_SERVER_ERROR', errorType: 'server' },
            { status: 500, headers: NO_STORE_HEADERS },
        );
    }
}
