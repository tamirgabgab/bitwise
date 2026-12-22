import type { CircuitDoc } from './document.ts'
import type { Circuits } from './subcircuit.ts'
import { fillTests, runTests } from './testTable.ts'
import type { ParsedTests } from './testTable.ts'

/*
 * The long runs that need no live state: each builds a simulator of its own
 * from a drawing and gives back plain data. `offline.ts` sends them to a
 * worker, so the page keeps answering while they run.
 */

export type OfflineJob =
  | {
      readonly kind: 'run-tests'
      readonly doc: CircuitDoc
      readonly circuits: Circuits
      readonly radix: number
      readonly tests: ParsedTests
    }
  | { readonly kind: 'fill-tests'; readonly doc: CircuitDoc; readonly circuits: Circuits; readonly radix: number }

/** Does a job where it is called. */
export function doJob(job: OfflineJob): unknown {
  switch (job.kind) {
    case 'run-tests':
      return runTests(job.doc, job.circuits, job.radix, job.tests)
    case 'fill-tests':
      return fillTests(job.doc, job.circuits, job.radix)
  }
}
