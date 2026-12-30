import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { UiProvider } from '@shared/components/ui/provider';
import { createQueryClient } from '@shared/helper/queryClient/queryClient';

import App from './App.tsx';

import '@shared/index.css';

const queryClient = createQueryClient();

// Toasts start below the topbar (48 px) and a set's template bar (52 px) with a gap of 12 px, so that they never cover
// the bars' buttons (Check, Publish, Save; decided 2026-12-22).
const TOAST_TOP = 48 + 52 + 12;

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <UiProvider toastTop={TOAST_TOP}>
                <App />
            </UiProvider>
        </QueryClientProvider>
    </StrictMode>,
);
