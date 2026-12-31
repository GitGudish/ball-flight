/** A tiny event bus. `on` returns a function that removes the listener. */
export class Emitter {
  #listeners = new Map();
  on(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(fn);
    return () => this.#listeners.get(type).delete(fn);
  }
  emit(type, data) { this.#listeners.get(type)?.forEach((fn) => fn(data)); }
}
