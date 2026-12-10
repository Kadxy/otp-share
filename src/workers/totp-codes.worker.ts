/// <reference lib="webworker" />

import { calculateCodesBcd, type BatchTotpInput } from '@/lib/fast-totp';

interface WorkerRequest extends BatchTotpInput {
    id: number;
}

type WorkerResponse =
    | { id: number; ok: true; buffer: ArrayBuffer; byteOffset: number; byteLength: number }
    | { id: number; ok: false; error: string };

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
    const { id, ...input } = event.data;
    try {
        const bytes = calculateCodesBcd(input);
        const copy = bytes.slice();
        const response: WorkerResponse = {
            id,
            ok: true,
            buffer: copy.buffer,
            byteOffset: copy.byteOffset,
            byteLength: copy.byteLength,
        };
        self.postMessage(response, [copy.buffer]);
    } catch (error) {
        const response: WorkerResponse = {
            id,
            ok: false,
            error: error instanceof Error ? error.message : 'CODE_GENERATION_FAILED',
        };
        self.postMessage(response);
    }
});
