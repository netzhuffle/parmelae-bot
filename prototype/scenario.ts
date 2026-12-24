export type Check =
  | { at: "model-actors"; equals: string[] }
  | { at: "reply-target" | "reply-text"; equals: string };

export const checks = [
  { at: "model-actors", equals: ["Bob", "Alice"] },
  { at: "reply-target", equals: "m2" },
  { at: "reply-text", equals: "I’ll remind you about the blue folder." },
] satisfies Check[];
