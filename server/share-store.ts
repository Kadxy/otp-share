import { Buffer } from 'node:buffer';
import { customAlphabet } from 'nanoid';
import {
    AbortError,
    ConnectionTimeoutError,
    createClient,
    SocketTimeoutError,
    TimeoutError,
} from 'redis';
import type { Digits } from '../src/components/TOTPCard/types.ts';

const generateId = customAlphabet(
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    7,
);

export const EXPIRY_SECONDS = {
    '1h': 60 * 60,
    '12h': 12 * 60 * 60,
    '24h': 24 * 60 * 60,
    '3d': 3 * 24 * 60 * 60,
    '7d': 7 * 24 * 60 * 60,
} as const;

export type ExpiresIn = keyof typeof EXPIRY_SECONDS;

const MAX_ID_ATTEMPTS = 10;
const REDIS_TIMEOUT_MS = 5_000;
const MEMORY_STORE_MAX_BYTES = 128 * 1024 * 1024;

// OTP2 binary format (single key / buffer):
// [0..3]   Magic "OTP2"
// [4]      Flags: bit0 = burnAfterReading, bit1 = allowRevoke
// [5]      digits (6 or 8)
// [6]      period (15, 30, or 60)
// [7]      reserved (0)
// [8..15]  firstCodeTimestamp (uint64 BE, seconds)
// [16..23] expiresAt (uint64 BE, ms)
// [24..27] codeCount (uint32 BE)
// [28..]   BCD-packed codes (3 bytes/code for 6 digits, 4 bytes/code for 8 digits)
const HEADER_SIZE = 28;
const MAGIC_BYTES = new Uint8Array([0x4f, 0x54, 0x50, 0x32]); // "OTP2"
const FLAG_BURN_AFTER_READING = 0x01;
const FLAG_ALLOW_REVOKE = 0x02;

export class ShareStoreTimeoutError extends Error {
    constructor() {
        super('Share store timed out');
        this.name = 'ShareStoreTimeoutError';
    }
}

export interface CreateShareInput {
    bcdCodes: Uint8Array;
    digits: Digits;
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    allowRevoke: boolean;
    expiresIn: ExpiresIn;
}

export interface ShareReadData {
    code: string;
    digits: number;
    period: number;
    remainingSeconds: number;
    validFrom: string;
    validUntil: string;
    codes: string[];
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    allowRevoke: boolean;
    expiresAt: string;
}

export type ConsumeShareResult =
    | { status: 'ok'; data: ShareReadData }
    | { status: 'not_found' | 'burned' | 'revoked' | 'out_of_sync' };

export type RevokeShareResult =
    | { status: 'revoked' }
    | { status: 'not_found' | 'burned' | 'already_revoked' | 'revoke_disabled' };

export interface ShareStoreBackend {
    readonly kind: 'redis' | 'memory';
    createShare(input: CreateShareInput): Promise<string>;
    consumeShare(id: string): Promise<ConsumeShareResult>;
    revokeShare(id: string): Promise<RevokeShareResult>;
    close?(): Promise<void>;
}

export function parseExpiresIn(value: unknown): ExpiresIn | null {
    if (typeof value !== 'string') return null;
    return Object.hasOwn(EXPIRY_SECONDS, value) ? (value as ExpiresIn) : null;
}

export function getExpirySeconds(expiresIn: ExpiresIn): number {
    return EXPIRY_SECONDS[expiresIn];
}

export function encodeShareBinaryPayload(input: {
    bcdCodes: Uint8Array;
    digits: Digits;
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    allowRevoke: boolean;
    expiresAt: number;
}): Uint8Array {
    const stride = input.digits / 2;
    const codeCount = input.bcdCodes.byteLength / stride;
    const bytes = new Uint8Array(HEADER_SIZE + input.bcdCodes.byteLength);
    const view = new DataView(bytes.buffer);

    bytes.set(MAGIC_BYTES, 0);
    bytes[4] = (input.burnAfterReading ? FLAG_BURN_AFTER_READING : 0)
        | (input.allowRevoke ? FLAG_ALLOW_REVOKE : 0);
    bytes[5] = input.digits;
    bytes[6] = input.period;
    bytes[7] = 0;
    view.setBigUint64(8, BigInt(input.firstCodeTimestamp), false);
    view.setBigUint64(16, BigInt(input.expiresAt), false);
    view.setUint32(24, codeCount, false);
    bytes.set(input.bcdCodes, HEADER_SIZE);

    return bytes;
}

