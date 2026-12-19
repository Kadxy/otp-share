import {
    ALLOWED_ALGOS,
    ALLOWED_DIGITS,
    ALLOWED_PERIODS,
    type Algorithm,
    type Digits,
    type Period,
} from '../src/components/TOTPCard/types.ts';
import {
    isAppLocale,
    LOCALE_COOKIE_NAME,
    resolveAcceptLanguage,
    type AppLocale,
} from '../src/i18n/config.ts';
import { generateCurrentTOTPCode } from '../src/lib/fast-totp.ts';
import { prefersPlainText, readResponseFormat, type ResponseFormat } from '../src/lib/http-format.ts';
import {
    base64ToUint8Array,
    bytesPerCode,
    encodeCodesToBcd,
    MAX_SHARE_REQUEST_BYTES,
    validateBcdBytes,
} from '../src/lib/share-codes.ts';
import {
    createDefaultShareStore,
    getExpirySeconds,
    parseExpiresIn,
    ShareStoreTimeoutError,
    type ShareStoreBackend,
} from './share-store.ts';
import enMessages from '../messages/en.json' with { type: 'json' };
import zhMessages from '../messages/zh-CN.json' with { type: 'json' };

const SHARE_ID_PATTERN = /^[0-9A-Za-z]{7}$/;
const ALLOWED_PERIOD_SET = new Set<number>([15, 30, 60]);
const ALLOWED_DIGITS_SET = new Set<number>([6, 8]);
const CODE_PATTERN = /^\d{6}(?:\d{2})?$/;
const MAX_SECRET_LENGTH = 1024;
const ALLOWED_BASE32_REMAINDERS = new Set([0, 2, 4, 5, 7]);

const NO_STORE_HEADERS: Record<string, string> = {
    'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
    'CDN-Cache-Control': 'no-store',
    'Surrogate-Control': 'no-store',
    'Vary': 'Accept',
    'X-Content-Type-Options': 'nosniff',
};

const CONTENT_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.png': 'image/png',
    '.json': 'application/json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
};

const METADATA_BY_LOCALE: Record<AppLocale, typeof enMessages.metadata> = {
    en: enMessages.metadata,
    'zh-CN': zhMessages.metadata,
};

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...NO_STORE_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
            ...extraHeaders,
        },
    });
}

function textResponse(body: string, status = 200, extraHeaders?: Record<string, string>): Response {
    return new Response(body, {
        status,
        headers: {
            ...NO_STORE_HEADERS,
            'Content-Type': 'text/plain; charset=utf-8',
            ...extraHeaders,
        },
    });
}

function formatErrorResponse(
    error: string,
    status: number,
    format: ResponseFormat,
    errorType?: string,
): Response {
    if (format === 'text') {
        return textResponse(`${error}\n`, status);
    }
    return jsonResponse(errorType ? { error, errorType } : { error }, status);
}

function normalizeDirectSecret(value: string): string | null {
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
            try {
                await reader.cancel();
            } catch {
                // Ignore client stream cancellation failures; still report 413.
            }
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
            || !ALLOWED_DIGITS_SET.has(rawDigits)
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
    if (!ALLOWED_DIGITS_SET.has(firstLength) || !codes.every((code) => code.length === firstLength)) {
        return null;
    }

    const digits = firstLength as Digits;
    return {
        bcdCodes: encodeCodesToBcd(codes, digits),
        digits,
    };
}

