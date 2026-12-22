import { expect, test } from '@playwright/test'
import { dropPart, newProject, onCanvas, partAt, pinAt } from './helpers.ts'

test('what is typed into a keyboard is printed by a terminal', async ({ page }) => {
  await newProject(page)
  const clock = await dropPart(page, 'Clock', await onCanvas(page, -420, -120))
  const keyboard = await dropPart(page, 'Keyboard', await onCanvas(page, -200, -120))
  const terminal = await dropPart(page, 'Terminal', await onCanvas(page, 160, -120))
  const wire = async (a: string, from: string, b: string, to: string) => {
    const start = await pinAt(page, a, from)
    const end = await pinAt(page, b, to)
    await page.mouse.click(start.x, start.y)
    await page.mouse.click(end.x, end.y)
  }
  await wire(clock, 'out', keyboard, 'clk')
  await wire(clock, 'out', terminal, 'clk')
  await wire(keyboard, 'avail', keyboard, 'read')
  await wire(keyboard, 'avail', terminal, 'we')
  await wire(keyboard, 'data', terminal, 'data')
  const body = await partAt(page, keyboard)
  await page.mouse.click(body.x, body.y + 30)
  await page.keyboard.type('Hi')
  // The terminal's screen is drawn on the canvas; the inspector of a selected part lists what it keeps.
  await expect
    .poll(() => page.evaluate((id) => window.bitwise!.screen(id), terminal), { timeout: 10_000 })
    .toEqual(['Hi'])
})
