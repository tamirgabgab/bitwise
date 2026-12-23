/**
 * Persistence: the project file format, the copy kept in the browser, and
 * files on the user's computer. Depends on src/core only.
 */

export {
  FILE_FORMAT,
  FILE_FORMAT_VERSION,
  MAX_CIRCUITS,
  MAX_COORD,
  MAX_FILE_DELAY,
  MAX_FILE_LENGTH,
  MAX_FLAT_PARTS,
  MAX_ID_NUMBER,
  MAX_ITEMS,
  MAX_PIN_NAME,
  MAX_TESTS_LENGTH,
  NET_COLORS,
  MAX_STATE_NAME,
  MACHINE_SPACE,
  MAX_PROGRAM_LENGTH,
  MAX_TEXT_ALIGN,
  MAX_TEXT_COLOR,
  MAX_TEXT_SIZE,
  MAX_INSTRUCTIONS,
  MAX_INSTRUCTION_NAME,
  MAX_INSTRUCTION_CODE,
  ProjectFileError,
  isSafeId,
  parseProject,
  serializeProject,
} from './projectFile.ts'
export type {
  FileCircuit,
  FileComponent,
  FileJunction,
  FileSettings,
  FileTerminal,
  FileView,
  FileWire,
  ProjectFile,
} from './projectFile.ts'
export { downloadBlob, downloadText, fileHooks, pickTextFile, safeFileName } from './files.ts'
export { LONG_LINK, readShareFragment, shareFragment, unpackShared, withoutEmbed } from './shareLink.ts'
export type { SharedProject } from './shareLink.ts'
export type { PickedFile } from './files.ts'
export {
  MAX_PROJECT_NAME,
  addLocal,
  chooseLocal,
  createLocal,
  deleteLocal,
  duplicateLocal,
  emptyTrashLocal,
  freshName,
  listLocal,
  loadLocal,
  readLocal,
  pinLocal,
  renameLocal,
  restoreLocal,
  saveLocal,
  setAsideLocal,
  trashLocal,
  watchLocal,
  watchTrashDrops,
} from './storage.ts'
export type { Library, StoredProject, TrashedProject } from './storage.ts'
export { MAX_BACKUP_LENGTH, makeBackup, parseBackup } from './backup.ts'
export type { BackupEntry } from './backup.ts'
export {
  MAX_VERSION_NAME,
  addVersion,
  deleteVersion,
  listVersions,
  readVersion,
} from './versions.ts'
export type { Version } from './versions.ts'
export { MAX_LIBRARY_ENTRIES, deleteLibraryEntry, readCircuitLibrary, saveLibraryEntry, watchCircuitLibrary } from './circuitLibrary.ts'
export type { LibraryEntry } from './circuitLibrary.ts'
