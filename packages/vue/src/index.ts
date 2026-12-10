import {
  defineComponent,
  getCurrentInstance,
  getCurrentScope,
  inject,
  onScopeDispose,
  provide,
  shallowReactive,
  shallowReadonly,
  watch,
  type DefineComponent,
  type InjectionKey,
} from "vue";
import {
  createAyme,
  type Ayme,
  type AymeOptions,
  type AymeWebMcp,
} from "@ayme-dev/ayme";
import {
  getStartedAyme,
  sameRuntimeOptions,
  snapshotRuntimeOptions,
  type PageObjectConstructor,
} from "@ayme-dev/ayme/internal";
import { providerProps } from "./providerProps";

export type { AymeWebMcpPublicationStatus } from "@ayme-dev/ayme";
/** The options of `createAyme`, passed to it unchanged. */
export type UseAymeOptions = AymeOptions;
const runtimeKey: InjectionKey<Ayme> = Symbol("ayme runtime");

function inheritedRuntime() {
  return getCurrentInstance() ? inject(runtimeKey, undefined) : undefined;
}

function ownRuntime(options: UseAymeOptions = {}) {
  const runtime = createAyme(options);
  // A render session starts nothing.
  onScopeDispose(runtime.start());
  if (getCurrentInstance()) provide(runtimeKey, runtime);
  return runtime;
}

export type UseAymeResult = {
  /** The runtime session. */
  ayme: Ayme;
  /** The session's `webMCP` member, reactive and read-only. */
  webMCP: Readonly<Pick<AymeWebMcp, "publicationStatus" | "retryPublication">>;
};

function consumeRuntime(runtime: Ayme): UseAymeResult {
  const webMCP = shallowReactive({
    publicationStatus: runtime.webMCP.publicationStatus,
    retryPublication: runtime.webMCP.retryPublication,
  });
  const unsubscribe = runtime.webMCP.subscribe((status) => {
    webMCP.publicationStatus = status;
  });
  onScopeDispose(unsubscribe);
  return { ayme: runtime, webMCP: shallowReadonly(webMCP) };
}

// Annotated so the emitted declaration names only DefineComponent<Props>,
// which every Vue 3.2+ release accepts; the inferred type spells out the
// build-time Vue's full DefineComponent arity.
export const AymeProvider: DefineComponent<UseAymeOptions> = defineComponent({
  name: "AymeProvider",
  props: providerProps,
  setup(props, { slots }) {
    if (inheritedRuntime())
      throw new Error(
        "AymeProvider cannot be nested beneath another ayme runtime owner."
      );
    const snapshotOptions = () => snapshotRuntimeOptions(props);
    const options = snapshotOptions();
    ownRuntime(options);
    watch(
      snapshotOptions,
      (next) => {
        if (!sameRuntimeOptions(next, options))
          throw new Error(
            "The provider options changed while the provider was mounted."
          );
      },
      { flush: "sync" }
    );
    return () => slots.default?.();
  },
});

export function useAyme(options: UseAymeOptions = {}): UseAymeResult {
  if (!getCurrentScope())
    throw new Error("useAyme must be called within an active Vue effect scope");
  const inherited = inheritedRuntime();
  if (inherited && Object.values(options).some((value) => value !== undefined))
    throw new Error(
      "useAyme(options) received options beneath an existing AymeProvider or useAyme owner."
    );
  return consumeRuntime(inherited ?? ownRuntime(options));
}

export function usePageObject<T extends object>(
  model: PageObjectConstructor<T>
): T {
  if (!getCurrentScope())
    throw new Error(
      "usePageObject must be called within an active Vue effect scope"
    );
  // An owner's own scope does not inject what it provides, so the started
  // session stands in. Nothing starts on the server, where a consumer without
  // an injected owner gets an inert Page Object from a shared inert session.
  const runtime =
    inheritedRuntime() ??
    getStartedAyme() ??
    // eslint-disable-next-line watching/no-restricted-globals -- asks only whether this is the server
    (typeof window === "undefined"
      ? (inertSession ??= createAyme())
      : undefined);
  if (!runtime)
    throw new Error(
      "usePageObject requires useAyme() or an AymeProvider in this scope or an ancestor component."
    );
  const instance = runtime.pom.register(model);
  onScopeDispose(() => runtime.pom.unregister(model));
  return instance;
}

let inertSession: Ayme | undefined;
