import type { Algorithm, Digits, TOTPParams } from '@/components/TOTPCard/types.ts';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE32_ALPHABET.length; i += 1) {
    BASE32_LOOKUP[BASE32_ALPHABET.charCodeAt(i)] = i;
    BASE32_LOOKUP[BASE32_ALPHABET.toLowerCase().charCodeAt(i)] = i;
}

const BCD_TABLE = new Uint8Array(100);
for (let i = 0; i < 100; i += 1) {
    BCD_TABLE[i] = ((Math.floor(i / 10) << 4) | (i % 10)) & 0xff;
}

export function decodeBase32(input: string): Uint8Array {
    const out = new Uint8Array(Math.floor((input.length * 5) / 8));
    let bits = 0;
    let value = 0;
    let outLen = 0;

    for (let i = 0; i < input.length; i += 1) {
        const ch = input.charCodeAt(i);
        if (ch === 61) break; // '='
        if (ch >= 128) continue;
        const idx = BASE32_LOOKUP[ch];
        if (idx === -1) continue;

        value = (value << 5) | idx;
        bits += 5;

        if (bits >= 8) {
            bits -= 8;
            out[outLen] = (value >>> bits) & 0xff;
            outLen += 1;
        }
    }

    return out.subarray(0, outLen);
}

// ---------------------------------------------------------------------------
// SHA-1
// ---------------------------------------------------------------------------
const SHA1_IV = new Uint32Array([
    0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0,
]);

