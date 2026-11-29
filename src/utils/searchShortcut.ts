export interface ShortcutEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  targetTagName?: string;
  isContentEditable?: boolean;
}

export function shouldTriggerSearchShortcut(event: ShortcutEventLike): boolean {
  const keyLower = event.key.toLowerCase();
  const tag = (event.targetTagName || '').toUpperCase();
  const isTypingField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(event.isContentEditable);

  if ((event.metaKey || event.ctrlKey) && !event.altKey && keyLower === 'k') {
    return true;
  }

  if (event.key !== '/') return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isTypingField) return false;
  return true;
}
