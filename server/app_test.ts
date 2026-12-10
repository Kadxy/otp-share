import { createAppHandler } from './main.ts';
import { createMemoryShareStore } from './share-store.ts';
import { calculateCodesBcd, generateCurrentTOTPCode } from '../src/lib/fast-totp.ts';
import { prefersPlainText } from '../src/lib/http-format.ts';
import { parseOtpAuthUri } from '../src/lib/otpauth.ts';
import { uint8ArrayToBase64 } from '../src/lib/share-codes.ts';

function assert(cond: unknown, msg = 'Assertion failed'): asserts cond {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEquals<T>(actual: T, expected: T, msg?: string): void {
    if (actual !== expected) {
        throw new Error(`${msg ?? 'Values differ'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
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
    const store = createMemoryShareStore();
    const handler = createAppHandler({ store });
    const req = (path: string, init?: RequestInit) => handler(new Request(`http://localhost:3000${path}`, init));

    // 1. Direct /api/code (JSON & text, Axios Accept)
    const codeText = await req('/api/code?secret=JBSWY3DPEHPK3PXP&format=text');
    assertEquals(codeText.status, 200);
    assert(/^\d{6}\n$/.test(await codeText.text()), 'expected 6-digit plain text code');

    const codeAxios = await req('/api/code?secret=JBSWY3DPEHPK3PXP', {
        headers: { Accept: 'application/json, text/plain, */*' },
    });
    assertEquals(codeAxios.status, 200);
    assert(codeAxios.headers.get('content-type')?.startsWith('application/json'), 'Axios should get JSON');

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
    assert(html.includes('data-theme="dark"'), 'SSR theme injection');
    assert(html.includes('noindex, nofollow'), 'robots noindex on /s/:id');
    assert(html.includes(`/api/share/${burnId}?format=text`), 'noscript API guide');

    // HEAD /s/:id (link unfurlers) returns 200 and must NOT burn!
    const headRes = await req(`/s/${burnId}`, { method: 'HEAD', headers: { Accept: 'text/plain' } });
    assertEquals(headRes.status, 200);

    // Revoke disabled on burn-after-reading -> 403
    assertEquals((await req(`/api/share/${burnId}`, { method: 'DELETE' })).status, 403);

    // Plain text read returns 10 lines & burns it
    const burnText = await req(`/s/${burnId}?format=text`);
    assertEquals(burnText.status, 200);
    const lines = (await burnText.text()).trim().split('\n');
    assertEquals(lines.length, 10);
    assertEquals((await req(`/api/share/${burnId}`)).status, 410);

    // 5. Path traversal blocked
    const trav = await req('/s/..%5Ccode?secret=JBSWY3DPEHPK3PXP&format=text');
    assert(!(/^\d{6}\n$/.test(await trav.text())), 'traversal must not reach /api/code');

    // 6. Legacy /view/:id redirect
    const legacy = await req(`/view/${burnId}`);
    assertEquals(legacy.status, 302);
    assertEquals(legacy.headers.get('location'), `http://localhost:3000/s/${burnId}`);
});