// ---------------------------------------------------------------------------
// Built-in In-Memory Backend (zero-config when REDIS_URL is not set)
// ---------------------------------------------------------------------------
const MEMORY_DATA_OVERHEAD_BYTES = 256;
const MEMORY_STATUS_OVERHEAD_BYTES = 128;
const MEMORY_CLEANUP_INTERVAL_MS = 60_000;

interface MemoryRecord {
    payload: Uint8Array;
    bytes: number;
    expiresAtMs: number;
    version: number;
}

interface StatusRecord {
    status: 'burned' | 'revoked';
    bytes: number;
    expiresAtMs: number;
    version: number;
}

interface ExpiryHeapNode {
    id: string;
    kind: 'data' | 'status';
    expiresAtMs: number;
    version: number;
}

class ExpiryMinHeap {
    private readonly nodes: ExpiryHeapNode[] = [];

    get size(): number {
        return this.nodes.length;
    }

    clear(): void {
        this.nodes.length = 0;
    }

    peek(): ExpiryHeapNode | undefined {
        return this.nodes[0];
    }

    push(node: ExpiryHeapNode): void {
        this.nodes.push(node);
        let idx = this.nodes.length - 1;
        while (idx > 0) {
            const parent = (idx - 1) >> 1;
            if (this.nodes[parent].expiresAtMs <= this.nodes[idx].expiresAtMs) break;
            const tmp = this.nodes[parent];
            this.nodes[parent] = this.nodes[idx];
            this.nodes[idx] = tmp;
            idx = parent;
        }
    }

    pop(): ExpiryHeapNode | undefined {
        const len = this.nodes.length;
        if (len === 0) return undefined;
        const top = this.nodes[0];
        const last = this.nodes.pop()!;
        if (len > 1) {
            this.nodes[0] = last;
            let idx = 0;
            while (true) {
                const left = idx * 2 + 1;
                const right = left + 1;
                let smallest = idx;
                if (left < this.nodes.length && this.nodes[left].expiresAtMs < this.nodes[smallest].expiresAtMs) {
                    smallest = left;
                }
                if (right < this.nodes.length && this.nodes[right].expiresAtMs < this.nodes[smallest].expiresAtMs) {
                    smallest = right;
                }
                if (smallest === idx) break;
                const tmp = this.nodes[idx];
                this.nodes[idx] = this.nodes[smallest];
                this.nodes[smallest] = tmp;
                idx = smallest;
            }
        }
        return top;
    }
}

