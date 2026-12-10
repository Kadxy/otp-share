import { calculateCodesBcd, type BatchTotpInput } from '@/lib/fast-totp';
import { uint8ArrayToBase64 } from '@/lib/share-codes';

interface WorkerSuccess {
    id: number;
    ok: true;
    buffer: ArrayBuffer;
    byteOffset: number;
    byteLength: number;
}

interface WorkerFailure {
    id: number;
    ok: false;
    error: string;
}

type WorkerResponse = WorkerSuccess | WorkerFailure;

export async function generateShareCodesBase64(
    input: BatchTotpInput,
    signal?: AbortSignal,
): Promise<string> {
    if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
    }

    if (typeof Worker === 'undefined') {
        const bytes = calculateCodesBcd(input);
        return uint8ArrayToBase64(bytes);
    }

    let worker: Worker;
    try {
        worker = new Worker(
            new URL('../workers/totp-codes.worker.ts', import.meta.url),
            { type: 'module' },
        );
    } catch {
        // Fallback when Worker creation is blocked by a strict CSP.
        const bytes = calculateCodesBcd(input);
        return uint8ArrayToBase64(bytes);
    }

    const bytes = await new Promise<Uint8Array>((resolve, reject) => {
        const cleanup = () => {
            signal?.removeEventListener('abort', handleAbort);
            worker.terminate();
        };

        const handleAbort = () => {
            cleanup();
            reject(new DOMException('Aborted', 'AbortError'));
        };

        signal?.addEventListener('abort', handleAbort, { once: true });

        worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
            const payload = event.data;
            cleanup();

            if (!payload.ok) {
                reject(new Error(payload.error));
                return;
            }

            resolve(new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength));
        });

        worker.addEventListener('messageerror', () => {
            cleanup();
            reject(new Error('Worker message deserialization failed'));
        });

        worker.addEventListener('error', (event) => {
            cleanup();
            reject(new Error(event.message || 'Worker calculation failed'));
        });

        worker.postMessage({ id: 1, ...input });
    });

    return uint8ArrayToBase64(bytes);
}
