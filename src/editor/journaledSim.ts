import { Simulator } from '../core/index.ts'
import type { AddComponentOptions, ComponentId, NetId, PinRef } from '../core/index.ts'

/*
 * A simulator that writes down every change made to it from outside, so a
 * second simulator elsewhere (in a worker) can make the same changes in the
 * same order. Two simulators given the same changes hand out the same ids
 * and have the same shape, which is what lets one restore the other's
 * snapshots.
 */

/** One change made to a simulator from outside. */
export type SimOp =
  | readonly ['radix', number]
  | readonly ['restart']
  | readonly ['add', string, AddComponentOptions, ComponentId]
  | readonly ['remove', ComponentId]
  | readonly ['delay', ComponentId, number]
  | readonly ['state', ComponentId, unknown]
  | readonly ['net', number, NetId]
  | readonly ['unnet', NetId]
  | readonly ['attach', PinRef, NetId]
  | readonly ['detach', PinRef]
  | readonly ['connect', PinRef, PinRef]
  | readonly ['batch']
  | readonly ['end']

export class JournaledSimulator extends Simulator {
  /** Where each change goes; none while nothing listens. */
  sink: ((op: SimOp) => void) | null
  /** Above 0 while a change made from outside is under way. */
  private logDepth = 0

  constructor(sink: (op: SimOp) => void, radix?: number) {
    super(undefined, radix)
    this.sink = sink
  }

  /** Writes `op` down when it was asked from outside, then makes the change. */
  private logged<T>(op: () => SimOp, change: () => T): T {
    if (this.logDepth === 0 && this.sink) {
      this.logDepth++
      try {
        const result = change()
        this.sink(op())
        return result
      } finally {
        this.logDepth--
      }
    }
    this.logDepth++
    try {
      return change()
    } finally {
      this.logDepth--
    }
  }

  override setRadix(radix: number): void {
    this.logged(() => ['radix', radix], () => super.setRadix(radix))
  }

  override restart(): void {
    this.logged(() => ['restart'], () => super.restart())
  }

  override addComponent(type: string, options: AddComponentOptions = {}): ComponentId {
    let id = 0
    return this.logged(
      () => ['add', type, options, id],
      () => (id = super.addComponent(type, options)),
    )
  }

  override removeComponent(id: ComponentId): void {
    this.logged(() => ['remove', id], () => super.removeComponent(id))
  }

  override setDelay(id: ComponentId, delay: number): void {
    this.logged(() => ['delay', id, delay], () => super.setDelay(id, delay))
  }

  override setState(id: ComponentId, state: unknown): void {
    this.logged(() => ['state', id, state], () => super.setState(id, state))
  }

  override addNet(width = 1): NetId {
    let id = 0
    return this.logged(() => ['net', width, id], () => (id = super.addNet(width)))
  }

  override removeNet(id: NetId): void {
    this.logged(() => ['unnet', id], () => super.removeNet(id))
  }

  override attach(pin: PinRef, netId: NetId): void {
    this.logged(() => ['attach', pin, netId], () => super.attach(pin, netId))
  }

  override detach(pin: PinRef): void {
    this.logged(() => ['detach', pin], () => super.detach(pin))
  }

  override connect(a: PinRef, b: PinRef): NetId {
    return this.logged(() => ['connect', a, b], () => super.connect(a, b))
  }

  override batch(edit: () => void): void {
    // The changes inside a batch are made from outside too, so each is
    // written down between the two marks.
    if (this.logDepth > 0 || !this.sink) {
      super.batch(edit)
      return
    }
    this.sink(['batch'])
    try {
      super.batch(edit)
    } finally {
      this.sink?.(['end'])
    }
  }
}

/**
 * Makes the changes `ops` on `sim`, from `start`, and returns where it
 * stopped: at the end, or after the `end` that closes a batch. Throws when
 * an id comes out other than it did where the changes were written down,
 * since the two simulators then no longer match.
 */
export function replayOps(sim: Simulator, ops: readonly SimOp[], start = 0): number {
  let at = start
  while (at < ops.length) {
    const op = ops[at++]
    switch (op[0]) {
      case 'radix':
        sim.setRadix(op[1])
        break
      case 'restart':
        sim.restart()
        break
      case 'add':
        if (sim.addComponent(op[1], op[2]) !== op[3]) throw new Error('The copy gave a part another id')
        break
      case 'remove':
        sim.removeComponent(op[1])
        break
      case 'delay':
        sim.setDelay(op[1], op[2])
        break
      case 'state':
        sim.setState(op[1], op[2])
        break
      case 'net':
        if (sim.addNet(op[1]) !== op[2]) throw new Error('The copy gave a net another id')
        break
      case 'unnet':
        sim.removeNet(op[1])
        break
      case 'attach':
        sim.attach(op[1], op[2])
        break
      case 'detach':
        sim.detach(op[1])
        break
      case 'connect':
        sim.connect(op[1], op[2])
        break
      case 'batch':
        sim.batch(() => {
          at = replayOps(sim, ops, at)
        })
        break
      case 'end':
        return at
    }
  }
  return at
}
