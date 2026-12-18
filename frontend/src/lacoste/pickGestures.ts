export type PickGesture = 'open' | 'record_all' | 'annul_all';

export function createPickGestures() {
  const pending = new Map<string, { count: number; timer: ReturnType<typeof setTimeout> }>();
  const interval = 380;

  return {
    click(key: string, event: MouseEvent, allowShortcuts: boolean, activate: (gesture: PickGesture) => void) {
      const previous = pending.get(key);
      clearTimeout(previous?.timer);
      const isKeyboard = event.detail === 0 && (!('pointerType' in event) || !event.pointerType);
      if (!allowShortcuts || isKeyboard) {
        pending.delete(key);
        activate('open');
        return;
      }

      const count = (previous?.count ?? 0) + 1;
      if (count === 3) {
        pending.delete(key);
        activate('annul_all');
        return;
      }
      pending.set(key, { count, timer: setTimeout(() => {
        pending.delete(key);
        activate(count === 2 ? 'record_all' : 'open');
      }, interval) });
    },
    clear() {
      for (const { timer } of pending.values()) clearTimeout(timer);
      pending.clear();
    },
  };
}
