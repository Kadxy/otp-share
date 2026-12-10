import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { prefersPlainText } from '@/lib/http-format';

const SHARE_ID_PATTERN = /^[0-9A-Za-z]{7}$/;

export function proxy(request: NextRequest) {
    const id = request.nextUrl.pathname.slice('/s/'.length);

    if (!SHARE_ID_PATTERN.test(id)) {
        return NextResponse.next();
    }

    if (request.method === 'DELETE') {
        const target = new URL(`/api/share/${id}`, request.url);
        target.search = request.nextUrl.search;
        return NextResponse.rewrite(target);
    }

    if (request.method !== 'GET') {
        return NextResponse.next();
    }

    const explicitFormat = request.nextUrl.searchParams.get('format');
    if (explicitFormat !== null) {
        const target = new URL(`/api/share/${id}`, request.url);
        target.search = request.nextUrl.search;
        return NextResponse.rewrite(target);
    }

    if (prefersPlainText(request.headers.get('accept'), 'text/html')) {
        const target = new URL(`/api/share/${id}`, request.url);
        target.searchParams.set('format', 'text');
        return NextResponse.rewrite(target);
    }

    return NextResponse.next();
}

export const config = {
    matcher: '/s/:id',
};
