import { useId, useState } from 'react'
import { formatSignal, wordCount } from '../core/index.ts'
import {
  MAX_CODE,
  MAX_INSTRUCTIONS,
  MAX_PROGRAM_LENGTH,
  accumulatorSet,
  assemble,
  disassemble,
  isAsmName,
  useEditor,
  wordParams,
} from '../editor/index.ts'
import type { DocComponent, Instruction, InstructionSet } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { downloadText, pickTextFile, safeFileName } from '../io/index.ts'
import { useChrome } from './chrome.ts'
import { addressText } from './memoryWords.ts'
import { CloseIcon } from './icons.tsx'
import { Stepper } from './Stepper.tsx'
import { useModal } from './useModal.ts'

/**
 * The assembler of a ROM or RAM (`assembler.ts`): the program to write, the
 * instruction set that turns it into words, and the words it makes. Nothing
 * reaches the part until "Assemble into the memory", which is one edit.
 */
export function AssemblerDialog() {
  const open = useChrome((state) => state.overlay === 'assembler')
  const partId = useChrome((state) => state.assemblerPart)
  const close = useChrome.getState().closeOverlay
  const modal = useModal(open, close)
  const part = useEditor((state) => (partId ? state.doc.components[partId] : undefined))
  const radix = useEditor((state) => state.settings.radix)
  const shown = open && part && (part.type === 'rom' || part.type === 'ram')
  return (
    <dialog {...modal} className="dialog assembler" aria-labelledby="assembler-title">
      {shown && (
        // Keyed by the part, so a draft never moves from one memory to another.
        <AssemblerBody key={part.id} part={part} radix={radix} close={close} />
      )}
    </dialog>
  )
}

