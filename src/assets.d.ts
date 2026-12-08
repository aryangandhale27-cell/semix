declare module '*.jpg' {
  const source: string;
  export default source;
}

declare module '*.png' {
  const source: string;
  export default source;
}

interface ImportMetaEnv {
  readonly PROD: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
