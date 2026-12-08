import { applicationById } from '../../src/data/applications.ts'
import type { Application, QueueItem, QueueState } from '../../src/types/index.ts'

export interface Outcome {
  status: 'success' | 'failed' | 'skipped'
  message?: string
  leftovers?: string[]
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
  ): Promise<void> {
    if (this.state.running) throw new Error('NEXUS is already working')
    this.update({
      kind,
      running: true,
      stopping: false,
      items: targets.map(({ id, name, updating }) => ({ id, name, updating, status: 'waiting', percent: null })),
    })
    const { onLine } = this.options
    for (const target of targets) {
      const { id, name } = target
      if (this.state.stopping) {
        this.updateItem(id, { status: 'skipped', message: 'You stopped the queue before this one.' })
        continue
      }
      onLine(`--- ${name} ---`)
      this.current = new AbortController()
      let outcome: Outcome
      try {
        outcome = await work(target, {
          onLine,
          onProgress: (status, percent) => this.updateItem(id, { status, percent }),
          onMessage: (message) => this.updateItem(id, { message }),
          signal: this.current.signal,
        })
      } catch (error) {
        outcome = { status: 'failed', message: error instanceof Error ? error.message : String(error) }
      }
      onLine(`${name}: ${outcome.status}${outcome.message ? `. ${outcome.message}` : ''}`)
      this.updateItem(id, { percent: null, message: undefined, ...outcome })
    }
    this.update({ ...this.state, running: false, stopping: false })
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
