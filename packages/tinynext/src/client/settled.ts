/** A promise whose value `use` has at once. */
export function Settled<T>(this: unknown, value: T) {
  return Object.assign(Promise.resolve(value), { status: "fulfilled", value });
}
