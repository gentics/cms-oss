import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    plugins: [
        react(),

        // As in the apps, so ui.css compiles in tests.
        tailwindcss(),
    ],

    resolve: {
        alias: {
            '@shared': path.resolve(import.meta.dirname, './src'),
        },
    },

    test: {
        globals: true,

        include: ['src/**/*.test.{ts,tsx}'],

        // React components need a browser-like environment.
        environment: 'jsdom',

        setupFiles: ['./src/test/setup.ts'],

        // Let Vitest understand imported CSS.
        css: true,

        coverage: {
            provider: 'v8',

            reporter: ['text', 'html', 'lcov'],

            exclude: [
                'src/test/**',
                '**/*.d.ts',
            ],
        },
    },
});
