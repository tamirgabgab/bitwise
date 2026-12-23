import { expect, test } from '@playwright/test'
import { drawWire, dropPart, newProject, onCanvas, partAt, parts, pinAt, wires } from './helpers.ts'

test('a right-click on a part opens its menu, which flips, duplicates and renames it', async ({ page }) => {
  await newProject(page)
  const gate = await dropPart(page, 'AND', await onCanvas(page))
  const before = await pinAt(page, gate, 'out')
  const body = await partAt(page, gate)

  await page.mouse.click(body.x, body.y, { button: 'right' })
  const menu = page.getByRole('menu', { name: 'Part' })
  await menu.getByRole('menuitem', { name: 'Flip' }).click()
  await expect(menu).toHaveCount(0)
  // A flipped gate gives its output on the other side.
  await expect.poll(async () => (await pinAt(page, gate, 'out')).x).toBeLessThan(before.x)

  await page.mouse.click(body.x, body.y, { button: 'right' })
  await page.getByRole('menu', { name: 'Part' }).getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect.poll(async () => (await parts(page)).filter((part) => part.type === 'and').length).toBe(2)

  const copy = (await parts(page)).find((part) => part.type === 'and' && part.id !== gate)!
  const there = await partAt(page, copy.id)
  await page.mouse.dblclick(there.x, there.y)
  const name = page.locator('.inspector [data-name-field]')
  await expect(name).toBeFocused()
  await name.fill('carry')
  await name.press('Enter')
  await expect.poll(async () => (await parts(page)).find((part) => part.id === copy.id)?.label).toBe('carry')
})

test('a right-click on a wire opens its menu, which takes the wire away; undo says what it took back', async ({ page }) => {
  await newProject(page)
  await expect(page).toHaveTitle(/ · Bitwise$/)
  const input = await dropPart(page, 'Input', await onCanvas(page, -120, 0))
  const not = await dropPart(page, 'NOT', await onCanvas(page, 120, 0))
  const from = await pinAt(page, input, 'out')
  await drawWire(page, from, await pinAt(page, not, 'in'))
  await expect.poll(async () => (await wires(page)).length).toBe(1)

  // On the wire, a little way out from the switch.
  await page.mouse.click(from.x + 24, from.y, { button: 'right' })
  const menu = page.getByRole('menu', { name: 'Wire' })
  await expect(menu.getByRole('menuitem', { name: 'Show in the timing diagram' })).toBeVisible()
  await menu.getByRole('menuitem', { name: /^Disconnect/ }).click()
  await expect(menu).toHaveCount(0)
  await expect.poll(async () => (await wires(page)).length).toBe(0)

  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await wires(page)).length).toBe(1)
  await expect(page.getByText('Undid: Delete wire')).toBeVisible()
})
