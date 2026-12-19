import { createAppHandler } from './main.ts';
import { createMemoryShareStore } from './share-store.ts';
import { calculateCodesBcd, generateCurrentTOTPCode } from '../src/lib/fast-totp.ts';
import { prefersPlainText } from '../src/lib/http-format.ts';
import { parseOtpAuthUri } from '../src/lib/otpauth.ts';
import { encodeCodesToBcd, uint8ArrayToBase64 } from '../src/lib/share-codes.ts';

function assert(cond: unknown, msg = 'Assertion failed'): asserts cond {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEquals<T>(actual: T, expected: T, msg?: string): void {
    if (actual !== expected) {
        throw new Error(`${msg ?? 'Values differ'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
}

const TEST_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta id="theme-color" name="theme-color" content="#f7f8fc" media="(prefers-color-scheme: light)" />
    <meta id="theme-color-dark" name="theme-color" content="#090b12" media="(prefers-color-scheme: dark)" />
    <title>OTP Share</title>
    <meta name="description" content="Default description" />
    <!--OTP_SHARE_HEAD-->
  </head>
  <body>
    <div id="root"></div>
    <!--OTP_SHARE_NOSCRIPT-->
  </body>
</html>`;

async function createTestDistFixture() {
    const tmpDir = await Deno.makeTempDir({ prefix: 'otp-share-test-' });
    const distDir = `${tmpDir}/dist`;
    await Deno.mkdir(`${distDir}/assets`, { recursive: true });
    await Deno.writeTextFile(`${tmpDir}/secret.txt`, 'TOP_SECRET_OUTSIDE_DIST');
    await Deno.writeTextFile(`${distDir}/index.html`, TEST_INDEX_HTML);
    await Deno.writeTextFile(`${distDir}/icon.svg`, '<svg></svg>');
    await Deno.writeTextFile(`${distDir}/assets/app.js`, 'console.log("ok");');
    return {
        tmpDir,
        distRoot: new URL(`file://${distDir}/`),
        cleanup: () => Deno.remove(tmpDir, { recursive: true }),
    };
}

Deno.test('RFC 6238 TOTP vectors (SHA1, SHA256, SHA512)', () => {
    // Official RFC 6238 Appendix B test vectors at T = 59s (counter = 1)
    const sha1Secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
    const sha256Secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA'; // 32 bytes
    const sha512Secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA'; // 64 bytes

    assertEquals(
        generateCurrentTOTPCode(sha1Secret, { algorithm: 'SHA1', digits: 8, period: 30 }, 59_000).code,
        '94287082',
        'RFC 6238 SHA1 @ 59s',
    );
    assertEquals(
        generateCurrentTOTPCode(sha256Secret, { algorithm: 'SHA256', digits: 8, period: 30 }, 59_000).code,
        '46119246',
        'RFC 6238 SHA256 @ 59s',
    );
    assertEquals(
        generateCurrentTOTPCode(sha512Secret, { algorithm: 'SHA512', digits: 8, period: 30 }, 59_000).code,
        '90693936',
        'RFC 6238 SHA512 @ 59s',
    );
});

Deno.test('Accept content negotiation precedence', () => {
    assertEquals(prefersPlainText('text/plain', 'text/html'), true);
    assertEquals(prefersPlainText('text/html, text/plain;q=0.5', 'text/html'), false);
    assertEquals(prefersPlainText('text/html, text/plain, */*', 'text/html'), false);
    assertEquals(prefersPlainText('*/*', 'text/html'), false);
    assertEquals(prefersPlainText('application/json, text/plain, */*', 'application/json'), false);
    assertEquals(prefersPlainText('text/plain; q = 0', 'application/json'), false);
    assertEquals(prefersPlainText('text/plain, application/json;q=0.5', 'application/json'), true);
});

Deno.test('otpauth:// parser extracts secret & params cleanly', () => {
    const ok = parseOtpAuthUri('otpauth://totp/eos:alice@gmail.com?algorithm=SHA256&digits=8&issuer=eos&period=60&secret=JBSWY3DPEHPK3PXP');
    assert(ok.kind === 'ok', 'expected ok');
    assertEquals(ok.secret, 'JBSWY3DPEHPK3PXP');
    assertEquals(ok.params.algorithm, 'SHA256');
    assertEquals(ok.params.digits, 8);
    assertEquals(ok.params.period, 60);

    const hotp = parseOtpAuthUri('otpauth://hotp/Test?secret=JBSWY3DPEHPK3PXP');
    assert(hotp.kind === 'error' && hotp.code === 'hotp_unsupported', 'HOTP should be rejected');

    const raw = parseOtpAuthUri('JBSWY3DPEHPK3PXP');
    assertEquals(raw.kind, 'not_otpauth');
});

Deno.test('HTTP handler end-to-end (code API, 7d share, burn, revoke, security)', async () => {
    const fixture = await createTestDistFixture();
    const store = createMemoryShareStore();

    try {
        const handler = createAppHandler({ store, distRoot: fixture.distRoot });
        const req = (path: string, init?: RequestInit) => handler(new Request(`http://localhost:3000${path}`, init));

        // 1. Direct /api/code (JSON, text, Axios Accept, 405 Allow)
        const codeText = await req('/api/code?secret=JBSWY3DPEHPK3PXP&format=text');
        assertEquals(codeText.status, 200);
        assert(/^\d{6}\n$/.test(await codeText.text()), 'expected 6-digit plain text code');

        const codeAxios = await req('/api/code?secret=JBSWY3DPEHPK3PXP', {
            headers: { Accept: 'application/json, text/plain, */*' },
        });
        assertEquals(codeAxios.status, 200);
        assert(codeAxios.headers.get('content-type')?.startsWith('application/json'), 'Axios should get JSON');

        const codePost = await req('/api/code', { method: 'POST' });
        assertEquals(codePost.status, 405);
        assertEquals(codePost.headers.get('allow'), 'GET');

        // 2. Extreme 7d / 15s / 8-digit BCD+Base64 upload (40,320 codes)
        const now15 = Math.floor(Date.now() / 1000);
        const start15 = Math.floor(now15 / 15) * 15;
        const bcd = calculateCodesBcd({
            secret: 'JBSWY3DPEHPK3PXP',
            period: 15,
            digits: 8,
            algorithm: 'SHA1',
            count: (7 * 24 * 3600) / 15,
            startTimestamp: start15,
        });
        const postRes = await req('/api/share', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                codesB64: uint8ArrayToBase64(bcd),
                digits: 8,
                period: 15,
                startTime: start15,
                expiresIn: '7d',
                burnAfterReading: false,
                allowRevoke: true,
            }),
        });
        assertEquals(postRes.status, 200);
        const { id } = await postRes.json() as { id: string };

        // On-demand read returns only 2 codes
        const getRes = await req(`/api/share/${id}`);
        assertEquals(getRes.status, 200);
        const data = await getRes.json() as { codes: string[]; digits: number; allowRevoke: boolean };
        assertEquals(data.codes.length, 2);
        assertEquals(data.digits, 8);
        assertEquals(data.allowRevoke, true);

        // /s/:id/ trailing slash redirects cleanly via relative 308
        const slashRes = await req(`/s/${id}/?format=text`);
        assertEquals(slashRes.status, 308);
        assertEquals(slashRes.headers.get('location'), `/s/${id}?format=text`);

        // /s/:id plain text negotiation
        const sText = await req(`/s/${id}`, { headers: { Accept: 'text/plain' } });
        assertEquals(sText.status, 200);
        assert(/^\d{8}\n$/.test(await sText.text()));

        // Revoke via DELETE /s/:id -> 410 SHARE_REVOKED
        assertEquals((await req(`/s/${id}`, { method: 'DELETE' })).status, 200);
        const afterRevoke = await req(`/api/share/${id}`);
        assertEquals(afterRevoke.status, 410);
        assertEquals((await afterRevoke.json()).error, 'SHARE_REVOKED');

        // 3. Oversized payload > 256 KiB -> 413
        const oversize = await req('/api/share', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: 'x'.repeat(256 * 1024 + 10),
        });
        assertEquals(oversize.status, 413);

        // 4. Burn-after-reading: crawler safe + returns 10 codes + burns on first API read
        const now30 = Math.floor(Date.now() / 1000);
        const start30 = Math.floor(now30 / 30) * 30;
        const burnPost = await req('/api/share', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                codes: Array.from({ length: 20 }, (_, i) => String(100000 + i)),
                period: 30,
                startTime: start30,
                expiresIn: '1h',
                burnAfterReading: true,
            }),
        });
        const { id: burnId } = await burnPost.json() as { id: string };

        // Crawler sending text/html + text/plain;q=0.5 gets HTML and does NOT burn!
        const htmlRes = await req(`/s/${burnId}`, {
            headers: { Accept: 'text/html, text/plain;q=0.5', Cookie: 'otp-share-locale=zh-CN; otp-share-theme=dark' },
        });
        assertEquals(htmlRes.status, 200);
        const html = await htmlRes.text();
        assert(html.includes('lang="zh-CN"'), 'SSR locale injection');
        assert(html.includes('data-ssr-locale="zh-CN"'), 'SSR locale marker');
        assert(html.includes('data-theme="dark"'), 'SSR theme injection');
        assert(!html.includes('id="theme-color-dark"'), 'single theme-color meta when cookie set');
        assert(html.includes('noindex, nofollow'), 'robots noindex on /s/:id');
        assert(html.includes(`/api/share/${burnId}?format=text`), 'noscript API guide');

        // Default home without theme cookie keeps both media-qualified theme-color tags
        const homeHtml = await (await req('/')).text();
        assert(homeHtml.includes('id="theme-color-dark"'), 'dark media theme-color preserved without cookie');

        // HEAD /s/:id (link unfurlers) returns 200 with empty body and must NOT burn!
        const headRes = await req(`/s/${burnId}`, { method: 'HEAD', headers: { Accept: 'text/plain' } });
        assertEquals(headRes.status, 200);
        assertEquals((await headRes.text()).length, 0, 'HEAD response must have empty body');
        assert(Number(headRes.headers.get('content-length')) > 0, 'HEAD must include Content-Length');

        // Revoke disabled on burn-after-reading -> 403
        assertEquals((await req(`/api/share/${burnId}`, { method: 'DELETE' })).status, 403);

        // Plain text read returns 10 lines & burns it
        const burnText = await req(`/s/${burnId}?format=text`);
        assertEquals(burnText.status, 200);
        const lines = (await burnText.text()).trim().split('\n');
        assertEquals(lines.length, 10);
        assertEquals((await req(`/api/share/${burnId}`)).status, 410);

        // 5. Security regressions: encoded path traversal, raw index.html, and template $' injection
        for (const badPath of [
            '/%2e%2e%2fsecret.txt',
            '/.%2e%2fsecret.txt',
            '/assets/.%2e%2f.%2e%2fsecret.txt',
            '/%2e%2e%5csecret.txt',
            '/index.html',
            '/assets/',
        ]) {
            const res = await req(badPath);
            assertEquals(res.status, 404, `Expected 404 for ${badPath}`);
        }

        // Valid static assets work on GET & HEAD
        const iconGet = await req('/icon.svg');
        assertEquals(iconGet.status, 200);
        assertEquals(await iconGet.text(), '<svg></svg>');
        const assetHead = await req('/assets/app.js', { method: 'HEAD' });
        assertEquals(assetHead.status, 200);
        assertEquals((await assetHead.text()).length, 0);
        assertEquals(assetHead.headers.get('cache-control'), 'public, max-age=31536000, immutable');

        // Path traversal in /s/:id and template $' replacement injection
        const trav = await req('/s/..%5Ccode?secret=JBSWY3DPEHPK3PXP&format=text');
        assert(!(/^\d{6}\n$/.test(await trav.text())), 'traversal must not reach /api/code');

        const dollarHtml = await (await req("/s/$'")).text();
        assert(!dollarHtml.includes('<noscript>'), 'invalid share ID must not render noscript guide');
        assertEquals(dollarHtml.split('</html>').length - 1, 1, 'must not duplicate </html> via $ replacement');

        // 6. Legacy /view/:id relative redirect (no Host header reflection) & 405
        const legacy = await handler(new Request(`http://evil.example/view/${burnId}`));
        assertEquals(legacy.status, 302);
        assertEquals(legacy.headers.get('location'), `/s/${burnId}`);

        const viewPost = await req('/view', { method: 'POST' });
        assertEquals(viewPost.status, 405);
        assertEquals(viewPost.headers.get('allow'), 'GET, HEAD');

        // 7. robots.txt and sitemap.xml (GET, HEAD, 405, X-Forwarded-Proto)
        const robotsRes = await handler(
            new Request('http://otp-share.example/robots.txt', {
                headers: { 'X-Forwarded-Proto': 'https, http' },
            }),
        );
        assertEquals(robotsRes.status, 200);
        assertEquals(robotsRes.headers.get('content-type'), 'text/plain; charset=utf-8');
        const robotsTxt = await robotsRes.text();
        assert(robotsTxt.includes('Content-Signal: ai-train=no, search=yes, ai-input=yes'));
        assert(robotsTxt.includes('User-agent: OAI-SearchBot'));
        assert(robotsTxt.includes('User-agent: GPTBot'));
        assert(robotsTxt.includes('Disallow: /s/'));
        assert(robotsTxt.includes('Disallow: /api/'));
        assert(robotsTxt.includes('Disallow: /view'));
        assert(robotsTxt.includes('Sitemap: https://otp-share.example/sitemap.xml'));

        const robotsHead = await req('/robots.txt', { method: 'HEAD' });
        assertEquals(robotsHead.status, 200);
        assertEquals(await robotsHead.text(), '');
        assert(Number(robotsHead.headers.get('content-length')) > 0);

        const robotsPost = await req('/robots.txt', { method: 'POST' });
        assertEquals(robotsPost.status, 405);
        assertEquals(robotsPost.headers.get('allow'), 'GET, HEAD');

        const sitemapRes = await handler(
            new Request('http://otp-share.example/sitemap.xml', {
                headers: { 'X-Forwarded-Proto': 'https' },
            }),
        );
        assertEquals(sitemapRes.status, 200);
        assertEquals(sitemapRes.headers.get('content-type'), 'application/xml; charset=utf-8');
        const sitemapXml = await sitemapRes.text();
        assert(sitemapXml.includes('<loc>https://otp-share.example/</loc>'));

        const badProtoSitemap = await handler(
            new Request('http://otp-share.example/sitemap.xml', {
                headers: { 'X-Forwarded-Proto': 'javascript' },
            }),
        );
        assert((await badProtoSitemap.text()).includes('<loc>http://otp-share.example/</loc>'));

        const sitemapHead = await req('/sitemap.xml', { method: 'HEAD' });
        assertEquals(sitemapHead.status, 200);
        assertEquals(await sitemapHead.text(), '');

        const sitemapPost = await req('/sitemap.xml', { method: 'POST' });
        assertEquals(sitemapPost.status, 405);
        assertEquals(sitemapPost.headers.get('allow'), 'GET, HEAD');
    } finally {
        await store.close?.();
        await fixture.cleanup();
    }
});

