/** AI 建议期间不保存；外部修改先停止并撤销建议，再按原顺序应用。 */
type GuardOptions = { isOpen(): boolean; abort(): Promise<void>; reject(): void; save(): void };
export class NoteAISaveGuard {
  #active = true;
  #pending = 0;
  #queue: Promise<void> = Promise.resolve();
  readonly #options: GuardOptions;
  constructor(options: GuardOptions) {
    this.#options = options;
  }

  activate() {
    this.#active = true;
  }

  changed() {
    if (this.#active && this.#pending === 0 && !this.#options.isOpen()) this.#options.save();
  }

  closed() {
    queueMicrotask(() => this.changed());
  }

  external(change: () => void): Promise<void> {
    this.#pending++;
    const task = this.#queue
      .then(async () => {
        if (!this.#active) return;
        if (this.#options.isOpen()) {
          await this.#options.abort();
          if (!this.#active) return;
          this.#options.reject();
        }
        change();
      })
      .finally(() => {
        this.#pending--;
        this.changed();
      });
    // 当前调用方处理错误；下一条外部修改仍可继续。
    this.#queue = task.catch(() => {});
    return task;
  }

  dispose() {
    this.#active = false;
    void this.#options.abort();
  }
}
