/*
 * A backup of every project the browser keeps, in one file: their names,
 * when each was last saved and the text of each project file. Only the
 * projects: the circuit library, the progress through the challenges and
 * the versions of a project stay in the browser.
 *
 * A backup is a file from anyone like any other. The reader is strict and
 * bounded, and every project in it goes through `parseProject`; one that
 * cannot be read is left out and counted, and the rest still come back.
 */

import { t } from '../i18n/index.ts'
import { MAX_FILE_LENGTH, ProjectFileError, parseProject } from './projectFile.ts'
import { MAX_PROJECT_NAME } from './storage.ts'

/** Marks a file as a backup of projects. */
export const BACKUP_FORMAT = 'bitwise-backup'
export const BACKUP_VERSION = 1
/** The most projects one backup holds. */
export const MAX_BACKUP_PROJECTS = 500
/** The longest backup read, in characters: room for many projects, never a hang. */
export const MAX_BACKUP_LENGTH = 50_000_000

/** One project in a backup. */
export interface BackupEntry {
  readonly name: string
  /** When it was last saved, in milliseconds since 1970. */
  readonly saved: number
  /** The text of its project file. */
  readonly text: string
}

/** What a backup gave back: the projects that could be read, and how many could not. */
export interface ReadBackup {
  readonly projects: readonly BackupEntry[]
  readonly unreadable: number
}

/** The text of a backup file holding `projects`, made at `made`. */
export function makeBackup(projects: readonly BackupEntry[], made = Date.now()): string {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    made,
    projects: projects.map(({ name, saved, text }) => ({ name, saved, text })),
  })
}

/** Reads a backup, or says in words why it cannot. */
export function parseBackup(text: string): ReadBackup | { readonly problem: string } {
  if (text.length > MAX_BACKUP_LENGTH) {
    return { problem: t('The file is larger than {size} MB, more than a backup can be.', { size: MAX_BACKUP_LENGTH / 1_000_000 }) }
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { problem: t('This is not a backup of projects: the file is not valid JSON.') }
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { problem: t('This is not a backup of projects.') }
  }
  const record = data as Record<string, unknown>
  if (record.format !== BACKUP_FORMAT || !Array.isArray(record.projects)) {
    return { problem: t('This is not a backup of projects.') }
  }
  if (typeof record.version !== 'number' || record.version > BACKUP_VERSION) {
    return { problem: t('This backup was made by a newer version of Bitwise. Update the app to read it.') }
  }
  if (record.projects.length > MAX_BACKUP_PROJECTS) {
    return { problem: t('A backup holds at most {most} projects.', { most: MAX_BACKUP_PROJECTS }) }
  }
  const projects: BackupEntry[] = []
  let unreadable = 0
  for (const item of record.projects as unknown[]) {
    const entry = readEntry(item)
    if (entry) projects.push(entry)
    else unreadable++
  }
  return { projects, unreadable }
}

/** One project of a backup, or undefined when it is not one that can be opened. */
function readEntry(item: unknown): BackupEntry | undefined {
  if (typeof item !== 'object' || item === null) return undefined
  const entry = item as Record<string, unknown>
  if (typeof entry.text !== 'string' || entry.text.length > MAX_FILE_LENGTH) return undefined
  try {
    parseProject(entry.text)
  } catch (error) {
    if (error instanceof ProjectFileError) return undefined
    throw error
  }
  const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, MAX_PROJECT_NAME) : ''
  const saved =
    typeof entry.saved === 'number' && Number.isFinite(entry.saved) && entry.saved > 0 ? entry.saved : Date.now()
  return { name: name || t('Untitled project'), saved: Math.min(saved, Date.now()), text: entry.text }
}
