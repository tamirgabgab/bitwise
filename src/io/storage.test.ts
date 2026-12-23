import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setLanguage } from '../i18n/index.ts'
import {
  chooseLocal,
  createLocal,
  deleteLocal,
  duplicateLocal,
  emptyTrashLocal,
  freshName,
  listLocal,
  loadLocal,
  pinLocal,
  readLocal,
  renameLocal,
  restoreLocal,
  saveLocal,
  setAsideLocal,
  trashLocal,
  watchTrashDrops,
} from './storage.ts'
import { versionsKey } from './versions.ts'

/** A stand-in for the browser's storage, kept in a map. */
function memoryStorage(): Storage {
  const items = new Map<string, string>()
  return {
    get length() {
      return items.size
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  }
}

let store: Storage

beforeEach(() => {
  store = memoryStorage()
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'localStorage')
})

describe('freshName', () => {
  it('numbers a name that is taken', () => {
    expect(freshName('Adder', [])).toBe('Adder')
    expect(freshName('Adder', [{ name: 'Adder' }, { name: 'Adder 2' }])).toBe('Adder 3')
    expect(freshName('   ', [])).toBe('Untitled project')
  })
})

describe('projects kept in the browser', () => {
  it('starts empty, and the first save makes an open project', () => {
    expect(listLocal()).toEqual({ open: null, projects: [], trash: [] })
    expect(loadLocal()).toBeNull()
    expect(saveLocal('one')).toBe(true)
    const { open, projects } = listLocal()
    expect(projects).toHaveLength(1)
    expect(projects[0].name).toBe('Untitled project')
    expect(open).toBe(projects[0].id)
    expect(loadLocal()).toBe('one')
  })

  it('names the first project in the open language', () => {
    setLanguage('he', { 'Untitled project': 'פרויקט ללא שם' })
    try {
      expect(saveLocal('one')).toBe(true)
      expect(listLocal().projects[0].name).toBe('פרויקט ללא שם')
    } finally {
      setLanguage('en')
    }
  })

  it('takes over the single project of earlier versions', () => {
    store.setItem('cedar-logic.project', 'old')
    const { open, projects } = listLocal()
    expect(projects.map((project) => project.name)).toEqual(['My project'])
    expect(open).toBe(projects[0].id)
    expect(loadLocal()).toBe('old')
    expect(store.getItem('cedar-logic.project')).toBeNull()
  })

  it('keeps each project apart and switches between them', () => {
    saveLocal('first')
    const first = listLocal().open as string
    const second = createLocal('Second') as string
    expect(listLocal().open).toBe(second)
    saveLocal('second')
    expect(readLocal(first)).toBe('first')
    expect(chooseLocal(first)).toBe(true)
    expect(loadLocal()).toBe('first')
    expect(listLocal().projects.map((project) => project.name)).toEqual([
      'Untitled project',
      'Second',
    ])
  })

  it('renames, duplicates and deletes', () => {
    saveLocal('text')
    const id = listLocal().open as string
    expect(renameLocal(id, '  Counter  ')).toBe(true)
    expect(renameLocal(id, '   ')).toBe(false)
    const copy = duplicateLocal(id, 'Counter copy') as string
    expect(readLocal(copy)).toBe('text')
    expect(listLocal().open).toBe(id)
    expect(listLocal().projects.map((project) => project.name)).toEqual(['Counter', 'Counter copy'])

    expect(deleteLocal(id)).toBe(true)
    expect(listLocal()).toEqual({ open: null, projects: [expect.objectContaining({ id: copy })], trash: [] })
    expect(readLocal(id)).toBeNull()
  })

  it('sets an unreadable project aside, out of the list', () => {
    saveLocal('garbled')
    setAsideLocal()
    expect(listLocal()).toEqual({ open: null, projects: [], trash: [] })
    expect(store.getItem('cedar-logic.project.unreadable')).toBe('garbled')
  })

  it('keeps its own open project while another tab opens a different one', () => {
    saveLocal('mine')
    const mine = listLocal().open as string
    const theirs = duplicateLocal(mine, 'Theirs') as string
    // Another tab opens "Theirs": the list now says it was opened last.
    const index = JSON.parse(store.getItem('cedar-logic.projects') as string)
    store.setItem('cedar-logic.projects', JSON.stringify({ ...index, open: theirs }))
    expect(listLocal().open).toBe(mine)
    saveLocal('mine, changed')
    expect(readLocal(mine)).toBe('mine, changed')
    expect(readLocal(theirs)).toBe('mine')
  })

  it('builds a damaged list again from the projects it can find', () => {
    saveLocal('kept')
    const id = listLocal().open as string
    store.setItem('cedar-logic.project.unreadable', 'garbled')
    store.setItem('cedar-logic.projects', '{not json')
    const { projects } = listLocal()
    expect(projects).toEqual([expect.objectContaining({ id, name: 'Recovered project' })])
    expect(readLocal(id)).toBe('kept')
    expect(store.getItem('cedar-logic.projects.unreadable')).toBe('{not json')
    // This tab still has it open, so its next save goes there.
    saveLocal('kept, changed')
    expect(listLocal().projects).toHaveLength(1)
    expect(readLocal(id)).toBe('kept, changed')
  })

  it('pins a project and takes the pin away, keeps it through a save and the trash, and not on a copy', () => {
    saveLocal('adder')
    const id = listLocal().open as string
    expect(pinLocal(id, true)).toBe(true)
    expect(listLocal().projects[0]).toEqual(expect.objectContaining({ id, pinned: true }))
    saveLocal('adder 2')
    expect(listLocal().projects[0].pinned).toBe(true)
    const copy = duplicateLocal(id, 'Copy') as string
    expect(listLocal().projects.find((project) => project.id === copy)).not.toHaveProperty('pinned')
    trashLocal(id)
    restoreLocal(id)
    expect(listLocal().projects.find((project) => project.id === id)?.pinned).toBe(true)
    pinLocal(id, false)
    expect(listLocal().projects.find((project) => project.id === id)).not.toHaveProperty('pinned')
    // A list from anyone: only a real true pins.
    store.setItem(
      'cedar-logic.projects',
      JSON.stringify({ open: null, projects: [{ id: 'p1', name: 'A', saved: 1, pinned: 'yes' }], trash: [] }),
    )
    expect(listLocal().projects[0]).not.toHaveProperty('pinned')
  })

  it('moves a project to the trash and brings it back, its text and versions kept', () => {
    saveLocal('adder')
    const id = listLocal().open as string
    renameLocal(id, 'Adder')
    store.setItem(versionsKey(id), '[]')
    expect(trashLocal(id)).toBe(true)
    const library = listLocal()
    expect(library.open).toBeNull()
    expect(library.projects).toEqual([])
    expect(library.trash).toEqual([expect.objectContaining({ id, name: 'Adder', deleted: expect.any(Number) })])
    expect(readLocal(id)).toBe('adder')
    expect(store.getItem(versionsKey(id))).toBe('[]')

    // Another project took the name meanwhile, so it comes back under a free one.
    createLocal('Adder')
    expect(restoreLocal(id)).toBe('Adder 2')
    expect(listLocal().trash).toEqual([])
    expect(listLocal().projects.map((project) => project.name)).toEqual(['Adder', 'Adder 2'])
    expect(readLocal(id)).toBe('adder')
    expect(restoreLocal(id)).toBeNull()
  })

  it('deletes from the trash for good, one or all', () => {
    const ids = ['a', 'b', 'c'].map((text) => {
      createLocal(text)
      saveLocal(text)
      return listLocal().open as string
    })
    for (const id of ids) trashLocal(id)
    expect(listLocal().trash).toHaveLength(3)
    expect(deleteLocal(ids[0])).toBe(true)
    expect(readLocal(ids[0])).toBeNull()
    expect(listLocal().trash.map((project) => project.id)).toEqual(ids.slice(1))
    expect(emptyTrashLocal()).toBe(true)
    expect(listLocal().trash).toEqual([])
    expect(ids.map(readLocal)).toEqual([null, null, null])
  })

  it('reads a list written before the trash, and one with damaged trash', () => {
    store.setItem('cedar-logic.projects', JSON.stringify({ open: null, projects: [{ id: 'p1', name: 'Old', saved: 5 }] }))
    expect(listLocal().trash).toEqual([])
    store.setItem(
      'cedar-logic.projects',
      JSON.stringify({
        open: null,
        projects: [{ id: 'p1', name: 'Old', saved: 5 }],
        trash: [{ id: 'p1', name: 'Twice', saved: 1 }, { id: 'p2', name: 'Gone', saved: 2 }, { id: '../x', name: 'Bad', saved: 3 }, 7],
      }),
    )
    // One id is never in both lists, and a trashed entry without a time counts from its save.
    expect(listLocal().trash).toEqual([{ id: 'p2', name: 'Gone', saved: 2, deleted: 2 }])
  })

  it('makes room for a save by deleting the oldest in the trash for good, and says so', () => {
    for (const name of ['Old', 'Older']) {
      createLocal(name)
      saveLocal('x'.repeat(10))
      trashLocal(listLocal().open as string)
    }
    const [older] = [...listLocal().trash].sort((a, b) => a.deleted - b.deleted)
    createLocal('Now')
    // Storage that refuses a write while it holds more than two project texts.
    const setItem = store.setItem.bind(store)
    store.setItem = (key, value) => {
      const texts = Array.from({ length: store.length }, (_, i) => store.key(i)).filter(
        (k) => k !== null && /^cedar-logic\.project\.p/.test(k) && k !== key,
      )
      if (key.startsWith('cedar-logic.project.p') && texts.length >= 2) throw new DOMException('full', 'QuotaExceededError')
      setItem(key, value)
    }
    const heard: string[][] = []
    watchTrashDrops((names) => heard.push([...names]))
    expect(saveLocal('latest')).toBe(true)
    expect(heard).toEqual([[older.name]])
    expect(listLocal().trash).toHaveLength(1)
    expect(readLocal(older.id)).toBeNull()
    expect(loadLocal()).toBe('latest')
  })

  it('never throws without storage', () => {
    Reflect.deleteProperty(globalThis, 'localStorage')
    expect(saveLocal('x')).toBe(false)
    expect(createLocal('x')).toBeNull()
    expect(loadLocal()).toBeNull()
  })
})
