import { describe, expect, it } from 'vitest'
import { MAX_BACKUP_PROJECTS, makeBackup, parseBackup } from './backup.ts'
import { FILE_FORMAT, FILE_FORMAT_VERSION } from './projectFile.ts'

/** The text of a project file with one empty circuit. */
function projectText(): string {
  return JSON.stringify({
    format: FILE_FORMAT,
    version: FILE_FORMAT_VERSION,
    settings: { radix: 2, preset: 'classic', showDigits: false },
    active: 'k1',
    circuits: [{ id: 'k1', name: 'Main', nextId: 1, components: [], junctions: [], wires: [] }],
  })
}

describe('a backup of projects', () => {
  it('gives back every project it was made with', () => {
    const text = projectText()
    const backup = makeBackup([
      { name: 'Adder', saved: 1000, text },
      { name: 'Counter', saved: 2000, text },
    ])
    expect(parseBackup(backup)).toEqual({
      projects: [
        { name: 'Adder', saved: 1000, text },
        { name: 'Counter', saved: 2000, text },
      ],
      unreadable: 0,
    })
  })

  it('leaves out and counts a project that cannot be read, and keeps the rest', () => {
    const backup = JSON.stringify({
      format: 'bitwise-backup',
      version: 1,
      projects: [{ name: 'Good', saved: 5, text: projectText() }, { name: 'Bad', saved: 5, text: '{}' }, 7, null],
    })
    const read = parseBackup(backup)
    expect('problem' in read).toBe(false)
    if ('problem' in read) return
    expect(read.projects.map((project) => project.name)).toEqual(['Good'])
    expect(read.unreadable).toBe(3)
  })

  it('cuts a long name, names a nameless project and never dates one in the future', () => {
    const text = projectText()
    const read = parseBackup(
      JSON.stringify({
        format: 'bitwise-backup',
        version: 1,
        projects: [
          { name: 'x'.repeat(200), saved: 1, text },
          { saved: Date.now() + 1e9, text },
        ],
      }),
    )
    if ('problem' in read) throw new Error(read.problem)
    expect(read.projects[0].name).toHaveLength(60)
    expect(read.projects[1].name).toBe('Untitled project')
    expect(read.projects[1].saved).toBeLessThanOrEqual(Date.now())
  })

  it('refuses what is not a backup, one from a newer version, and one too large', () => {
    expect(parseBackup('not json')).toHaveProperty('problem')
    expect(parseBackup('[]')).toHaveProperty('problem')
    expect(parseBackup(projectText())).toHaveProperty('problem')
    expect(parseBackup(JSON.stringify({ format: 'bitwise-backup', version: 2, projects: [] }))).toEqual({
      problem: 'This backup was made by a newer version of Bitwise. Update the app to read it.',
    })
    const many = Array.from({ length: MAX_BACKUP_PROJECTS + 1 }, () => ({}))
    expect(parseBackup(JSON.stringify({ format: 'bitwise-backup', version: 1, projects: many }))).toHaveProperty(
      'problem',
    )
  })
})
