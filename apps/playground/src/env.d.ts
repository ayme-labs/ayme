/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue";

  const component: DefineComponent<
    Record<string, never>,
    Record<string, never>,
    unknown
  >;
  export default component;
}

// The Inspector's external build ships no declarations: a Session serves it
// as a script, and nothing imports anything from it.
declare module "@ayme-dev/inspector/external";
