const drafts = new Map<string, string>();

export const getDraft = (key: string) => drafts.get(key) ?? "";

export function saveDraft(key: string, text: string) {
  if (text) drafts.set(key, text);
  else drafts.delete(key);
}

export function restoreDraft(key: string, unsent: string): string {
  const typed = getDraft(key);
  const text = typed && unsent ? `${unsent}\n${typed}` : unsent || typed;
  saveDraft(key, text);
  return text;
}
