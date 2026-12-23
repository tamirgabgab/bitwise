import { expect, test } from '@playwright/test'
import { dropPart, newProject, onCanvas, partAt, parts } from './helpers.ts'

test('a locked part stays where it is when dragged, and says why', async ({ page }) => {
  await newProject(page)
  const gate = await dropPart(page, 'AND', await onCanvas(page))
  const start = await partAt(page, gate)

  await page.mouse.click(start.x, start.y, { button: 'right' })
  await page.getByRole('menu', { name: 'Part' }).getByRole('menuitem', { name: 'Lock in place' }).click()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 80, start.y + 40, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByText('A locked part stays in place. Unlock it from its menu.')).toBeVisible()
  expect(await partAt(page, gate)).toEqual(start)

  await page.mouse.click(start.x, start.y, { button: 'right' })
  await page.getByRole('menu', { name: 'Part' }).getByRole('menuitem', { name: 'Unlock' }).click()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 80, start.y + 40, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await partAt(page, gate)).x).toBeGreaterThan(start.x + 40)
})

test('parts copied in one tab paste into another project in another tab', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await newProject(page)
  const gate = await dropPart(page, 'XOR', await onCanvas(page))
  const at = await partAt(page, gate)
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press('Control+c')

  const other = await context.newPage()
  await newProject(other)
  expect(await parts(other)).toEqual([])
  // The canvas takes keys wherever the focus is, outside a window; a click
  // mid-canvas would land on the empty canvas's hints.
  await other.keyboard.press('Control+v')
  await expect.poll(async () => (await parts(other)).map((part) => part.type)).toEqual(['xor'])
})

test('a named circuit opened from its use goes back to where it was opened', async ({ page }) => {
  await newProject(page)
  const gate = await dropPart(page, 'OR', await onCanvas(page))
  const at = await partAt(page, gate)
  await page.mouse.click(at.x, at.y)
  // The selection becomes a named circuit, with one part in its place.
  await page.keyboard.press('Control+g')
  await expect.poll(async () => (await parts(page)).map((part) => part.type)).toEqual(['circuit'])
  const use = (await parts(page))[0].id
  const there = await partAt(page, use)
  await page.mouse.dblclick(there.x, there.y)
  const back = page.getByRole('button', { name: /^Back to / })
  await expect(back).toBeVisible()
  // Inside: the gate, with a switch for each input and an output part.
  await expect.poll(async () => (await parts(page)).map((part) => part.type)).toContain('or')

  await back.click()
  await expect(back).toHaveCount(0)
  await expect.poll(async () => (await parts(page)).some((part) => part.id === use)).toBe(true)
})

test('Run ticks moves a paused circuit on by the number asked', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'Clock', await onCanvas(page))
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const status = page.locator('.statusbar').getByText(/, tick \d+$/)
  const tick = async (): Promise<number> => Number(/tick (\d+)$/.exec((await status.textContent()) ?? '')?.[1])
  // The last round of the running circuit may still be on its way.
  let before = await tick()
  await expect
    .poll(async () => {
      const now = await tick()
      const still = now === before
      before = now
      return still
    })
    .toBe(true)

  await page.getByRole('textbox', { name: 'Ticks to run' }).fill('50')
  await page.getByRole('button', { name: 'Run 50 ticks' }).click()
  await expect.poll(tick).toBe(before + 50)
})
