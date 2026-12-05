/** Version of the package, injected at build time from package.json. */
declare const __URBAN_BPMN_VERSION__: string;

/** Inline CSS imports (vite `?inline` query). */
declare module '*.css?inline' {
  const css: string;
  export default css;
}

/** bpmn-moddle publishes its types under `bpmn-moddle/types` only. */
declare module 'bpmn-moddle' {
  export const BpmnModdle: new (packages?: Record<string, unknown>) => unknown;
}
