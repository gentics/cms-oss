/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** CMS group id that "Request construct" creates its task for (`.env.example`); without it, nothing is requested. */
    readonly VITE_CONSTRUCT_REQUEST_GROUP_ID?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
