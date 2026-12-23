// @vitest-environment jsdom
import './domTesting.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLocal, fileHooks, listLocal, readLocal, saveLocal } from '../io/index.ts'
import { backUpProjects, projectText, restoreBackup, restoreSummary } from './persistence.ts'
import { useToasts } from './toasts.ts'

let saved: { name: string; text: string } | null = null

/** A browser keeping one project, "Adder", and file dialogs that keep what they are given. */
beforeEach(() => {
  localStorage.clear()
  createLocal('Adder')
  saveLocal(projectText())
  saved = null
  fileHooks.save = (name, text) => {
    saved = { name, text }
  }
})

afterEach(() => {
  fileHooks.save = null
  fileHooks.pick = null
  useToasts.setState({ toasts: [] })
})

const messages = (): string[] => useToasts.getState().toasts.map((each) => each.message)

describe('backing up and restoring projects', () => {
  it('backs up every project, and a restore of it adds nothing twice', async () => {
    backUpProjects()
    expect(saved?.name).toMatch(/^bitwise-backup-\d{4}-\d{2}-\d{2}\.json$/)
    const backup = saved?.text ?? ''
    fileHooks.pick = async () => ({ name: 'backup.json', text: backup })
    await restoreBackup()
    expect(listLocal().projects).toHaveLength(1)
    expect(messages().at(-1)).toBe('No project was added. One was here already.')
  })

  it('adds the projects of a backup beside the ones kept, under names of their own', async () => {
    backUpProjects()
    const backup = JSON.parse(saved?.text ?? '{}') as { projects: { name: string; text: string }[] }
    // The same name with another text is a project of its own.
    backup.projects[0].text = JSON.stringify(JSON.parse(backup.projects[0].text)).replace('"radix":2', '"radix":3')
    fileHooks.pick = async () => ({ name: 'backup.json', text: JSON.stringify(backup) })
    await restoreBackup()
    const names = listLocal().projects.map((project) => project.name)
    expect(names).toEqual(['Adder', 'Adder 2'])
    const added = listLocal().projects[1]
    expect(readLocal(added.id)).toContain('"radix":3')
    expect(messages().at(-1)).toBe('Added one project.')
  })

  it('names what is wrong with a file that is not a backup, and changes nothing', async () => {
    fileHooks.pick = async () => ({ name: 'project.json', text: projectText() })
    await restoreBackup()
    expect(listLocal().projects).toHaveLength(1)
    expect(messages().at(-1)).toBe('This is not a backup of projects.')
  })

  it('tells all that happened in a few sentences', () => {
    expect(restoreSummary(2, 1, 3, true)).toBe(
      'Added 2 projects. One was here already. 3 could not be read and were left out. ' +
        'The browser’s storage is full; delete a project and restore again for the rest.',
    )
  })
})
