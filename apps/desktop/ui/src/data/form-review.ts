export interface FormReview {
  first: ReadonlyArray<readonly [string, string?]>; allows: ReadonlyArray<readonly [string, string?]>;
  runs: ReadonlyArray<{ what: string; command: string }>; checked: ReadonlyArray<readonly [string, string?]>;
  details: ReadonlyArray<readonly [string, string?]>; files: readonly string[];
}