Deno.test('In-memory share store enforces capacity across statusMap and evicts in O(log N)', async () => {
    const smallCap = 2048;
    const store = createMemoryShareStore(smallCap);
    const now30 = Math.floor(Date.now() / 1000 / 30) * 30;
    const oneCode = encodeCodesToBcd(['123456'], 6);

    try {
        // 1. Burned tombstones are bounded and evicted under maxBytes
        const burnedIds: string[] = [];
        for (let i = 0; i < 40; i += 1) {
            const id = await store.createShare({
                bcdCodes: oneCode,
                digits: 6,
                period: 30,
                firstCodeTimestamp: now30,
                burnAfterReading: true,
                allowRevoke: false,
                expiresIn: '1h',
            });
            const consumed = await store.consumeShare(id);
            assertEquals(consumed.status, 'ok');
            burnedIds.push(id);
        }
        // Earliest tombstones must have been evicted under the 2048-byte cap (128B/tombstone => max 16)
        const earliest = await store.consumeShare(burnedIds[0]);
        assertEquals(earliest.status, 'not_found', 'oldest burned tombstone should be evicted');
        const latest = await store.consumeShare(burnedIds[burnedIds.length - 1]);
        assertEquals(latest.status, 'burned', 'newest burned tombstone should still exist');

        // 2. Oversized entry > maxBytes rejects WITHOUT wiping existing data
        const survivorId = await store.createShare({
            bcdCodes: oneCode,
            digits: 6,
            period: 30,
            firstCodeTimestamp: now30,
            burnAfterReading: false,
            allowRevoke: false,
            expiresIn: '24h',
        });
        let rejected = false;
        try {
            await store.createShare({
                bcdCodes: new Uint8Array(smallCap),
                digits: 6,
                period: 30,
                firstCodeTimestamp: now30,
                burnAfterReading: false,
                allowRevoke: false,
                expiresIn: '24h',
            });
        } catch {
            rejected = true;
        }
        assert(rejected, 'oversized entry should reject');
        assertEquals((await store.consumeShare(survivorId)).status, 'ok', 'existing entry must survive rejected oversized write');
    } finally {
        await store.close?.();
    }

    // 3. Fast O(log N) eviction under 1 MB cap with 3,000 entries -> single 161 KB share evicts cleanly in <50ms
    const fastStore = createMemoryShareStore(1024 * 1024);
    try {
        for (let i = 0; i < 3_000; i += 1) {
            await fastStore.createShare({
                bcdCodes: oneCode,
                digits: 6,
                period: 30,
                firstCodeTimestamp: now30,
                burnAfterReading: false,
                allowRevoke: false,
                expiresIn: i % 2 === 0 ? '1h' : '7d',
            });
        }
        const bigPayload = new Uint8Array(161_280);
        const t0 = performance.now();
        await fastStore.createShare({
            bcdCodes: bigPayload,
            digits: 8,
            period: 15,
            firstCodeTimestamp: now30,
            burnAfterReading: false,
            allowRevoke: false,
            expiresIn: '7d',
        });
        const elapsedMs = performance.now() - t0;
        assert(elapsedMs < 100, `Expected fast O(log N) eviction, took ${elapsedMs.toFixed(1)}ms`);
    } finally {
        await fastStore.close?.();
    }
});
