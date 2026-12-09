import { applicationById } from '../../src/data/applications.ts'
import type { Application, QueueItem, QueueState } from '../../src/types/index.ts'

export interface Outcome {
  status: 'success' | 'failed' | 'skipped'
  message?: string
  leftovers?: string[]
  broken?: boolean
}

export interface WorkHooks {
  onProgress: (status: 'downloading' | 'installing' | 'uninstalling', percent: number | null) => void
  onLine: (line: string) => void
  /** Shows a note beside the item while it is being worked on. */
  onMessage: (message: string) => void
  /** Aborted when the person skips this item. */
  signal: AbortSignal
}

/** Turns an untrusted request into catalog applications, and throws on anything else. */
export function resolveApplications(ids: unknown): Application[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('No applications were selected')
  return [...new Set(ids)].map((id) => {
    const app = applicationById.get(id)
    if (!app) throw new Error('That application is not in the NEXUS catalog')
    return app
  })
}

export interface QueueOptions {
  onChange: (state: QueueState) => void
  onLine: (line: string) => void
}

/** Installs or uninstalls strictly one at a time, never both at once. A failure never stops the ones after it. */
export class Queue {
  state: QueueState = { kind: 'install', running: false, stopping: false, items: [] }
  private options: QueueOptions
  private current = new AbortController()

  constructor(options: QueueOptions) {
    this.options = options
  }

  async run<T extends Pick<QueueItem, 'id' | 'name' | 'updating'>>(
    kind: QueueState['kind'],
    targets: T[],
    work: (target: T, hooks: WorkHooks) => Promise<Outcome>,
    /** Gets one ready, such as by downloading it. Runs for the next one while the current one works. An outcome ends it. */
    prepare?: (target: T, hooks: WorkHooks) => Promise<Outcome | null>,
  ): Promise<void> {
    if (this.state.running) throw new Error('NEXUS is already working')
    this.update({
      kind,
      running: true,
      stopping: false,
      items: targets.map(({ id, name, updating }) => ({ id, name, updating, status: 'waiting', percent: null })),
    })
    const { onLine } = this.options
    let ahead: Promise<Outcome | null> | undefined
    for (const [index, target] of targets.entries()) {
      const { id, name } = target
      if (this.state.stopping) {
        this.updateItem(id, { status: 'skipped', message: 'You stopped the queue before this one.' })
        continue
      }
      onLine(`--- ${name} ---`)
      this.current = new AbortController()
      const hooks: WorkHooks = {
        onLine,
        onProgress: (status, percent) => this.updateItem(id, { status, percent }),
        onMessage: (message) => this.updateItem(id, { message }),
        signal: this.current.signal,
      }
      let outcome: Outcome
      try {
        const ready = await (ahead ?? prepare?.(target, hooks))
        ahead = this.prepareAhead(targets[index + 1], prepare)
        outcome = ready ?? (await work(target, hooks))
      } catch (error) {
        outcome = { status: 'failed', message: error instanceof Error ? error.message : String(error) }
      }
      onLine(`${name}: ${outcome.status}${outcome.message ? `. ${outcome.message}` : ''}`)
      this.updateItem(id, { percent: null, message: undefined, ...outcome })
    }
    // A download that began before the queue was stopped has to end before what it saved can be cleaned up.
    await ahead?.catch(() => null)
    this.update({ ...this.state, running: false, stopping: false })
  }

  /** Starts getting the next one ready while the current one works. Its progress shows on its own row. */
  private prepareAhead<T extends Pick<QueueItem, 'id' | 'name'>>(
    target: T | undefined,
    prepare: ((target: T, hooks: WorkHooks) => Promise<Outcome | null>) | undefined,
  ): Promise<Outcome | null> | undefined {
    if (!target || !prepare || this.state.stopping) return undefined
    const show = (patch: Partial<QueueItem>) => {
      const status = this.state.items.find((item) => item.id === target.id)?.status
      if (status === 'waiting' || status === 'downloading') this.updateItem(target.id, patch)
    }
    const hooks: WorkHooks = {
      onLine: (line) => this.options.onLine(`${target.name}: ${line}`),
      onProgress: (status, percent) => show({ status, percent }),
      onMessage() {},
      signal: new AbortController().signal,
    }
    // If it fails here, the work itself downloads it.
    return prepare(target, hooks)
      .catch(() => null)
      .finally(() => show({ status: 'waiting', percent: null }))
  }

  /** Lets the current item finish, then skips the rest. */
  stop() {
    if (this.state.running) this.update({ ...this.state, stopping: true })
  }

  skipCurrent() {
    this.current.abort()
  }

  updateItem(id: string, patch: Partial<QueueItem>) {
    this.update({
      ...this.state,
      items: this.state.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    })
  }

  private update(state: QueueState) {
    this.state = state
    this.options.onChange(state)
  }
}