export function createMemoryShareStore(maxBytes = MEMORY_STORE_MAX_BYTES): ShareStoreBackend {
    const dataMap = new Map<string, MemoryRecord>();
    const statusMap = new Map<string, StatusRecord>();
    const expiryHeap = new ExpiryMinHeap();
    let totalBytes = 0;
    let nextVersion = 1;

    const compactHeapIfNeeded = () => {
        const liveCount = dataMap.size + statusMap.size;
        if (expiryHeap.size <= liveCount * 2 + 1024) return;
        expiryHeap.clear();
        for (const [id, rec] of dataMap) {
            expiryHeap.push({ id, kind: 'data', expiresAtMs: rec.expiresAtMs, version: rec.version });
        }
        for (const [id, rec] of statusMap) {
            expiryHeap.push({ id, kind: 'status', expiresAtMs: rec.expiresAtMs, version: rec.version });
        }
    };

    const deleteData = (id: string, record: MemoryRecord) => {
        dataMap.delete(id);
        totalBytes -= record.bytes;
        compactHeapIfNeeded();
    };

    const deleteStatus = (id: string, record: StatusRecord) => {
        statusMap.delete(id);
        totalBytes -= record.bytes;
        compactHeapIfNeeded();
    };

    const isLiveNode = (node: ExpiryHeapNode): boolean => {
        if (node.kind === 'data') {
            const rec = dataMap.get(node.id);
            return rec !== undefined && rec.version === node.version;
        }
        const rec = statusMap.get(node.id);
        return rec !== undefined && rec.version === node.version;
    };

    const purgeExpired = (nowMs: number) => {
        while (true) {
            const top = expiryHeap.peek();
            if (!top) break;
            if (!isLiveNode(top)) {
                expiryHeap.pop();
                continue;
            }
            if (top.expiresAtMs > nowMs) break;
            expiryHeap.pop();
            if (top.kind === 'data') {
                const rec = dataMap.get(top.id);
                if (rec && rec.version === top.version) deleteData(top.id, rec);
            } else {
                const rec = statusMap.get(top.id);
                if (rec && rec.version === top.version) deleteStatus(top.id, rec);
            }
        }
    };

    const evictIfNeeded = (incomingBytes: number) => {
        while (totalBytes + incomingBytes > maxBytes) {
            const top = expiryHeap.pop();
            if (!top) break;
            if (!isLiveNode(top)) continue;
            if (top.kind === 'data') {
                const rec = dataMap.get(top.id);
                if (rec && rec.version === top.version) deleteData(top.id, rec);
            } else {
                const rec = statusMap.get(top.id);
                if (rec && rec.version === top.version) deleteStatus(top.id, rec);
            }
        }
    };

    const setStatus = (id: string, status: 'burned' | 'revoked', expiresAtMs: number) => {
        const existing = statusMap.get(id);
        if (existing) deleteStatus(id, existing);
        if (MEMORY_STATUS_OVERHEAD_BYTES > maxBytes) return;
        evictIfNeeded(MEMORY_STATUS_OVERHEAD_BYTES);
        if (totalBytes + MEMORY_STATUS_OVERHEAD_BYTES > maxBytes) return;
        const version = nextVersion++;
        statusMap.set(id, {
            status,
            bytes: MEMORY_STATUS_OVERHEAD_BYTES,
            expiresAtMs,
            version,
        });
        totalBytes += MEMORY_STATUS_OVERHEAD_BYTES;
        expiryHeap.push({ id, kind: 'status', expiresAtMs, version });
    };

    const cleanupTimer = setInterval(() => {
        purgeExpired(Date.now());
    }, MEMORY_CLEANUP_INTERVAL_MS);
    Deno.unrefTimer(cleanupTimer);

    const decodeBcdSlice = (payload: Uint8Array, startByte: number, count: number, stride: number): string[] => {
        const codes = new Array<string>(count);
        for (let i = 0; i < count; i += 1) {
            let code = '';
            const base = startByte + i * stride;
            for (let j = 0; j < stride; j += 1) {
                const b = payload[base + j];
                code += String(b >> 4) + String(b & 0x0f);
            }
            codes[i] = code;
        }
        return codes;
    };

    return {
        kind: 'memory',

        createShare(input: CreateShareInput): Promise<string> {
            const nowMs = Date.now();
            purgeExpired(nowMs);

            const expiresInSeconds = EXPIRY_SECONDS[input.expiresIn];
            const expiresAtMs = nowMs + expiresInSeconds * 1000;
            const payload = encodeShareBinaryPayload({
                bcdCodes: input.bcdCodes,
                digits: input.digits,
                period: input.period,
                firstCodeTimestamp: input.firstCodeTimestamp,
                burnAfterReading: input.burnAfterReading,
                allowRevoke: input.allowRevoke,
                expiresAt: expiresAtMs,
            });
            const entryBytes = payload.byteLength + MEMORY_DATA_OVERHEAD_BYTES;
            if (entryBytes > maxBytes) {
                return Promise.reject(new Error('Share entry exceeds memory store capacity'));
            }

            evictIfNeeded(entryBytes);

            for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
                const id = generateId();
                if (dataMap.has(id) || statusMap.has(id)) continue;

                const version = nextVersion++;
                dataMap.set(id, { payload, bytes: entryBytes, expiresAtMs, version });
                totalBytes += entryBytes;
                expiryHeap.push({ id, kind: 'data', expiresAtMs, version });
                return Promise.resolve(id);
            }

            return Promise.reject(new Error('Could not allocate a unique share ID'));
        },

        consumeShare(id: string): Promise<ConsumeShareResult> {
            const nowMs = Date.now();
            const nowSeconds = Math.floor(nowMs / 1000);
            const record = dataMap.get(id);

            if (!record || record.expiresAtMs <= nowMs) {
                if (record) deleteData(id, record);
                const marker = statusMap.get(id);
                if (marker && marker.expiresAtMs > nowMs) {
                    return Promise.resolve({ status: marker.status });
                }
                if (marker) deleteStatus(id, marker);
                return Promise.resolve({ status: 'not_found' });
            }

            const { payload } = record;
            const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
            const flags = payload[4];
            const burnAfterReading = (flags & FLAG_BURN_AFTER_READING) !== 0;
            const allowRevoke = (flags & FLAG_ALLOW_REVOKE) !== 0;
            const digits = payload[5];
            const period = payload[6];
            const firstCodeTimestamp = Number(view.getBigUint64(8, false));
            const expiresAtMs = Number(view.getBigUint64(16, false));
            const codeCount = view.getUint32(24, false);

            const currentPeriodStart = Math.floor(nowSeconds / period) * period;
            const currentIndex = Math.floor((currentPeriodStart - firstCodeTimestamp) / period);

            if (currentIndex < 0 || currentIndex >= codeCount) {
                if (currentIndex >= codeCount) {
                    deleteData(id, record);
                }
                return Promise.resolve({ status: 'out_of_sync' });
            }

            const windowCount = burnAfterReading
                ? Math.max(10, Math.ceil(180 / period))
                : 2;
            const take = Math.min(windowCount, codeCount - currentIndex);
            const stride = digits / 2;
            const codes = decodeBcdSlice(payload, HEADER_SIZE + currentIndex * stride, take, stride);

            if (burnAfterReading) {
                deleteData(id, record);
                if (record.expiresAtMs > nowMs) {
                    setStatus(id, 'burned', record.expiresAtMs);
                }
            }

            const validUntilSeconds = currentPeriodStart + period;
            return Promise.resolve({
                status: 'ok',
                data: {
                    code: codes[0],
                    digits,
                    period,
                    remainingSeconds: Math.max(1, validUntilSeconds - nowSeconds),
                    validFrom: new Date(currentPeriodStart * 1000).toISOString(),
                    validUntil: new Date(validUntilSeconds * 1000).toISOString(),
                    codes,
                    firstCodeTimestamp: currentPeriodStart,
                    burnAfterReading,
                    allowRevoke,
                    expiresAt: new Date(expiresAtMs).toISOString(),
                },
            });
        },

        revokeShare(id: string): Promise<RevokeShareResult> {
            const nowMs = Date.now();
            const record = dataMap.get(id);

            if (!record || record.expiresAtMs <= nowMs) {
                if (record) deleteData(id, record);
                const marker = statusMap.get(id);
                if (marker && marker.expiresAtMs > nowMs) {
                    return Promise.resolve({
                        status: marker.status === 'revoked' ? 'already_revoked' : 'burned',
                    });
                }
                if (marker) deleteStatus(id, marker);
                return Promise.resolve({ status: 'not_found' });
            }

            const allowRevoke = (record.payload[4] & FLAG_ALLOW_REVOKE) !== 0;
            if (!allowRevoke) {
                return Promise.resolve({ status: 'revoke_disabled' });
            }

            deleteData(id, record);
            setStatus(id, 'revoked', record.expiresAtMs);
            return Promise.resolve({ status: 'revoked' });
        },

        close(): Promise<void> {
            clearInterval(cleanupTimer);
            return Promise.resolve();
        },
    };
}

