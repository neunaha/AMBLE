import type { SpecFragment } from "../interfaces/index.js";

export type ChangeSet = ReadonlyMap<string, SpecFragment>;

export function createChangeSet(
  entries: readonly { featureName: string; fragment: SpecFragment }[],
): ChangeSet {
  const inner = new Map(entries.map((e) => [e.featureName, e.fragment]));
  return {
    get size() {
      return inner.size;
    },
    get(key: string) {
      return inner.get(key);
    },
    has(key: string) {
      return inner.has(key);
    },
    forEach(
      cb: (
        value: SpecFragment,
        key: string,
        map: ReadonlyMap<string, SpecFragment>,
      ) => void,
      thisArg?: unknown,
    ) {
      inner.forEach(cb as (value: SpecFragment, key: string) => void, thisArg);
    },
    entries() {
      return inner.entries();
    },
    keys() {
      return inner.keys();
    },
    values() {
      return inner.values();
    },
    [Symbol.iterator]() {
      return inner[Symbol.iterator]();
    },
  };
}
