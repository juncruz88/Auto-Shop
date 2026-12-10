export type SafetyGateResult =
  | { ok: true }
  | { ok: false; error: string };

function snapshotFailure(error: unknown): string {
  const reason =
    error instanceof Error && error.message
      ? error.message
      : 'Local snapshot storage is unavailable.';
  return `Could not save a safety snapshot: ${reason} The current shop was not replaced.`;
}

/**
 * Saves a safety snapshot before replacing shop data. If the snapshot cannot
 * be written, the replacement is skipped and the caller receives the message
 * to show. This keeps every restore and reset path behind the same gate.
 */
export async function runWithSafetySnapshot(
  takeSnapshot: () => Promise<unknown>,
  replace: () => void | Promise<void>,
): Promise<SafetyGateResult> {
  try {
    await takeSnapshot();
  } catch (error) {
    return { ok: false, error: snapshotFailure(error) };
  }

  await replace();
  return { ok: true };
}
