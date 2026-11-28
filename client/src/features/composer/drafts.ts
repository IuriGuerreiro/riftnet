const drafts = new Map<string, string>();

export const getDraft = (key: string) => drafts.get(key) ?? "";

export function saveDraft(key: string, text: string) {
  if (text) drafts.set(key, text);
  else drafts.delete(key);
}
