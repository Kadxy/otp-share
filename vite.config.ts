import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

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
            '/api': 'http://127.0.0.1:3002',
            '/view': 'http://127.0.0.1:3002',
            '/s': {
                target: 'http://127.0.0.1:3002',
                bypass(req) {
                    const accept = req.headers.accept ?? '';
                    const hasFormat = (req.url ?? '').includes('format=');
                    if (req.method === 'GET' && !hasFormat && accept.includes('text/html')) {
                        return '/index.html';
                    }
                },
            },
        },
    },
});
