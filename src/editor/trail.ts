/*
 * The recent past of every net: the last few values it took and when, so
 * the probe can say what a wire did before the pointer came to it.
 */

/** One value a net took, from `tick` on. */
export interface TrailStep {
  readonly tick: number
  readonly text: string
}

/** How many values back each net is remembered. */
export const TRAIL_LENGTH = 6

/** Remembers the last values of each net, by its id. */
export class WireTrail {
  private readonly steps = new Map<number, TrailStep[]>()
  private last = -1

  /**
   * Notes what each net carries at `time`. A net left out is forgotten;
   * time going backwards means the circuit started over.
   */
  note(time: number, values: ReadonlyMap<number, string>): void {
    if (time < this.last) this.steps.clear()
    this.last = time
    for (const id of [...this.steps.keys()]) if (!values.has(id)) this.steps.delete(id)
    for (const [id, text] of values) {
      let steps = this.steps.get(id)
      if (!steps) {
        steps = []
        this.steps.set(id, steps)
      }
      const end = steps.at(-1)
      if (end?.text === text) continue
      if (end?.tick === time) steps.pop()
      if (steps.at(-1)?.text !== text) steps.push({ tick: time, text })
      if (steps.length > TRAIL_LENGTH) steps.shift()
    }
  }

  /** Forgets what came after `time`, for a step back. */
  rewind(time: number): void {
    if (time >= this.last) return
    this.last = time
    for (const steps of this.steps.values()) {
      while (steps.length > 1 && steps[steps.length - 1].tick > time) steps.pop()
    }
  }

  /** The values a net took, oldest first, the one it holds now last. */
  recent(id: number): readonly TrailStep[] {
    return this.steps.get(id) ?? []
  }
}