function handleGetCode(request: Request, url: URL): Response {
    const format = readResponseFormat(request, url.searchParams.get('format'));
    if (!format) {
        return formatErrorResponse('INVALID_FORMAT', 400, 'json');
    }

    const rawSecret = url.searchParams.get('secret') ?? url.searchParams.get('token');
    if (rawSecret === null) {
        return formatErrorResponse('MISSING_SECRET', 400, format);
    }

    const secret = normalizeDirectSecret(rawSecret);
    if (!secret) {
        return formatErrorResponse('INVALID_SECRET', 400, format);
    }

    const algorithmValue = url.searchParams.get('algorithm')?.toUpperCase() ?? 'SHA1';
    const digitsValue = url.searchParams.has('digits') ? Number(url.searchParams.get('digits')) : 6;
    const periodValue = url.searchParams.has('period') ? Number(url.searchParams.get('period')) : 30;

    if (!ALLOWED_ALGOS.includes(algorithmValue as Algorithm)) {
        return formatErrorResponse('INVALID_ALGORITHM', 400, format);
    }
    if (!ALLOWED_DIGITS.includes(digitsValue as Digits)) {
        return formatErrorResponse('INVALID_DIGITS', 400, format);
    }
    if (!ALLOWED_PERIODS.includes(periodValue as Period)) {
        return formatErrorResponse('INVALID_PERIOD', 400, format);
    }

    try {
        const result = generateCurrentTOTPCode(secret, {
            algorithm: algorithmValue as Algorithm,
            digits: digitsValue as Digits,
            period: periodValue as Period,
        });

        if (format === 'text') {
            return textResponse(`${result.code}\n`, 200, {
                'X-OTP-Remaining-Seconds': String(result.remainingSeconds),
                'X-OTP-Valid-Until': result.validUntil,
            });
        }

        return jsonResponse(result, 200);
    } catch (error) {
        console.error('TOTP code generation failed:', error);
        return formatErrorResponse('INTERNAL_SERVER_ERROR', 500, format);
    }
}

async function handleCreateShare(request: Request, store: ShareStoreBackend): Promise<Response> {
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > MAX_SHARE_REQUEST_BYTES) {
        return jsonResponse({ error: 'REQUEST_TOO_LARGE' }, 413);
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
            return jsonResponse({ error: 'REQUEST_TOO_LARGE' }, 413);
        }
        return jsonResponse({ error: 'INVALID_JSON_BODY' }, 400);
    }

    try {
        const expiresIn = parseExpiresIn(body.expiresIn ?? '24h');
        const period = body.period ?? 30;
        const startTime = body.startTime;
        const burnAfterReading = body.burnAfterReading ?? true;
        const rawAllowRevoke = body.allowRevoke ?? false;

        if (!expiresIn) return jsonResponse({ error: 'INVALID_EXPIRATION' }, 400);
        if (typeof period !== 'number' || !Number.isInteger(period) || !ALLOWED_PERIOD_SET.has(period)) {
            return jsonResponse({ error: 'INVALID_PERIOD' }, 400);
        }
        if (typeof startTime !== 'number' || !Number.isSafeInteger(startTime) || startTime <= 0) {
            return jsonResponse({ error: 'INVALID_START_TIME' }, 400);
        }
        if (typeof burnAfterReading !== 'boolean' || typeof rawAllowRevoke !== 'boolean') {
            return jsonResponse({ error: 'INVALID_RESTRICTION' }, 400);
        }

        const allowRevoke = burnAfterReading ? false : rawAllowRevoke;
        const maxCodes = Math.ceil(getExpirySeconds(expiresIn) / period);
        const parsedCodes = parseCodesPayload(body, maxCodes);
        if (!parsedCodes) {
            return jsonResponse({ error: 'INVALID_CODES' }, 400);
        }

        try {
            const id = await store.createShare({
                bcdCodes: parsedCodes.bcdCodes,
                digits: parsedCodes.digits,
                period,
                firstCodeTimestamp: startTime,
                burnAfterReading,
                allowRevoke,
                expiresIn,
            });
            return jsonResponse({ id }, 200);
        } catch (error) {
            console.error('Create share storage error:', error);
            if (error instanceof ShareStoreTimeoutError) {
                return jsonResponse({ error: 'SHARE_SERVICE_TIMEOUT' }, 504);
            }
            return jsonResponse({ error: 'SHARE_SERVICE_UNAVAILABLE' }, 503);
        }
    } catch (error) {
        console.error('Create link error:', error);
        return jsonResponse({ error: 'INTERNAL_SERVER_ERROR' }, 500);
    }
}

