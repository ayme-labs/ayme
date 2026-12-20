/** A Lane's name is a key of `lanes`; an unknown one throws where it is used. */
export declare const lanes: Readonly<
  Record<string, { readonly root: string; readonly endings: readonly string[] }>
>;

export declare const outsideTheLanes: readonly string[];

export declare function isTestFile(file: string): boolean;

export declare function laneOf(file: string): string | undefined;

export declare function laneFiles(...names: string[]): {
  include: string[];
  exclude: string[];
};
