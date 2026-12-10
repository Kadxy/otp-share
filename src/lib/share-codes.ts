import type { Digits } from '@/components/TOTPCard/types';

// Extreme worst case: 7d (604,800s) / 15s period = 40,320 codes.
// At 8 digits (4 BCD bytes/code) = 161,280 raw bytes -> 215,040 Base64 bytes
// + ~150B JSON envelope ~= 215.2 KB (~210.2 KiB).
// Cap at 256 KiB to cover the extreme worst case with comfortable headroom.
export const MAX_SHARE_REQUEST_BYTES = 256 * 1024;

export function bytesPerCode(digits: Digits): number {
    return digits / 2;
}

export function encodeCodesToBcd(codes: readonly string[], digits: Digits): Uint8Array {
    const stride = bytesPerCode(digits);
    const pattern = digits === 6 ? /^\d{6}$/ : /^\d{8}$/;
    const out = new Uint8Array(codes.length * stride);

    for (let i = 0; i < codes.length; i += 1) {
        const code = codes[i];
        if (typeof code !== 'string' || !pattern.test(code)) {
            throw new Error(`Invalid ${digits}-digit code at index ${i}`);
        }

        const base = i * stride;
        for (let j = 0; j < stride; j += 1) {
            const hi = code.charCodeAt(j * 2) - 48;
            const lo = code.charCodeAt(j * 2 + 1) - 48;
            out[base + j] = (hi << 4) | lo;
        }
    }

    return out;
}

export function validateBcdBytes(bytes: Uint8Array, digits: Digits): boolean {
    const stride = bytesPerCode(digits);
    if (bytes.length === 0 || bytes.length % stride !== 0) {
        return false;
    }

    for (let i = 0; i < bytes.length; i += 1) {
        const b = bytes[i];
        if ((b >> 4) > 9 || (b & 0x0f) > 9) {
            return false;
        }
    }

    return true;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    }

    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const sub = bytes.subarray(offset, offset + chunkSize);
        let binary = '';
        for (let i = 0; i < sub.length; i += 1) {
            binary += String.fromCharCode(sub[i]);
        }
        chunks.push(binary);
    }

    return btoa(chunks.join(''));
}

const STRICT_BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function base64ToUint8Array(encoded: string): Uint8Array | null {
    if (encoded.length === 0 || encoded.length % 4 !== 0 || !STRICT_BASE64_PATTERN.test(encoded)) {
        return null;
    }

    if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(encoded, 'base64');
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }

    try {
        const binary = atob(encoded);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    } catch {
        return null;
    }
}