// ---------------------------------------------------------------------------
// Redis Backend (100% wire-compatible OTP2 + GETRANGE + v1 JSON fallback)
// ---------------------------------------------------------------------------
const CREATE_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 1 or redis.call('EXISTS', KEYS[2]) == 1 then
    return 0
end

redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return 1
`;

const CONSUME_SCRIPT = `
local function read_u64(s, start_idx)
    local v = 0
    for i = start_idx, start_idx + 7 do
        v = v * 256 + string.byte(s, i)
    end
    return v
end

local function read_u32(s, start_idx)
    local b1, b2, b3, b4 = string.byte(s, start_idx, start_idx + 3)
    return ((b1 * 256 + b2) * 256 + b3) * 256 + b4
end

local hdr = redis.call('GETRANGE', KEYS[1], 0, 27)

if #hdr == 0 then
    local marker = redis.call('GET', KEYS[2])
    if marker == 'revoked' then
        return {4}
    end
    if marker then
        return {1}
    end
    return {0}
end

local nowSeconds = tonumber(ARGV[1])

if #hdr == 28 and string.sub(hdr, 1, 4) == 'OTP2' then
    local flags = string.byte(hdr, 5)
    local burnAfterReading = (flags % 2) == 1
    local allowRevoke = (math.floor(flags / 2) % 2) == 1
    local digits = string.byte(hdr, 6)
    local period = string.byte(hdr, 7)
    local firstCodeTimestamp = read_u64(hdr, 9)
    local expiresAt = read_u64(hdr, 17)
    local codeCount = read_u32(hdr, 25)

    local currentPeriodStart = math.floor(nowSeconds / period) * period
    local currentIndex = math.floor((currentPeriodStart - firstCodeTimestamp) / period)

    if currentIndex < 0 or currentIndex >= codeCount then
        if currentIndex >= codeCount then
            redis.call('DEL', KEYS[1])
        end
        return {3}
    end

    local windowCount = 2
    if burnAfterReading then
        windowCount = math.max(10, math.ceil(180 / period))
    end
    local take = math.min(windowCount, codeCount - currentIndex)
    local stride = digits / 2
    local startByte = 28 + currentIndex * stride
    local endByte = startByte + take * stride - 1
    local slice = redis.call('GETRANGE', KEYS[1], startByte, endByte)

    if #slice ~= take * stride then
        return {3}
    end

    local parts = {}
    if stride == 3 then
        for i = 0, take - 1 do
            local o = i * 3 + 1
            local b1, b2, b3 = string.byte(slice, o, o + 2)
            parts[i + 1] = string.format('%02x%02x%02x', b1, b2, b3)
        end
    else
        for i = 0, take - 1 do
            local o = i * 4 + 1
            local b1, b2, b3, b4 = string.byte(slice, o, o + 3)
            parts[i + 1] = string.format('%02x%02x%02x%02x', b1, b2, b3, b4)
        end
    end

    if burnAfterReading then
        local ttl = redis.call('PTTL', KEYS[1])
        redis.call('DEL', KEYS[1])
        if ttl > 0 then
            redis.call('SET', KEYS[2], '1', 'PX', ttl)
        end
    end

    return {
        2,
        table.concat(parts, ','),
        tostring(digits),
        tostring(period),
        tostring(currentPeriodStart),
        burnAfterReading and '1' or '0',
        allowRevoke and '1' or '0',
        tostring(expiresAt),
    }