function AssemblerBody({ part, radix, close }: { part: DocComponent; radix: number; close: () => void }) {
  const { width, address } = part.params
  const target = { radix, width, words: wordCount(address, radix) }
  const [set, setSet] = useState<InstructionSet>(() => part.program?.set ?? accumulatorSet(width))
  const [source, setSource] = useState(() => part.program?.source ?? disassemble(part.params, set, target))
  const [done, setDone] = useState(false)
  const fieldId = useId()
  // Cheap enough to do again on every key.
  const result = assemble(source, set, target)
  const name = part.label ?? part.type.toUpperCase()

  const change = (next: InstructionSet): void => {
    setSet(next)
    setDone(false)
  }
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const open = async (): Promise<void> => {
    const file = await pickTextFile('.asm,.s,.txt,text/plain', MAX_PROGRAM_LENGTH)
    if (!file) return
    if (file.text === undefined) {
      setFileProblem(t('“{name}” is longer than a program can be.', { name: file.name }))
      return
    }
    setFileProblem(null)
    setSource(file.text)
    setDone(false)
  }
  const write = (): void => {
    useEditor.getState().setProgram(part.id, { source, set }, wordParams(result.words, target.words))
    setDone(true)
  }

  return (
    <div>
      <header className="overlay-head">
        <h2 id="assembler-title">{t('Assembler: {name}', { name })}</h2>
        <button type="button" className="tool" aria-label={t('Close the assembler')} title={t('Close (Esc)')} onClick={close}>
          <CloseIcon />
        </button>
      </header>
      <div className="assembler-body">
        <div className="assembler-code">
          <label htmlFor={fieldId} className="tests-note">
            {t('One instruction a line. A label ends with a colon; a comment starts with ; or #.')}
          </label>
          <textarea
            id={fieldId}
            className="tests-text assembler-text"
            spellCheck={false}
            rows={14}
            value={source}
            placeholder={'loop: ADD 1\n      JMP loop'}
            onChange={(event) => {
              setSource(event.target.value)
              setDone(false)
            }}
          />
          {result.errors.length > 0 ? (
            <ul className="assembler-errors" role="status">
              {result.errors.slice(0, 8).map((error, index) => (
                <li key={index} className="tests-error">
                  {t('Line {line}: {message}', { line: error.line, message: error.message })}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tests-note" role="status">
              {done
                ? t('The words are in the memory; Undo brings back the old ones.')
                : t('{count} words of {most}.', { count: result.words.length, most: target.words })}
            </p>
          )}
          <div className="tests-actions">
            <button type="button" className="button button-main" disabled={result.errors.length > 0} onClick={write}>
              {t('Assemble into the memory')}
            </button>
            <button type="button" className="button" title={t('Put the text of an .asm file in place of this program')} onClick={() => void open()}>
              {t('Open a file')}
            </button>
            <button
              type="button"
              className="button"
              title={t('Save this program as an .asm file')}
              onClick={() => downloadText(`${safeFileName(name, 'program')}.asm`, source, 'text/plain')}
            >
              {t('Save as .asm')}
            </button>
          </div>
          {fileProblem && (
            <p className="tests-error" role="alert">
              {fileProblem}
            </p>
          )}
          <Listing result={result} digits={address} radix={radix} />
        </div>
        <InstructionTable set={set} width={width} onChange={change} />
      </div>
    </div>
  )
}

/** Each word the program makes, with its address and the line it came from. */
function Listing({ result, digits, radix }: { result: ReturnType<typeof assemble>; digits: number; radix: number }) {
  if (result.words.length === 0) return null
  return (
    <div className="assembler-listing">
      <table>
        <thead>
          <tr>
            <th scope="col">{t('Address')}</th>
            <th scope="col">{t('Word')}</th>
            <th scope="col">{t('Line')}</th>
          </tr>
        </thead>
        <tbody>
          {result.words.map((word) => (
            <tr key={word.address}>
              <td>{addressText(word.address, digits, radix)}</td>
              <td>{formatSignal(word.digits)}</td>
              <td>{word.line}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The instructions and their codes, which the user can change for a processor of their own. */
function InstructionTable({
  set,
  width,
  onChange,
}: {
  set: InstructionSet
  width: number
  onChange: (set: InstructionSet) => void
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const replace = (index: number, instruction: Instruction): void => {
    onChange({ ...set, instructions: set.instructions.map((item, at) => (at === index ? instruction : item)) })
  }
  const rename = (index: number, text: string): void => {
    const taken = set.instructions.some((item, at) => at !== index && item.name.toUpperCase() === text.toUpperCase())
    if (!isAsmName(text) || taken) {
      setProblem(
        taken
          ? t('Another instruction is called {name}.', { name: text })
          : t('A name is letters, digits and _, and starts with a letter.'),
      )
      return
    }
    setProblem(null)
    replace(index, { ...set.instructions[index], name: text })
  }
  const add = (): void => {
    const codes = new Set(set.instructions.map((item) => item.code))
    let code = 0
    while (codes.has(code)) code++
    let number = set.instructions.length + 1
    const names = new Set(set.instructions.map((item) => item.name.toUpperCase()))
    while (names.has(`OP${number}`)) number++
    onChange({ ...set, instructions: [...set.instructions, { name: `OP${number}`, code, operand: true }] })
  }

  return (
    <section className="assembler-set" aria-label={t('Instruction set')}>
      <h3>{t('Instruction set')}</h3>
      <div className="assembler-presets">
        <button type="button" className="button" onClick={() => onChange(accumulatorSet(width))}>
          {t('The processor of the examples')}
        </button>
        <button type="button" className="button" onClick={() => onChange({ ...set, instructions: [] })}>
          {t('Empty table')}
        </button>
      </div>
      <Stepper
        label={t('Operand digits')}
        title={t('How many low digits of a word hold the operand')}
        value={set.operandDigits}
        min={0}
        max={width}
        onSet={(operandDigits) => onChange({ ...set, operandDigits })}
      />
      <table className="assembler-instructions">
        <thead>
          <tr>
            <th scope="col">{t('Name')}</th>
            <th scope="col">{t('Code')}</th>
            <th scope="col">{t('Operand')}</th>
            <th scope="col">
              <span className="visually-hidden">{t('Remove')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {set.instructions.map((instruction, index) => (
            <tr key={`${index}-${instruction.name}`}>
              <td>
                <input
                  className="assembler-name"
                  aria-label={t('Name of instruction {number}', { number: index + 1 })}
                  defaultValue={instruction.name}
                  maxLength={12}
                  spellCheck={false}
                  onBlur={(event) => {
                    if (event.target.value !== instruction.name) rename(index, event.target.value)
                  }}
                />
              </td>
              <td>
                <input
                  className="assembler-code-field"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_CODE}
                  aria-label={t('Code of {name}', { name: instruction.name })}
                  value={instruction.code}
                  onChange={(event) => {
                    const code = Number(event.target.value)
                    if (Number.isInteger(code) && code >= 0 && code <= MAX_CODE) replace(index, { ...instruction, code })
                  }}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label={t('{name} takes an operand', { name: instruction.name })}
                  checked={instruction.operand}
                  onChange={(event) => replace(index, { ...instruction, operand: event.target.checked })}
                />
              </td>
              <td>
                <button
                  type="button"
                  className="tool"
                  aria-label={t('Remove {name}', { name: instruction.name })}
                  title={t('Remove {name}', { name: instruction.name })}
                  onClick={() => onChange({ ...set, instructions: set.instructions.filter((_, at) => at !== index) })}
                >
                  <CloseIcon />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {problem && (
        <p className="note" role="status">
          {problem}
        </p>
      )}
      <button type="button" className="button" disabled={set.instructions.length >= MAX_INSTRUCTIONS} onClick={add}>
        {t('Add an instruction')}
      </button>
    </section>
  )
}
