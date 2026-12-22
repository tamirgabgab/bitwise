import { expect, test } from '@playwright/test'
import { dropPart, newProject, onCanvas, partAt, parts, pinAt } from './helpers.ts'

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