async function handleGetShare(
    request: Request,
    url: URL,
    id: string,
    store: ShareStoreBackend,
    forcedFormat?: ResponseFormat,
): Promise<Response> {
    const format = forcedFormat ?? readResponseFormat(request, url.searchParams.get('format'));
    if (!format) {
        return formatErrorResponse('INVALID_FORMAT', 400, 'json', 'invalid');
    }

    if (!SHARE_ID_PATTERN.test(id)) {
        return formatErrorResponse('SHARE_NOT_FOUND', 404, format, 'not_found');
    }

    try {
        const result = await store.consumeShare(id);
        switch (result.status) {
            case 'ok': {
                const { data } = result;
                if (format === 'text') {
                    const body = data.burnAfterReading
                        ? `${data.codes.join('\n')}\n`
                        : `${data.code}\n`;
                    return textResponse(body, 200, {
                        'X-OTP-Remaining-Seconds': String(data.remainingSeconds),
                        'X-OTP-Valid-From': data.validFrom,
                        'X-OTP-Valid-Until': data.validUntil,
                        'X-OTP-Period': String(data.period),
                        'X-OTP-Count': String(data.burnAfterReading ? data.codes.length : 1),
                        'X-OTP-Burn-After-Reading': String(data.burnAfterReading),
                        'X-OTP-Allow-Revoke': String(data.allowRevoke),
                        'X-OTP-Expires-At': data.expiresAt,
                    });
                }
                return jsonResponse(data, 200);
            }
            case 'burned':
                return formatErrorResponse('SHARE_BURNED', 410, format, 'burned');
            case 'revoked':
                return formatErrorResponse('SHARE_REVOKED', 410, format, 'revoked');
            case 'out_of_sync':
                return formatErrorResponse('SHARE_EXPIRED', 400, format, 'expired');
            case 'not_found':
                return formatErrorResponse('SHARE_NOT_FOUND', 404, format, 'not_found');
        }
    } catch (error) {
        console.error('Get link error:', error);
        return formatErrorResponse('INTERNAL_SERVER_ERROR', 500, format, 'server');
    }
}

async function handleDeleteShare(
    request: Request,
    url: URL,
    id: string,
    store: ShareStoreBackend,
): Promise<Response> {
    const format = readResponseFormat(request, url.searchParams.get('format'));
    if (!format) {
        return formatErrorResponse('INVALID_FORMAT', 400, 'json', 'invalid');
    }

    if (!SHARE_ID_PATTERN.test(id)) {
        return formatErrorResponse('SHARE_NOT_FOUND', 404, format, 'not_found');
    }

    try {
        const result = await store.revokeShare(id);
        switch (result.status) {
            case 'revoked':
                return format === 'text'
                    ? textResponse('REVOKED\n', 200)
                    : jsonResponse({ revoked: true }, 200);
            case 'already_revoked':
                return formatErrorResponse('SHARE_REVOKED', 410, format, 'revoked');
            case 'burned':
                return formatErrorResponse('SHARE_BURNED', 410, format, 'burned');
            case 'revoke_disabled':
                return formatErrorResponse('SHARE_REVOKE_DISABLED', 403, format, 'revoke_disabled');
            case 'not_found':
                return formatErrorResponse('SHARE_NOT_FOUND', 404, format, 'not_found');
        }
    } catch (error) {
        console.error('Revoke link error:', error);
        return formatErrorResponse('INTERNAL_SERVER_ERROR', 500, format, 'server');
    }
}

function parseCookies(header: string | null): Record<string, string> {
    const out: Record<string, string> = {};
    if (!header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (key) out[key] = val;
    }
    return out;
}

function escapeHtml(text: string): string {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function getContentType(pathname: string): string {
    const dot = pathname.lastIndexOf('.');
    const ext = dot >= 0 ? pathname.slice(dot).toLowerCase() : '';
    return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

function methodNotAllowed(allow: string): Response {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: allow });
}

