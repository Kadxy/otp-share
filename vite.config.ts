import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { prefersPlainText } from './src/lib/http-format.ts';

export default defineConfig({
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    worker: {
        format: 'es',
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        target: 'es2022',
    },
    server: {
        port: 3000,
        proxy: {
            '/api/': {
                target: 'http://127.0.0.1:3002',
                changeOrigin: false,
            },
            '^/view(?:/|$)': {
                target: 'http://127.0.0.1:3002',
                changeOrigin: false,
            },
            '/s/': {
                target: 'http://127.0.0.1:3002',
                changeOrigin: false,
                bypass(req) {
                    if (req.method !== 'GET' && req.method !== 'HEAD') {
                        return undefined;
                    }
                    const parsed = new URL(req.url ?? '/', 'http://localhost');
                    if (parsed.searchParams.has('format')) {
                        return undefined;
                    }
                    const accept = req.headers.accept ?? null;
                    if (req.method === 'GET' && prefersPlainText(accept, 'text/html')) {
                        return undefined;
                    }
                    return '/index.html';
                },
            },
        },
    },
});
