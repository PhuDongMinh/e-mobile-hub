// k6 exposes console, but @types/k6 does not declare it. Do not enable Node/DOM APIs.
declare const console: {
  log(...values: unknown[]): void;
  error(...values: unknown[]): void;
};