function sha1Compress(state: Uint32Array, block: Uint8Array, w: Uint32Array): void {
    for (let i = 0; i < 16; i += 1) {
        const j = i * 4;
        w[i] = ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i += 1) {
        const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
        w[i] = ((x << 1) | (x >>> 31)) >>> 0;
    }

    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];

    for (let i = 0; i < 80; i += 1) {
        let f: number;
        let k: number;
        if (i < 20) {
            f = (b & c) | (~b & d);
            k = 0x5a827999;
        } else if (i < 40) {
            f = b ^ c ^ d;
            k = 0x6ed9eba1;
        } else if (i < 60) {
            f = (b & c) | (b & d) | (c & d);
            k = 0x8f1bbcdc;
        } else {
            f = b ^ c ^ d;
            k = 0xca62c1d6;
        }

        const temp = ((((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0);
        e = d;
        d = c;
        c = ((b << 30) | (b >>> 2)) >>> 0;
        b = a;
        a = temp;
    }

    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
}

function sha1Hash(data: Uint8Array): Uint8Array {
    const state = new Uint32Array(SHA1_IV);
    const w = new Uint32Array(80);
    const block = new Uint8Array(64);
    let offset = 0;

    while (offset + 64 <= data.length) {
        sha1Compress(state, data.subarray(offset, offset + 64), w);
        offset += 64;
    }

    const rem = data.length - offset;
    block.fill(0);
    block.set(data.subarray(offset), 0);
    block[rem] = 0x80;

    if (rem >= 56) {
        sha1Compress(state, block, w);
        block.fill(0);
    }

    const bitLenHi = Math.floor(data.length / 0x20000000);
    const bitLenLo = (data.length << 3) >>> 0;
    writeUint32BE(block, 56, bitLenHi);
    writeUint32BE(block, 60, bitLenLo);
    sha1Compress(state, block, w);

    const out = new Uint8Array(20);
    for (let i = 0; i < 5; i += 1) {
        writeUint32BE(out, i * 4, state[i]);
    }
    return out;
}

// ---------------------------------------------------------------------------
// SHA-256
// ---------------------------------------------------------------------------
const SHA256_IV = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Compress(state: Uint32Array, block: Uint8Array, w: Uint32Array): void {
    for (let i = 0; i < 16; i += 1) {
        const j = i * 4;
        w[i] = ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
        const x = w[i - 15];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const y = w[i - 2];
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];
    let f = state[5];
    let g = state[6];
    let h = state[7];

    for (let i = 0; i < 64; i += 1) {
        const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (s0 + maj) >>> 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
    }

    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
}

function sha256Hash(data: Uint8Array): Uint8Array {
    const state = new Uint32Array(SHA256_IV);
    const w = new Uint32Array(64);
    const block = new Uint8Array(64);
    let offset = 0;

    while (offset + 64 <= data.length) {
        sha256Compress(state, data.subarray(offset, offset + 64), w);
        offset += 64;
    }

    const rem = data.length - offset;
    block.fill(0);
    block.set(data.subarray(offset), 0);
    block[rem] = 0x80;

    if (rem >= 56) {
        sha256Compress(state, block, w);
        block.fill(0);
    }

    const bitLenHi = Math.floor(data.length / 0x20000000);
    const bitLenLo = (data.length << 3) >>> 0;
    writeUint32BE(block, 56, bitLenHi);
    writeUint32BE(block, 60, bitLenLo);
    sha256Compress(state, block, w);

    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i += 1) {
        writeUint32BE(out, i * 4, state[i]);
    }
    return out;
}

// ---------------------------------------------------------------------------
// SHA-512 (32-bit hi/lo pairs, zero BigInt allocations)
// ---------------------------------------------------------------------------
const SHA512_IV = new Uint32Array([
    0x6a09e667, 0xf3bcc908,
    0xbb67ae85, 0x84caa73b,
    0x3c6ef372, 0xfe94f82b,
    0xa54ff53a, 0x5f1d36f1,
    0x510e527f, 0xade682d1,
    0x9b05688c, 0x2b3e6c1f,
    0x1f83d9ab, 0xfb41bd6b,
    0x5be0cd19, 0x137e2179,
]);

const SHA512_K = new Uint32Array([
    0x428a2f98, 0xd728ae22, 0x71374491, 0x23ef65cd, 0xb5c0fbcf, 0xec4d3b2f, 0xe9b5dba5, 0x8189dbbc,
    0x3956c25b, 0xf348b538, 0x59f111f1, 0xb605d019, 0x923f82a4, 0xaf194f9b, 0xab1c5ed5, 0xda6d8118,
    0xd807aa98, 0xa3030242, 0x12835b01, 0x45706fbe, 0x243185be, 0x4ee4b28c, 0x550c7dc3, 0xd5ffb4e2,
    0x72be5d74, 0xf27b896f, 0x80deb1fe, 0x3b1696b1, 0x9bdc06a7, 0x25c71235, 0xc19bf174, 0xcf692694,
    0xe49b69c1, 0x9ef14ad2, 0xefbe4786, 0x384f25e3, 0x0fc19dc6, 0x8b8cd5b5, 0x240ca1cc, 0x77ac9c65,
    0x2de92c6f, 0x592b0275, 0x4a7484aa, 0x6ea6e483, 0x5cb0a9dc, 0xbd41fbd4, 0x76f988da, 0x831153b5,
    0x983e5152, 0xee66dfab, 0xa831c66d, 0x2db43210, 0xb00327c8, 0x98fb213f, 0xbf597fc7, 0xbeef0ee4,
    0xc6e00bf3, 0x3da88fc2, 0xd5a79147, 0x930aa725, 0x06ca6351, 0xe003826f, 0x14292967, 0x0a0e6e70,
    0x27b70a85, 0x46d22ffc, 0x2e1b2138, 0x5c26c926, 0x4d2c6dfc, 0x5ac42aed, 0x53380d13, 0x9d95b3df,
    0x650a7354, 0x8baf63de, 0x766a0abb, 0x3c77b2a8, 0x81c2c92e, 0x47edaee6, 0x92722c85, 0x1482353b,
    0xa2bfe8a1, 0x4cf10364, 0xa81a664b, 0xbc423001, 0xc24b8b70, 0xd0f89791, 0xc76c51a3, 0x0654be30,
    0xd192e819, 0xd6ef5218, 0xd6990624, 0x5565a910, 0xf40e3585, 0x5771202a, 0x106aa070, 0x32bbd1b8,
    0x19a4c116, 0xb8d2d0c8, 0x1e376c08, 0x5141ab53, 0x2748774c, 0xdf8eeb99, 0x34b0bcb5, 0xe19b48a8,
    0x391c0cb3, 0xc5c95a63, 0x4ed8aa4a, 0xe3418acb, 0x5b9cca4f, 0x7763e373, 0x682e6ff3, 0xd6b2b8a3,
    0x748f82ee, 0x5defb2fc, 0x78a5636f, 0x43172f60, 0x84c87814, 0xa1f0ab72, 0x8cc70208, 0x1a6439ec,
    0x90befffa, 0x23631e28, 0xa4506ceb, 0xde82bde9, 0xbef9a3f7, 0xb2c67915, 0xc67178f2, 0xe372532b,
    0xca273ece, 0xea26619c, 0xd186b8c7, 0x21c0c207, 0xeada7dd6, 0xcde0eb1e, 0xf57d4f7f, 0xee6ed178,
    0x06f067aa, 0x72176fba, 0x0a637dc5, 0xa2c898a6, 0x113f9804, 0xbef90dae, 0x1b710b35, 0x131c471b,
    0x28db77f5, 0x23047d84, 0x32caab7b, 0x40c72493, 0x3c9ebe0a, 0x15c9bebc, 0x431d67c4, 0x9c100d4c,
    0x4cc5d4be, 0xcb3e42b6, 0x597f299c, 0xfc657e2a, 0x5fcb6fab, 0x3ad6faec, 0x6c44198c, 0x4a475817,
]);

function sha512Compress(state: Uint32Array, block: Uint8Array, wH: Uint32Array, wL: Uint32Array): void {
    for (let i = 0; i < 16; i += 1) {
        const j = i * 8;
        wH[i] = ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0;
        wL[i] = ((block[j + 4] << 24) | (block[j + 5] << 16) | (block[j + 6] << 8) | block[j + 7]) >>> 0;
    }

    for (let i = 16; i < 80; i += 1) {
        const xH = wH[i - 15];
        const xL = wL[i - 15];
        // sigma0: ROTR(1) ^ ROTR(8) ^ SHR(7)
        const s0H = ((xH >>> 1) | (xL << 31)) ^ ((xH >>> 8) | (xL << 24)) ^ (xH >>> 7);
        const s0L = ((xL >>> 1) | (xH << 31)) ^ ((xL >>> 8) | (xH << 24)) ^ ((xL >>> 7) | (xH << 25));

        const yH = wH[i - 2];
        const yL = wL[i - 2];
        // sigma1: ROTR(19) ^ ROTR(61) ^ SHR(6)
        const s1H = ((yH >>> 19) | (yL << 13)) ^ ((yH << 3) | (yL >>> 29)) ^ (yH >>> 6);
        const s1L = ((yL >>> 19) | (yH << 13)) ^ ((yL << 3) | (yH >>> 29)) ^ ((yL >>> 6) | (yH << 26));

        const a16L = wL[i - 16];
        const a7L = wL[i - 7];
        const lo16 = (a16L & 0xffff) + (s0L & 0xffff) + (a7L & 0xffff) + (s1L & 0xffff);
        const hi16 = (a16L >>> 16) + (s0L >>> 16) + (a7L >>> 16) + (s1L >>> 16) + (lo16 >>> 16);
        wL[i] = ((hi16 << 16) | (lo16 & 0xffff)) >>> 0;
        wH[i] = (((wH[i - 16] + s0H) | 0) + ((wH[i - 7] + s1H) | 0) + (hi16 >>> 16)) >>> 0;
    }

    let aH = state[0], aL = state[1];
    let bH = state[2], bL = state[3];
    let cH = state[4], cL = state[5];
    let dH = state[6], dL = state[7];
    let eH = state[8], eL = state[9];
    let fH = state[10], fL = state[11];
    let gH = state[12], gL = state[13];
    let hH = state[14], hL = state[15];

    for (let i = 0; i < 80; i += 1) {
        const S1H = ((eH >>> 14) | (eL << 18)) ^ ((eH >>> 18) | (eL << 14)) ^ ((eL >>> 9) | (eH << 23));
        const S1L = ((eL >>> 14) | (eH << 18)) ^ ((eL >>> 18) | (eH << 14)) ^ ((eH >>> 9) | (eL << 23));

        const chH = (eH & fH) ^ (~eH & gH);
        const chL = (eL & fL) ^ (~eL & gL);

        const kH = SHA512_K[i * 2];
        const kL = SHA512_K[i * 2 + 1];
        const wHi = wH[i];
        const wLi = wL[i];

        const t1Lo16 = (hL & 0xffff) + (S1L & 0xffff) + (chL & 0xffff) + (kL & 0xffff) + (wLi & 0xffff);
        const t1Hi16 = (hL >>> 16) + (S1L >>> 16) + (chL >>> 16) + (kL >>> 16) + (wLi >>> 16) + (t1Lo16 >>> 16);
        const t1L32 = ((t1Hi16 << 16) | (t1Lo16 & 0xffff)) >>> 0;
        const t1H = (((hH + S1H) | 0) + ((chH + kH) | 0) + ((wHi + (t1Hi16 >>> 16)) | 0)) >>> 0;

        const S0H = ((aH >>> 28) | (aL << 4)) ^ ((aL >>> 2) | (aH << 30)) ^ ((aL >>> 7) | (aH << 25));
        const S0L = ((aL >>> 28) | (aH << 4)) ^ ((aH >>> 2) | (aL << 30)) ^ ((aH >>> 7) | (aL << 25));

        const majH = (aH & bH) ^ (aH & cH) ^ (bH & cH);
        const majL = (aL & bL) ^ (aL & cL) ^ (bL & cL);

        const t2Lo16 = (S0L & 0xffff) + (majL & 0xffff);
        const t2Hi16 = (S0L >>> 16) + (majL >>> 16) + (t2Lo16 >>> 16);
        const t2L32 = ((t2Hi16 << 16) | (t2Lo16 & 0xffff)) >>> 0;
        const t2H = ((S0H + majH) | 0) + (t2Hi16 >>> 16);

        hH = gH; hL = gL;
        gH = fH; gL = fL;
        fH = eH; fL = eL;

        const eLo16 = (dL & 0xffff) + (t1L32 & 0xffff);
        const eHi16 = (dL >>> 16) + (t1L32 >>> 16) + (eLo16 >>> 16);
        eL = ((eHi16 << 16) | (eLo16 & 0xffff)) >>> 0;
        eH = (((dH + t1H) | 0) + (eHi16 >>> 16)) >>> 0;

        dH = cH; dL = cL;
        cH = bH; cL = bL;
        bH = aH; bL = aL;

        const aLo16 = (t1L32 & 0xffff) + (t2L32 & 0xffff);
        const aHi16 = (t1L32 >>> 16) + (t2L32 >>> 16) + (aLo16 >>> 16);
        aL = ((aHi16 << 16) | (aLo16 & 0xffff)) >>> 0;
        aH = (((t1H + t2H) | 0) + (aHi16 >>> 16)) >>> 0;
    }

    let sLo: number, sHi: number;
    sLo = (state[1] & 0xffff) + (aL & 0xffff); sHi = (state[1] >>> 16) + (aL >>> 16) + (sLo >>> 16);
    state[1] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[0] = (((state[0] + aH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[3] & 0xffff) + (bL & 0xffff); sHi = (state[3] >>> 16) + (bL >>> 16) + (sLo >>> 16);
    state[3] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[2] = (((state[2] + bH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[5] & 0xffff) + (cL & 0xffff); sHi = (state[5] >>> 16) + (cL >>> 16) + (sLo >>> 16);
    state[5] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[4] = (((state[4] + cH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[7] & 0xffff) + (dL & 0xffff); sHi = (state[7] >>> 16) + (dL >>> 16) + (sLo >>> 16);
    state[7] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[6] = (((state[6] + dH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[9] & 0xffff) + (eL & 0xffff); sHi = (state[9] >>> 16) + (eL >>> 16) + (sLo >>> 16);
    state[9] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[8] = (((state[8] + eH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[11] & 0xffff) + (fL & 0xffff); sHi = (state[11] >>> 16) + (fL >>> 16) + (sLo >>> 16);
    state[11] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[10] = (((state[10] + fH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[13] & 0xffff) + (gL & 0xffff); sHi = (state[13] >>> 16) + (gL >>> 16) + (sLo >>> 16);
    state[13] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[12] = (((state[12] + gH) | 0) + (sHi >>> 16)) >>> 0;

    sLo = (state[15] & 0xffff) + (hL & 0xffff); sHi = (state[15] >>> 16) + (hL >>> 16) + (sLo >>> 16);
    state[15] = ((sHi << 16) | (sLo & 0xffff)) >>> 0; state[14] = (((state[14] + hH) | 0) + (sHi >>> 16)) >>> 0;
}

function sha512Hash(data: Uint8Array): Uint8Array {
    const state = new Uint32Array(SHA512_IV);
    const wH = new Uint32Array(80);
    const wL = new Uint32Array(80);
    const block = new Uint8Array(128);
    let offset = 0;

    while (offset + 128 <= data.length) {
        sha512Compress(state, data.subarray(offset, offset + 128), wH, wL);
        offset += 128;
    }

    const rem = data.length - offset;
    block.fill(0);
    block.set(data.subarray(offset), 0);
    block[rem] = 0x80;

    if (rem >= 112) {
        sha512Compress(state, block, wH, wL);
        block.fill(0);
    }

    const bitLenHi = Math.floor(data.length / 0x20000000);
    const bitLenLo = (data.length << 3) >>> 0;
    writeUint32BE(block, 120, bitLenHi);
    writeUint32BE(block, 124, bitLenLo);
    sha512Compress(state, block, wH, wL);

    const out = new Uint8Array(64);
    for (let i = 0; i < 16; i += 1) {
        writeUint32BE(out, i * 4, state[i]);
    }
    return out;
}

// ---------------------------------------------------------------------------
// Helpers & Batch BCD TOTP Generation
// ---------------------------------------------------------------------------
function writeUint32BE(buf: Uint8Array, offset: number, value: number): void {
    buf[offset] = (value >>> 24) & 0xff;
    buf[offset + 1] = (value >>> 16) & 0xff;
    buf[offset + 2] = (value >>> 8) & 0xff;
    buf[offset + 3] = value & 0xff;
}

function writeCounterBE(buf: Uint8Array, counter: number): void {
    const hi = Math.floor(counter / 0x100000000);
    const lo = counter >>> 0;
    writeUint32BE(buf, 0, hi);
    writeUint32BE(buf, 4, lo);
}

function writeOtpBcd(out: Uint8Array, pos: number, digest: Uint8Array, digits: Digits): void {
    const offset = digest[digest.length - 1] & 0x0f;
    const binCode = (
        ((digest[offset] & 0x7f) << 24)
        | (digest[offset + 1] << 16)
        | (digest[offset + 2] << 8)
        | digest[offset + 3]
    ) >>> 0;

    if (digits === 6) {
        const otp = binCode % 1_000_000;
        const p0 = Math.floor(otp / 10_000);
        const rem = otp - p0 * 10_000;
        const p1 = Math.floor(rem / 100);
        const p2 = rem - p1 * 100;
        out[pos] = BCD_TABLE[p0];
        out[pos + 1] = BCD_TABLE[p1];
        out[pos + 2] = BCD_TABLE[p2];
    } else {
        const otp = binCode % 100_000_000;
        const p0 = Math.floor(otp / 1_000_000);
        const r0 = otp - p0 * 1_000_000;
        const p1 = Math.floor(r0 / 10_000);
        const r1 = r0 - p1 * 10_000;
        const p2 = Math.floor(r1 / 100);
        const p3 = r1 - p2 * 100;
        out[pos] = BCD_TABLE[p0];
        out[pos + 1] = BCD_TABLE[p1];
        out[pos + 2] = BCD_TABLE[p2];
        out[pos + 3] = BCD_TABLE[p3];
    }
}

export interface BatchTotpInput {
    secret: string;
    period: number;
    digits: Digits;
    algorithm: Algorithm;
    count: number;
    startTimestamp: number;
}

export function calculateCodesBcd(input: BatchTotpInput): Uint8Array {
    const secretBytes = decodeBase32(input.secret);
    const { period, digits, algorithm, count, startTimestamp } = input;
    const stride = digits / 2;
    const out = new Uint8Array(count * stride);
    const startCounter = Math.floor(startTimestamp / period);

    if (algorithm === 'SHA1') {
        const keyBlock = new Uint8Array(64);
        keyBlock.set(secretBytes.length > 64 ? sha1Hash(secretBytes) : secretBytes, 0);

        const ipad = new Uint8Array(64);
        const opad = new Uint8Array(64);
        for (let i = 0; i < 64; i += 1) {
            ipad[i] = keyBlock[i] ^ 0x36;
            opad[i] = keyBlock[i] ^ 0x5c;
        }

        const w = new Uint32Array(80);
        const innerBase = new Uint32Array(SHA1_IV);
        const outerBase = new Uint32Array(SHA1_IV);
        sha1Compress(innerBase, ipad, w);
        sha1Compress(outerBase, opad, w);

        const innerBlock = new Uint8Array(64);
        innerBlock[8] = 0x80;
        writeUint32BE(innerBlock, 60, (64 + 8) * 8);

        const outerBlock = new Uint8Array(64);
        outerBlock[20] = 0x80;
        writeUint32BE(outerBlock, 60, (64 + 20) * 8);

        const state = new Uint32Array(5);
        const digest = new Uint8Array(20);

        for (let i = 0; i < count; i += 1) {
            writeCounterBE(innerBlock, startCounter + i);
            state.set(innerBase);
            sha1Compress(state, innerBlock, w);

            for (let j = 0; j < 5; j += 1) {
                writeUint32BE(outerBlock, j * 4, state[j]);
            }

            state.set(outerBase);
            sha1Compress(state, outerBlock, w);

            for (let j = 0; j < 5; j += 1) {
                writeUint32BE(digest, j * 4, state[j]);
            }

            writeOtpBcd(out, i * stride, digest, digits);
        }

        return out;
    }

    if (algorithm === 'SHA256') {
        const keyBlock = new Uint8Array(64);
        keyBlock.set(secretBytes.length > 64 ? sha256Hash(secretBytes) : secretBytes, 0);

        const ipad = new Uint8Array(64);
        const opad = new Uint8Array(64);
        for (let i = 0; i < 64; i += 1) {
            ipad[i] = keyBlock[i] ^ 0x36;
            opad[i] = keyBlock[i] ^ 0x5c;
        }

        const w = new Uint32Array(64);
        const innerBase = new Uint32Array(SHA256_IV);
        const outerBase = new Uint32Array(SHA256_IV);
        sha256Compress(innerBase, ipad, w);
        sha256Compress(outerBase, opad, w);

        const innerBlock = new Uint8Array(64);
        innerBlock[8] = 0x80;
        writeUint32BE(innerBlock, 60, (64 + 8) * 8);

        const outerBlock = new Uint8Array(64);
        outerBlock[32] = 0x80;
        writeUint32BE(outerBlock, 60, (64 + 32) * 8);

        const state = new Uint32Array(8);
        const digest = new Uint8Array(32);

        for (let i = 0; i < count; i += 1) {
            writeCounterBE(innerBlock, startCounter + i);
            state.set(innerBase);
            sha256Compress(state, innerBlock, w);

            for (let j = 0; j < 8; j += 1) {
                writeUint32BE(outerBlock, j * 4, state[j]);
            }

            state.set(outerBase);
            sha256Compress(state, outerBlock, w);

            for (let j = 0; j < 8; j += 1) {
                writeUint32BE(digest, j * 4, state[j]);
            }

            writeOtpBcd(out, i * stride, digest, digits);
        }

        return out;
    }

    // SHA512
    const keyBlock = new Uint8Array(128);
    keyBlock.set(secretBytes.length > 128 ? sha512Hash(secretBytes) : secretBytes, 0);

    const ipad = new Uint8Array(128);
    const opad = new Uint8Array(128);
    for (let i = 0; i < 128; i += 1) {
        ipad[i] = keyBlock[i] ^ 0x36;
        opad[i] = keyBlock[i] ^ 0x5c;
    }

    const wH = new Uint32Array(80);
    const wL = new Uint32Array(80);
    const innerBase = new Uint32Array(SHA512_IV);
    const outerBase = new Uint32Array(SHA512_IV);
    sha512Compress(innerBase, ipad, wH, wL);
    sha512Compress(outerBase, opad, wH, wL);

    const innerBlock = new Uint8Array(128);
    innerBlock[8] = 0x80;
    writeUint32BE(innerBlock, 124, (128 + 8) * 8);

    const outerBlock = new Uint8Array(128);
    outerBlock[64] = 0x80;
    writeUint32BE(outerBlock, 124, (128 + 64) * 8);

    const state = new Uint32Array(16);
    const digest = new Uint8Array(64);

    for (let i = 0; i < count; i += 1) {
        writeCounterBE(innerBlock, startCounter + i);
        state.set(innerBase);
        sha512Compress(state, innerBlock, wH, wL);

        for (let j = 0; j < 16; j += 1) {
            writeUint32BE(outerBlock, j * 4, state[j]);
        }

        state.set(outerBase);
        sha512Compress(state, outerBlock, wH, wL);

        for (let j = 0; j < 16; j += 1) {
            writeUint32BE(digest, j * 4, state[j]);
        }

        writeOtpBcd(out, i * stride, digest, digits);
    }

    return out;
}

export interface CurrentTOTPCode {
    code: string;
    algorithm: Algorithm;
    digits: Digits;
    period: number;
    remainingSeconds: number;
    validFrom: string;
    validUntil: string;
}

export function generateCurrentTOTPCode(
    secret: string,
    params: TOTPParams,
    now = Date.now(),
): CurrentTOTPCode {
    const nowSeconds = Math.floor(now / 1000);
    const validFromSeconds = Math.floor(nowSeconds / params.period) * params.period;
    const validUntilSeconds = validFromSeconds + params.period;
    const bcd = calculateCodesBcd({
        secret,
        period: params.period,
        digits: params.digits,
        algorithm: params.algorithm,
        count: 1,
        startTimestamp: validFromSeconds,
    });

    let code = '';
    for (let i = 0; i < bcd.length; i += 1) {
        code += String(bcd[i] >> 4) + String(bcd[i] & 0x0f);
    }

    return {
        code,
        algorithm: params.algorithm,
        digits: params.digits,
        period: params.period,
        remainingSeconds: validUntilSeconds - nowSeconds,
        validFrom: new Date(validFromSeconds * 1000).toISOString(),
        validUntil: new Date(validUntilSeconds * 1000).toISOString(),
    };
}
