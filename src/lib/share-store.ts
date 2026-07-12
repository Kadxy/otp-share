import { customAlphabet } from 'nanoid';
import { createClient } from 'redis';

const generateId = customAlphabet(
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    7,
);

const EXPIRY_SECONDS = {
    '1h': 60 * 60,
    '12h': 12 * 60 * 60,
    '24h': 24 * 60 * 60,
    '3d': 3 * 24 * 60 * 60,
} as const;

const MAX_ID_ATTEMPTS = 10;
const REDIS_TIMEOUT_MS = 5_000;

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
local raw = redis.call('GET', KEYS[1])

if not raw then
    if redis.call('EXISTS', KEYS[2]) == 1 then
        return {1}
    end

    return {0}
end

local share = cjson.decode(raw)
local period = tonumber(share.period)
local firstCodeTimestamp = tonumber(share.firstCodeTimestamp)
local currentPeriodStart = math.floor(tonumber(ARGV[1]) / period) * period
local currentIndex = math.floor((currentPeriodStart - firstCodeTimestamp) / period)

if currentIndex < 0 or currentIndex >= #share.codes then
    if currentIndex >= #share.codes then
        redis.call('DEL', KEYS[1])
    end

    return {3}
end

if share.burnAfterReading == true then
    local ttl = redis.call('PTTL', KEYS[1])
    redis.call('DEL', KEYS[1])

    if ttl > 0 then
        redis.call('SET', KEYS[2], '1', 'PX', ttl)
    end
end

return {2, raw, tostring(currentPeriodStart), tostring(currentIndex)}
`;

export type ExpiresIn = keyof typeof EXPIRY_SECONDS;

interface StoredShare {
    codes: string[];
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    expiresAt: number;
}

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

function burnedKey(id: string): string {
    return `otp-share:{${id}}:burned`;
}

export function parseExpiresIn(value: unknown): ExpiresIn | null {
    if (typeof value !== 'string') return null;
    return Object.hasOwn(EXPIRY_SECONDS, value) ? value as ExpiresIn : null;
}

export function getExpirySeconds(expiresIn: ExpiresIn): number {
    return EXPIRY_SECONDS[expiresIn];
}

export async function createShare(input: {
    codes: string[];
    period: number;
    firstCodeTimestamp: number;
    burnAfterReading: boolean;
    expiresIn: ExpiresIn;
}): Promise<string> {
    const redis = await getRedis();
    const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
    const expiresInSeconds = EXPIRY_SECONDS[input.expiresIn];
    const share: StoredShare = {
        codes: input.codes,
        period: input.period,
        firstCodeTimestamp: input.firstCodeTimestamp,
        burnAfterReading: input.burnAfterReading,
        expiresAt: Date.now() + expiresInSeconds * 1000,
    };
    const payload = JSON.stringify(share);

    for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
        const id = generateId();
        let result: unknown;

        try {
            result = await timedRedis.eval(CREATE_SCRIPT, {
                keys: [dataKey(id), burnedKey(id)],
                arguments: [payload, String(expiresInSeconds)],
            });
        } catch (error) {
            normalizeRedisError(error);
        }

        if (Number(result) === 1) return id;
    }

    throw new Error('Could not allocate a unique share ID');
}

export type ConsumeShareResult =
    | {
        status: 'ok';
        data: {
            codes: string[];
            period: number;
            firstCodeTimestamp: number;
            burnAfterReading: boolean;
            expiresAt: string;
        };
    }
    | { status: 'not_found' | 'burned' | 'out_of_sync' };

export async function consumeShare(id: string): Promise<ConsumeShareResult> {
    const redis = await getRedis();
    const timedRedis = redis.withAbortSignal(AbortSignal.timeout(REDIS_TIMEOUT_MS));
    let result: unknown;

    try {
        result = await timedRedis.eval(CONSUME_SCRIPT, {
            keys: [dataKey(id), burnedKey(id)],
            arguments: [String(Math.floor(Date.now() / 1000))],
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

    if (status !== 2 || typeof result[1] !== 'string') {
        throw new Error('Unexpected Redis consume status');
    }

    const share = JSON.parse(result[1]) as StoredShare;
    const currentPeriodStart = Number(result[2]);
    const currentIndex = Number(result[3]);
    const codes = share.burnAfterReading
        ? share.codes.slice(currentIndex, currentIndex + Math.ceil(180 / share.period))
        : share.codes.slice(currentIndex);

    return {
        status: 'ok',
        data: {
            codes,
            period: share.period,
            firstCodeTimestamp: currentPeriodStart,
            burnAfterReading: share.burnAfterReading,
            expiresAt: new Date(share.expiresAt).toISOString(),
        },
    };
}