function relativeRedirect(location: string, status: 302 | 308 = 302): Response {
    return new Response(null, {
        status,
        headers: {
            Location: location,
            'Cache-Control': 'private, no-store, max-age=0',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

function resolveRequestOrigin(request: Request, url: URL): string {
    const forwardedProto = request.headers.get('x-forwarded-proto')
        ?.split(',')[0]
        ?.trim()
        .toLowerCase();
    const protocol = forwardedProto === 'http' || forwardedProto === 'https'
        ? `${forwardedProto}:`
        : url.protocol;
    return `${protocol}//${url.host}`;
}

function buildRobotsTxt(origin: string): string {
    return [
        'User-agent: *',
        'Content-Signal: ai-train=no, search=yes, ai-input=yes',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /s/',
        'Disallow: /view',
        '',
        'User-agent: OAI-SearchBot',
        'User-agent: Claude-SearchBot',
        'User-agent: PerplexityBot',
        'User-agent: Amzn-SearchBot',
        'User-agent: DuckAssistBot',
        'User-agent: Meta-WebIndexer',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /s/',
        'Disallow: /view',
        '',
        'User-agent: GPTBot',
        'User-agent: ClaudeBot',
        'User-agent: Claude-Web',
        'User-agent: Google-Extended',
        'User-agent: Applebot-Extended',
        'User-agent: CCBot',
        'User-agent: Bytespider',
        'User-agent: Amazonbot',
        'Disallow: /',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
    ].join('\n');
}

function buildSitemapXml(origin: string): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        '  <url>',
        `    <loc>${origin}/</loc>`,
        '  </url>',
        '</urlset>',
        '',
    ].join('\n');
}

function ensureTrailingSlash(url: URL): URL {
    return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

export interface AppOptions {
    store?: ShareStoreBackend;
    distRoot?: URL;
}

export function createAppHandler(options: AppOptions = {}) {
    const store = options.store ?? createDefaultShareStore();
    const distRoot = ensureTrailingSlash(options.distRoot ?? new URL('../dist/', import.meta.url));
    const textEncoder = new TextEncoder();
    let cachedIndexHtml: string | null = null;

    async function loadIndexHtml(): Promise<string> {
        if (cachedIndexHtml !== null) return cachedIndexHtml;
        const bytes = await Deno.readFile(new URL('index.html', distRoot));
        cachedIndexHtml = new TextDecoder().decode(bytes);
        return cachedIndexHtml;
    }

    async function serveHtmlPage(
        request: Request,
        shareId: string | null,
        isHead = false,
    ): Promise<Response> {
        let template: string;
        try {
            template = await loadIndexHtml();
        } catch {
            return textResponse('Frontend not built. Run `deno task build` first.\n', 503);
        }

        const cookies = parseCookies(request.headers.get('cookie'));
        const savedLocale = cookies[LOCALE_COOKIE_NAME];
        const locale: AppLocale = isAppLocale(savedLocale)
            ? savedLocale
            : resolveAcceptLanguage(request.headers.get('accept-language'));
        const savedTheme = cookies['otp-share-theme'];
        const initialTheme = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : null;
        const themeColor = initialTheme === 'dark' ? '#090b12' : '#f7f8fc';
        const htmlAttrs = initialTheme
            ? ` data-ssr-locale="${locale}" data-theme="${initialTheme}" style="color-scheme: ${initialTheme}; background-color: ${themeColor};"`
            : ` data-ssr-locale="${locale}"`;

        const meta = METADATA_BY_LOCALE[locale];
        const isShareRoute = shareId !== null;
        const isValidShareId = shareId !== null && SHARE_ID_PATTERN.test(shareId);
        const title = isShareRoute ? meta.secureShareTitle : meta.title;
        const description = isShareRoute ? meta.secureShareDescription : meta.description;
        const extraHead = isShareRoute
            ? '<meta name="robots" content="noindex, nofollow" />'
            : '';
        const noscript = isValidShareId
            ? `<noscript><div style="max-width:32rem;margin:0 auto;padding:0 1rem 2rem;font-size:12px;color:#667085;"><p>Plain-text / JSON API: fetch plain text via <code>GET /api/share/${escapeHtml(shareId)}?format=text</code> (or send <code>Accept: text/plain</code> to <code>/s/${escapeHtml(shareId)}</code>), or JSON via <code>GET /api/share/${escapeHtml(shareId)}</code>.</p><p>One-time links are consumed on the first API read and return 10–12 upcoming codes (at least 3 minutes). If early revocation is enabled, send <code>DELETE /api/share/${escapeHtml(shareId)}</code> to revoke early.</p></div></noscript>`
            : '';

        let html = template
            .replace('<html lang="en">', () => `<html lang="${locale}"${htmlAttrs}>`)
            .replace('<title>OTP Share</title>', () => `<title>${escapeHtml(title)}</title>`)
            .replace(
                /<meta name="description" content="[^"]*"\s*\/?>/,
                () => `<meta name="description" content="${escapeHtml(description)}" />`,
            )
            .replace('<!--OTP_SHARE_HEAD-->', () => extraHead)
            .replace('<!--OTP_SHARE_NOSCRIPT-->', () => noscript);

        if (initialTheme) {
            html = html
                .replace(
                    /<meta id="theme-color" name="theme-color"[^>]*\/?>/,
                    () => `<meta id="theme-color" name="theme-color" content="${themeColor}" />`,
                )
                .replace(/\s*<meta id="theme-color-dark" name="theme-color"[^>]*\/?>/, () => '');
        }

        const encodedBytes = textEncoder.encode(html);
        return new Response(isHead ? null : encodedBytes, {
            status: 200,
            headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Length': String(encodedBytes.byteLength),
                'Cache-Control': 'private, no-store, max-age=0',
                'Vary': 'Accept, Accept-Language, Cookie',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    }

    async function serveStaticFile(pathname: string, isHead = false): Promise<Response | null> {
        let decodedPathname: string;
        try {
            decodedPathname = decodeURIComponent(pathname);
        } catch {
            return null;
        }

        if (decodedPathname.includes('\0') || decodedPathname.includes('\\')) {
            return null;
        }

        const stripped = decodedPathname.replace(/^\/+/, '');
        if (!stripped) return null;

        const segments = stripped.split('/');
        if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
            return null;
        }

        const cleanPath = segments.join('/');
        if (cleanPath === 'index.html') {
            return null;
        }

        const encodedRelPath = segments.map((seg) => encodeURIComponent(seg)).join('/');

        try {
            const fileUrl = new URL(encodedRelPath, distRoot);
            if (!fileUrl.href.startsWith(distRoot.href)) return null;

            const stat = await Deno.stat(fileUrl);
            if (!stat.isFile) return null;

            const isImmutableAsset = segments[0] === 'assets';
            const headers: Record<string, string> = {
                'Content-Type': getContentType(cleanPath),
                'Content-Length': String(stat.size),
                'Cache-Control': isImmutableAsset
                    ? 'public, max-age=31536000, immutable'
                    : 'public, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
            };

            if (isHead) {
                return new Response(null, { status: 200, headers });
            }

            const bytes = await Deno.readFile(fileUrl);
            headers['Content-Length'] = String(bytes.byteLength);
            return new Response(bytes, { status: 200, headers });
        } catch {
            return null;
        }
    }

    const shareApiPattern = new URLPattern({ pathname: '/api/share/:id' });
    const sharePagePattern = new URLPattern({ pathname: '/s/:id' });
    const sharePageTrailingSlashPattern = new URLPattern({ pathname: '/s/:id/' });
    const legacyViewPattern = new URLPattern({ pathname: '/view/:id' });

    return async function handleRequest(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const { pathname } = url;
        const { method } = request;
        const isHead = method === 'HEAD';

        // 1. Direct TOTP code API
        if (pathname === '/api/code') {
            if (method !== 'GET') return methodNotAllowed('GET');
            return handleGetCode(request, url);
        }

        // 2. Create temporary share API
        if (pathname === '/api/share') {
            if (method !== 'POST') return methodNotAllowed('POST');
            return await handleCreateShare(request, store);
        }

        // 3. Read / revoke temporary share API
        const shareApiMatch = shareApiPattern.exec(url);
        if (shareApiMatch) {
            const id = shareApiMatch.pathname.groups.id ?? '';
            if (method === 'GET') return await handleGetShare(request, url, id, store);
            if (method === 'DELETE') return await handleDeleteShare(request, url, id, store);
            return methodNotAllowed('GET, DELETE');
        }

        // 4a. Normalize single trailing slash on /s/:id/
        const shareTrailingMatch = sharePageTrailingSlashPattern.exec(url);
        if (shareTrailingMatch) {
            const id = shareTrailingMatch.pathname.groups.id ?? '';
            if (SHARE_ID_PATTERN.test(id)) {
                return relativeRedirect(`/s/${id}${url.search}`, 308);
            }
        }

        // 4b. Temporary share page & content negotiation (/s/:id)
        const sharePageMatch = sharePagePattern.exec(url);
        if (sharePageMatch) {
            const id = sharePageMatch.pathname.groups.id ?? '';
            if (SHARE_ID_PATTERN.test(id)) {
                if (method === 'DELETE') {
                    return await handleDeleteShare(request, url, id, store);
                }
                if (isHead) {
                    return await serveHtmlPage(request, id, true);
                }
                if (method === 'GET') {
                    const explicitFormat = url.searchParams.get('format');
                    if (explicitFormat !== null) {
                        return await handleGetShare(request, url, id, store);
                    }
                    if (prefersPlainText(request.headers.get('accept'), 'text/html')) {
                        return await handleGetShare(request, url, id, store, 'text');
                    }
                    return await serveHtmlPage(request, id, false);
                }
                return methodNotAllowed('GET, HEAD, DELETE');
            }
            if (method === 'GET' || isHead) {
                return await serveHtmlPage(request, id, isHead);
            }
            return textResponse('Not Found\n', 404);
        }

        // 5. Legacy /view redirects (relative Location to preserve reverse-proxy HTTPS)
        if (pathname === '/view' || pathname === '/view/') {
            if (method !== 'GET' && !isHead) return methodNotAllowed('GET, HEAD');
            return relativeRedirect('/', 302);
        }
        const legacyMatch = legacyViewPattern.exec(url);
        if (legacyMatch) {
            if (method !== 'GET' && !isHead) return methodNotAllowed('GET, HEAD');
            const id = legacyMatch.pathname.groups.id ?? '';
            return relativeRedirect(SHARE_ID_PATTERN.test(id) ? `/s/${id}` : '/', 302);
        }

        // 6. Home page
        if (pathname === '/' && (method === 'GET' || isHead)) {
            return await serveHtmlPage(request, null, isHead);
        }

        // 6b. robots.txt and sitemap.xml
        if (pathname === '/robots.txt') {
            if (method !== 'GET' && !isHead) return methodNotAllowed('GET, HEAD');
            const body = textEncoder.encode(buildRobotsTxt(resolveRequestOrigin(request, url)));
            return new Response(isHead ? null : body, {
                status: 200,
                headers: {
                    'Content-Type': 'text/plain; charset=utf-8',
                    'Content-Length': String(body.byteLength),
                    'Cache-Control': 'public, max-age=3600',
                    'Vary': 'Host, X-Forwarded-Proto',
                    'X-Content-Type-Options': 'nosniff',
                },
            });
        }

        if (pathname === '/sitemap.xml') {
            if (method !== 'GET' && !isHead) return methodNotAllowed('GET, HEAD');
            const body = textEncoder.encode(buildSitemapXml(resolveRequestOrigin(request, url)));
            return new Response(isHead ? null : body, {
                status: 200,
                headers: {
                    'Content-Type': 'application/xml; charset=utf-8',
                    'Content-Length': String(body.byteLength),
                    'Cache-Control': 'public, max-age=3600',
                    'Vary': 'Host, X-Forwarded-Proto',
                    'X-Content-Type-Options': 'nosniff',
                },
            });
        }

        // 7. Static assets from dist/
        if (method === 'GET' || isHead) {
            const asset = await serveStaticFile(pathname, isHead);
            if (asset) return asset;
        }

        return textResponse('Not Found\n', 404);
    };
}

function resolvePort(): number {
    const raw = Deno.env.get('PORT')?.trim();
    if (!raw) return 3000;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        throw new Error(`Invalid PORT environment variable: ${raw}`);
    }
    return parsed;
}

function resolveHostname(): string {
    return Deno.env.get('HOSTNAME')?.trim() || '0.0.0.0';
}

if (import.meta.main) {
    const port = resolvePort();
    const hostname = resolveHostname();
    const store = createDefaultShareStore();
    const handler = createAppHandler({ store });

    const server = Deno.serve(
        {
            port,
            hostname,
            onListen({ hostname: boundHost, port: boundPort }) {
                console.log(
                    `OTP Share (Deno) listening on http://${boundHost}:${boundPort} [store=${store.kind}]`,
                );
            },
        },
        handler,
    );

    let shuttingDown = false;
    const shutdown = () => {
        if (shuttingDown) return;
        shuttingDown = true;
        void server.shutdown().finally(() => {
            void store.close?.();
        });
    };

    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        try {
            Deno.addSignalListener(signal, shutdown);
        } catch {
            // Signal not supported on current platform (e.g. SIGTERM on Windows).
        }
    }
}
