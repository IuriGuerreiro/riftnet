export function withRequestError(set: (state: { error: string | null }) => void) {
  return async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    try {
      const result = await action();
      set({ error: null });
      return result;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  };
}
