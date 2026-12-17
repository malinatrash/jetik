import { useEffect, useState } from 'preact/hooks';

/** Minimal observable state container; components subscribe with `useStore`. */
export class Store<S> {
  private readonly listeners = new Set<() => void>();

  constructor(public state: S) {}

  protected set(patch: Partial<S>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export function useStore<S>(store: Store<S>): S {
  const [, rerender] = useState(0);
  const rendered = store.state;
  useEffect(() => {
    const update = () => rerender((n) => n + 1);
    // Effects run after the first paint: the state may have changed before this subscription.
    if (store.state !== rendered) update();
    return store.subscribe(update);
  }, [store]);
  return store.state;
}