end

local raw = redis.call('GET', KEYS[1])
if not raw then
    return {0}
end

local share = cjson.decode(raw)
local period = tonumber(share.period)
local firstCodeTimestamp = tonumber(share.firstCodeTimestamp)
local currentPeriodStart = math.floor(nowSeconds / period) * period
local currentIndex = math.floor((currentPeriodStart - firstCodeTimestamp) / period)
local totalCodes = #share.codes

if currentIndex < 0 or currentIndex >= totalCodes then
    if currentIndex >= totalCodes then
        redis.call('DEL', KEYS[1])
    end
    return {3}
end

local burnAfterReading = share.burnAfterReading == true
local allowRevoke = share.allowRevoke == true
local windowCount = 2
if burnAfterReading then
    windowCount = math.max(10, math.ceil(180 / period))
end
local take = math.min(windowCount, totalCodes - currentIndex)
local parts = {}
for i = 1, take do
    parts[i] = share.codes[currentIndex + i]
end

local digits = #parts[1]

if burnAfterReading then
    local ttl = redis.call('PTTL', KEYS[1])
    redis.call('DEL', KEYS[1])
    if ttl > 0 then
        redis.call('SET', KEYS[2], '1', 'PX', ttl)
    end
end

return {
    2,
    table.concat(parts, ','),
    tostring(digits),
    tostring(period),
    tostring(currentPeriodStart),
    burnAfterReading and '1' or '0',
    allowRevoke and '1' or '0',
    tostring(share.expiresAt),
}
`;

const REVOKE_SCRIPT = `
local hdr = redis.call('GETRANGE', KEYS[1], 0, 27)

