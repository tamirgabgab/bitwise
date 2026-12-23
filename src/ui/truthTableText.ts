import { escapeXml } from '../editor/index.ts'
import { t } from '../i18n/index.ts'
import { toast } from './toasts.ts'

/*
 * A truth table taken out of the app: for a spreadsheet, as columns split
 * by tabs with an HTML table beside them, and as a Markdown table for notes
 * and reports.
 */

/** A table as text: the first row the names of the columns. */
export type Grid = readonly (readonly string[])[]

/** Columns split by tabs, rows by line ends: what a spreadsheet takes from plain text. */
export function gridTsv(grid: Grid): string {
  return grid.map((row) => row.map((cell) => cell.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')
}

/** A Markdown table, a bar in a name escaped. */
export function gridMarkdown(grid: Grid): string {
  const line = (row: readonly string[]): string =>
    `| ${row.map((cell) => cell.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')).join(' | ')} |`
  const [head, ...rows] = grid
  if (!head) return ''
  return [line(head), `|${head.map(() => ' --- ').join('|')}|`, ...rows.map(line)].join('\n')
}

/**
 * An HTML table, the values kept as text so a spreadsheet does not read
 * "0101" as a hundred and one.
 */
export function gridHtml(grid: Grid): string {
  const [head, ...rows] = grid
  if (!head) return ''
  const cells = (row: readonly string[], tag: 'th' | 'td'): string =>
    row.map((cell) => `<${tag}${tag === 'td' ? ' style="mso-number-format:\\@"' : ''}>${escapeXml(cell)}</${tag}>`).join('')
  return `<table><thead><tr>${cells(head, 'th')}</tr></thead><tbody>${rows
    .map((row) => `<tr>${cells(row, 'td')}</tr>`)
    .join('')}</tbody></table>`
}

const refused = (): string => t('This browser does not let the page write to the clipboard.')

/** Puts a table on the clipboard for a spreadsheet: plain text by tabs and an HTML table. */
export async function copyGridForSheet(grid: Grid): Promise<void> {
  const text = gridTsv(grid)
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([gridHtml(grid)], { type: 'text/html' }),
        }),
      ])
    } else {
      await navigator.clipboard.writeText(text)
    }
    toast(t('Copied the truth table for a spreadsheet.'))
  } catch {
    toast(refused())
  }
}

/** Puts a table on the clipboard as Markdown. */
export async function copyGridMarkdown(grid: Grid): Promise<void> {
  try {
    await navigator.clipboard.writeText(gridMarkdown(grid))
    toast(t('Copied the truth table as Markdown.'))
  } catch {
    toast(refused())
  }
}
