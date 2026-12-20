export type Lane =
  | "unit"
  | "integration"
  | "component"
  | "runtime"
  | "compat"
  | "package"
  | "check"
  | "e2e"
  | "scripted-recorder"
  | "e2e-port";

export declare const lanes: Readonly<
  Record<Lane, { readonly root: string; readonly endings: readonly string[] }>
>;

export declare const outsideTheLanes: readonly string[];

export declare function isTestFile(file: string): boolean;

export declare function laneOf(file: string): Lane | undefined;

export declare function laneFiles(...names: Lane[]): {
  include: string[];
  exclude: string[];
};
