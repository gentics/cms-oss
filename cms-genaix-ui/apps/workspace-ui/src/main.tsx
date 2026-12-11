import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { UiProvider } from '@shared/components/ui/provider';
import { createQueryClient } from '@shared/helper/queryClient/queryClient';

import App from './App.tsx';

import '@shared/index.css';

const queryClient = createQueryClient();

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <UiProvider>
                <App />
            </UiProvider>
        </QueryClientProvider>
    </StrictMode>,
);
