import { customAlphabet } from 'nanoid';
import { createClient } from 'redis';
import type { Digits } from '@/components/TOTPCard/types';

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

// OTP2 binary format (single Redis String key):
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
const MAGIC_BYTES = Buffer.from('OTP2', 'ascii');
const FLAG_BURN_AFTER_READING = 0x01;
const FLAG_ALLOW_REVOKE = 0x02;

export class ShareStoreTimeoutError extends Error {
    constructor() {
        super('Share store timed out');
        this.name = 'ShareStoreTimeoutError';
    }
}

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

-- Legacy v1 JSON fallback for existing entries in Redis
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

type RedisClient = ReturnType<typeof createClient>;

interface RedisState {
    client: RedisClient;
    connectPromise: Promise<void> | null;
}

type GlobalWithRedis = typeof globalThis & {
    __otpShareRedis?: RedisState;
};

function createRedisState(): RedisState {
    const client = createClient({
        url: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
        disableOfflineQueue: true,
        socket: {
            connectTimeout: REDIS_TIMEOUT_MS,
            reconnectStrategy: false,
        },
    });

    client.on('error', (error) => {
        console.error('Redis error:', error);
    });

    return { client, connectPromise: null };
}

function normalizeRedisError(error: unknown): never {
    if (
        error instanceof Error
        && (error.name === 'AbortError' || error.name === 'TimeoutError')
    ) {
        throw new ShareStoreTimeoutError();
    }

    throw error;
}

const globalWithRedis = globalThis as GlobalWithRedis;
const redisState = globalWithRedis.__otpShareRedis ?? createRedisState();
globalWithRedis.__otpShareRedis = redisState;

async function getRedis(): Promise<RedisClient> {
    if (!redisState.client.isOpen) {
        redisState.connectPromise ??= redisState.client
            .connect()
            .then(() => undefined)
            .finally(() => {
                redisState.connectPromise = null;
            });

        await redisState.connectPromise;
    }

    return redisState.client;
}

function dataKey(id: string): string {
    return `otp-share:{${id}}:data`;
}

function statusKey(id: string): string {
    return `otp-share:{${id}}:burned`;
}

export function parseExpiresIn(value: unknown): ExpiresIn | null {
    if (typeof value !== 'string') return null;
    return Object.hasOwn(EXPIRY_SECONDS, value) ? value as ExpiresIn : null;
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
}): Buffer {
    const stride = input.digits / 2;
    const codeCount = input.bcdCodes.byteLength / stride;
    const buffer = Buffer.allocUnsafe(HEADER_SIZE + input.bcdCodes.byteLength);

    MAGIC_BYTES.copy(buffer, 0);
    buffer[4] = (input.burnAfterReading ? FLAG_BURN_AFTER_READING : 0)
        | (input.allowRevoke ? FLAG_ALLOW_REVOKE : 0);
    buffer[5] = input.digits;
    buffer[6] = input.period;
    buffer[7] = 0;
    buffer.writeBigUInt64BE(BigInt(input.firstCodeTimestamp), 8);
    buffer.writeBigUInt64BE(BigInt(input.expiresAt), 16);
    buffer.writeUInt32BE(codeCount, 24);
    Buffer.from(input.bcdCodes.buffer, input.bcdCodes.byteOffset, input.bcdCodes.byteLength)
        .copy(buffer, HEADER_SIZE);

    return buffer;
}

export async function createShare(input: {
    bcdCodes: Uint8Array;
    digits: Digits;
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    allowRevoke: boolean;
    expiresIn: ExpiresIn;
}): Promise<string> {
    const redis = await getRedis();
    const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
    const expiresInSeconds = EXPIRY_SECONDS[input.expiresIn];
    const expiresAt = Date.now() + expiresInSeconds * 1000;
    const payload = encodeShareBinaryPayload({
        bcdCodes: input.bcdCodes,
        digits: input.digits,
        period: input.period,
        firstCodeTimestamp: input.firstCodeTimestamp,
        burnAfterReading: input.burnAfterReading,
        allowRevoke: input.allowRevoke,
        expiresAt,
    });

    for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
        const id = generateId();
        let result: unknown;

        try {
            result = await timedRedis.eval(CREATE_SCRIPT, {
                keys: [dataKey(id), statusKey(id)],
                arguments: [payload, String(expiresInSeconds)],
            });
        } catch (error) {
            normalizeRedisError(error);
        }

        if (Number(result) === 1) return id;
    }

    throw new Error('Could not allocate a unique share ID');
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

export async function consumeShare(id: string): Promise<ConsumeShareResult> {
    const redis = await getRedis();
    const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
    const nowSeconds = Math.floor(Date.now() / 1000);
    let result: unknown;

    try {
        result = await timedRedis.eval(CONSUME_SCRIPT, {
            keys: [dataKey(id), statusKey(id)],
            arguments: [String(nowSeconds)],
        });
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
}

export type RevokeShareResult =
    | { status: 'revoked' }
    | { status: 'not_found' | 'burned' | 'already_revoked' | 'revoke_disabled' };

export async function revokeShare(id: string): Promise<RevokeShareResult> {
    const redis = await getRedis();
    const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
    let result: unknown;

    try {
        result = await timedRedis.eval(REVOKE_SCRIPT, {
            keys: [dataKey(id), statusKey(id)],
            arguments: [],
        });
    } catch (error) {
        normalizeRedisError(error);
    }

    const status = Number(result);
    if (status === 2) return { status: 'revoked' };
    if (status === 4) return { status: 'already_revoked' };
    if (status === 1) return { status: 'burned' };
    if (status === 5) return { status: 'revoke_disabled' };
    return { status: 'not_found' };
}
