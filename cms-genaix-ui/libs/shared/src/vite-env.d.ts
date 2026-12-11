/// <reference types="vite/client" />

// Variables read by the library; each app that builds it sets them in its own `.env` (`.env.example`).
interface ImportMetaEnv {
    /** Same-origin path of the GenAIx proxy; defaults to `/rest/proxy/genaix` (`.env.example`). */
    readonly VITE_GENAIX_API_BASE?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
