/**
 * Runs the work for every item and waits for all of it, even when some fails, so a failure never
 * ends the process while other billed calls are still in flight.
 */
export async function forEveryBook<T, R>(
  items: T[],
  work: (item: T) => Promise<R>,
): Promise<{ results: R[]; failures: string[] }> {
  const settled = await Promise.allSettled(items.map(work));
  return {
    results: settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : [])),
    failures: settled.flatMap((s, i) =>
      s.status === "rejected" ? [`${label(items[i]!)}: ${s.reason instanceof Error ? s.reason.message : String(s.reason)}`] : [],
    ),
  };
}

function label(item: unknown): string {
  return typeof item === "string" ? item : ((item as { id?: string }).id ?? "book");
}
