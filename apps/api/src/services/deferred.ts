/**
 * Runs `fn` after the current stack clears so HTTP responses return before long work.
 */
export function runDeferred(fn: () => Promise<void>): void {
  setImmediate(() => {
    fn().catch((err) => {
      console.error("[deferred]", err);
    });
  });
}