if #hdr == 0 then
    local marker = redis.call('GET', KEYS[2])
    if marker == 'revoked' then
        return 4
    end
    if marker then
        return 1
    end
    return 0
end

local allowRevoke = false
if #hdr == 28 and string.sub(hdr, 1, 4) == 'OTP2' then
    local flags = string.byte(hdr, 5)
    allowRevoke = (math.floor(flags / 2) % 2) == 1
else
    local raw = redis.call('GET', KEYS[1])
    if raw then
        local share = cjson.decode(raw)
        allowRevoke = share.allowRevoke == true
    end
end

if not allowRevoke then
    return 5
end

local ttl = redis.call('PTTL', KEYS[1])
redis.call('DEL', KEYS[1])

if ttl > 0 then
    redis.call('SET', KEYS[2], 'revoked', 'PX', ttl)
end

return 2
`;

function normalizeRedisError(error: unknown): never {
    if (error instanceof ShareStoreTimeoutError) {
        throw error;
    }
    if (
        error instanceof AbortError
        || error instanceof ConnectionTimeoutError
        || error instanceof SocketTimeoutError
        || error instanceof TimeoutError
        || (
            error instanceof Error
            && (error.name === 'AbortError' || error.name === 'TimeoutError')
        )
    ) {
        throw new ShareStoreTimeoutError();
    }

    throw error;
}

function withCommandTimeout<T>(promise: Promise<T>, timeoutMs = REDIS_TIMEOUT_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new ShareStoreTimeoutError());
        }, timeoutMs);
        Deno.unrefTimer(timer);

        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (err) => {
                clearTimeout(timer);
                reject(err);
            },
        );
    });
}

function dataKey(id: string): string {
    return `otp-share:{${id}}:data`;
}

function statusKey(id: string): string {
    return `otp-share:{${id}}:burned`;
}

export function createRedisShareStore(url: string): ShareStoreBackend {
    const client = createClient({
        url,
        disableOfflineQueue: true,
        socket: {
            connectTimeout: REDIS_TIMEOUT_MS,
            reconnectStrategy: false,
        },
    });

    client.on('error', (error: unknown) => {
        console.error('Redis error:', error);
    });

    let connectPromise: Promise<void> | null = null;

    async function getClient() {
        if (connectPromise) {
            await connectPromise;
        } else if (!client.isOpen) {
            connectPromise = client
                .connect()
                .then(() => undefined)
                .finally(() => {
                    connectPromise = null;
                });
            await connectPromise;
        }
        return client;
    }

    return {
        kind: 'redis',

        async createShare(input: CreateShareInput): Promise<string> {
            let redis: Awaited<ReturnType<typeof getClient>>;
            try {
                redis = await getClient();
            } catch (error) {
                normalizeRedisError(error);
            }

            const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
            const expiresInSeconds = EXPIRY_SECONDS[input.expiresIn];
            const expiresAt = Date.now() + expiresInSeconds * 1000;
            const rawBytes = encodeShareBinaryPayload({
                bcdCodes: input.bcdCodes,
                digits: input.digits,
                period: input.period,
                firstCodeTimestamp: input.firstCodeTimestamp,
                burnAfterReading: input.burnAfterReading,
                allowRevoke: input.allowRevoke,
                expiresAt,
            });
            const payload = Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);

            for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
                const id = generateId();
                let result: unknown;

                try {
                    result = await withCommandTimeout(
                        timedRedis.eval(CREATE_SCRIPT, {
                            keys: [dataKey(id), statusKey(id)],
                            arguments: [payload, String(expiresInSeconds)],
                        }),
                    );
                } catch (error) {
                    normalizeRedisError(error);
                }

                if (Number(result) === 1) return id;
            }

            throw new Error('Could not allocate a unique share ID');
        },

        async consumeShare(id: string): Promise<ConsumeShareResult> {
            const nowSeconds = Math.floor(Date.now() / 1000);
            let result: unknown;

            try {
                const redis = await getClient();
                const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
                result = await withCommandTimeout(
                    timedRedis.eval(CONSUME_SCRIPT, {
                        keys: [dataKey(id), statusKey(id)],
                        arguments: [String(nowSeconds)],
                    }),
                );
            } catch (error) {
                normalizeRedisError(error);
            }

            if (!Array.isArray(result)) {
                throw new Error('Unexpected Redis consume result');
            }

            const status = Number(result[0]);
            if (status === 0) return { status: 'not_found' };
            if (status === 1) return { status: 'burned' };
            if (status === 3) return { status: 'out_of_sync' };
            if (status === 4) return { status: 'revoked' };

            if (status !== 2 || typeof result[1] !== 'string') {
                throw new Error('Unexpected Redis consume status');
            }

            const codes = result[1].split(',');
            const digits = Number(result[2]);
            const period = Number(result[3]);
            const currentPeriodStart = Number(result[4]);
            const burnAfterReading = result[5] === '1';
            const allowRevoke = result[6] === '1';
            const expiresAtMs = Number(result[7]);
            const validUntilSeconds = currentPeriodStart + period;
            const remainingSeconds = Math.max(1, validUntilSeconds - nowSeconds);

            return {
                status: 'ok',
                data: {
                    code: codes[0],
                    digits,
                    period,
                    remainingSeconds,
                    validFrom: new Date(currentPeriodStart * 1000).toISOString(),
                    validUntil: new Date(validUntilSeconds * 1000).toISOString(),
                    codes,
                    firstCodeTimestamp: currentPeriodStart,
                    burnAfterReading,
                    allowRevoke,
                    expiresAt: new Date(expiresAtMs).toISOString(),
                },
            };
        },

        async revokeShare(id: string): Promise<RevokeShareResult> {
            let result: unknown;

            try {
                const redis = await getClient();
                const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
                result = await withCommandTimeout(
                    timedRedis.eval(REVOKE_SCRIPT, {
                        keys: [dataKey(id), statusKey(id)],
                        arguments: [],
                    }),
                );
            } catch (error) {
                normalizeRedisError(error);
            }

            const status = Number(result);
            if (status === 2) return { status: 'revoked' };
            if (status === 4) return { status: 'already_revoked' };
            if (status === 1) return { status: 'burned' };
            if (status === 5) return { status: 'revoke_disabled' };
            return { status: 'not_found' };
        },

        async close() {
            if (client.isOpen) {
                await client.quit();
            }
        },
    };
}

export function createDefaultShareStore(): ShareStoreBackend {
    const redisUrl = Deno.env.get('REDIS_URL')?.trim();
    if (redisUrl) {
        return createRedisShareStore(redisUrl);
    }
    return createMemoryShareStore();
}
