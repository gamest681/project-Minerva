/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_NODE_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
