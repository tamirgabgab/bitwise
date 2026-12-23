import { expect, test } from '@playwright/test'
import { circuitTab, dropPart, newProject, onCanvas, partAt, parts, pinAt, wires } from './helpers.ts'

test('Ctrl+F finds parts in every circuit and goes to each in turn', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'AND', await onCanvas(page, -120))
  await dropPart(page, 'OR', await onCanvas(page, 120))
  await page.locator('.tab-add').click()
  await dropPart(page, 'AND', await onCanvas(page))
  await circuitTab(page, 'Main').click()

  await page.keyboard.press('Control+f')
  const bar = page.getByRole('search', { name: 'Find in the project' })
  const field = bar.getByRole('searchbox')
  await expect(field).toBeFocused()
  await field.fill('and')
  await expect(bar).toContainText('2 found, 1 in other circuits')
  await field.press('Enter')
  await expect(bar).toContainText('1 of 2')
  // Selected: the floating bar of the selection is over it.
  await expect(page.getByRole('toolbar', { name: 'Selected parts' })).toBeVisible()
  await field.press('Enter')
  await expect(bar).toContainText('2 of 2')
  await expect(circuitTab(page, 'Circuit 2')).toHaveAttribute('aria-current', 'page')
  await field.press('Escape')
  await expect(bar).toHaveCount(0)
})

test('a floating bar over the selection rotates and deletes, and keeps out of a drag', async ({ page }) => {
  await newProject(page)
  const and = await dropPart(page, 'AND', await onCanvas(page))
  const at = await partAt(page, and)
  await page.mouse.click(at.x, at.y)
  const bar = page.getByRole('toolbar', { name: 'Selected parts' })
  await expect(bar).toBeVisible()
  const box = await bar.boundingBox()
  expect(box!.y + box!.height).toBeLessThan(at.y)

  const before = await pinAt(page, and, 'out')
  await bar.getByRole('button', { name: 'Rotate' }).click()
  await expect.poll(async () => (await pinAt(page, and, 'out')).y).not.toBe(before.y)

  // Out of the way while the part is dragged, back when it is dropped.
  const now = await partAt(page, and)
  await page.mouse.move(now.x, now.y)
  await page.mouse.down()
  await page.mouse.move(now.x + 60, now.y + 40, { steps: 6 })
  await expect(bar).toHaveCount(0)
  await page.mouse.up()
  await expect(bar).toBeVisible()

  await bar.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(async () => (await parts(page)).length).toBe(0)
  await expect(bar).toHaveCount(0)
})

test('a pinned project leads the home screen, from one visit to the next', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'AND', await onCanvas(page))
  await expect(page.locator('.statusbar')).toContainText('Saved')
  await page.reload()
  const home = page.getByRole('dialog')
  await home.getByRole('button', { name: 'Pin Untitled project', exact: true }).click()
  const pinned = home.getByRole('list', { name: /Pinned/ })
  await expect(pinned.locator('.home-name')).toHaveText(['Untitled project'])
  await page.reload()
  await expect(pinned.locator('.home-name')).toHaveText(['Untitled project'])
  await home.getByRole('button', { name: 'Unpin Untitled project' }).click()
  await expect(pinned).toHaveCount(0)
})

test('a wire let go on empty canvas offers a part, which lands on its end, wired', async ({ page }) => {
  await newProject(page)
  const input = await dropPart(page, 'Input', await onCanvas(page, -160))
  // A new switch is named A, as in a textbook.
  expect((await parts(page)).find((part) => part.id === input)?.label).toBe('A')
  const from = await pinAt(page, input, 'out')
  const to = await onCanvas(page, 80, 0)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
  const search = page.getByRole('dialog', { name: 'Add a part' })
  await search.getByRole('combobox').fill('not')
  await search.getByRole('combobox').press('Enter')
  await expect.poll(async () => (await parts(page)).map((part) => part.type)).toEqual(['input', 'not'])
  expect(await wires(page)).toHaveLength(1)
})

test('a right-click on empty canvas opens its menu, which adds a text there', async ({ page }) => {
  await newProject(page)
  const at = await onCanvas(page, 40, 40)
  await page.mouse.click(at.x, at.y, { button: 'right' })
  await page.getByRole('menu', { name: 'Canvas' }).getByRole('menuitem', { name: 'Add a text here' }).click()
  await expect.poll(async () => (await parts(page)).map((part) => part.type)).toEqual(['text'])
})

test('a circuit tab has a menu that duplicates it, and the mouse drags a tab to another place', async ({ page }) => {
  await newProject(page)
  await page.locator('.tab-add').click()
  await page.keyboard.press('Escape')
  const names = page.getByRole('navigation', { name: 'Circuits', exact: true }).locator('.tab-name')
  await expect(names).toHaveText(['Main', 'Circuit 2'])

  await circuitTab(page, 'Main').click({ button: 'right' })
  await page.getByRole('menu', { name: 'Circuit Main' }).getByRole('menuitem', { name: 'Duplicate circuit' }).click()
  await expect(names).toHaveText(['Main', 'Main copy', 'Circuit 2'])
  await expect(circuitTab(page, 'Main copy')).toHaveAttribute('aria-current', 'page')

  // Carried past the middle of the last tab, it takes its place.
  const box = (await circuitTab(page, 'Main').boundingBox())!
  const last = (await circuitTab(page, 'Circuit 2').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width * 0.8, last.y + last.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(names).toHaveText(['Main copy', 'Circuit 2', 'Main'])
  // The drag did not open the tab it carried.
  await expect(circuitTab(page, 'Main copy')).toHaveAttribute('aria-current', 'page')
})

test('a part carried to the edge of the canvas moves the view along', async ({ page }) => {
  await newProject(page)
  const or = await dropPart(page, 'OR', await onCanvas(page, -160))
  const and = await dropPart(page, 'AND', await onCanvas(page, 80))
  const still = await partAt(page, or)
  const from = await partAt(page, and)
  const box = (await page.locator('canvas.canvas').boundingBox())!
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 4, from.y, { steps: 10 })
  // Resting at the edge, the view keeps moving: the part that stays put goes the other way.
  await expect.poll(async () => (await partAt(page, or)).x, { timeout: 3000 }).toBeLessThan(still.x - 60)
  await page.mouse.up()
  // The carried part landed under the pointer, far past where the view first ended.
  const landed = await partAt(page, and)
  expect(landed.x).toBeGreaterThan(box.x + box.width - 80)
})

test('the status bar writes the value beside every wire, and remembers it', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'NOT', await onCanvas(page))
  const values = page.getByRole('button', { name: 'Values', exact: true })
  await expect(values).toHaveAttribute('aria-pressed', 'false')
  await values.click()
  await expect(values).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Values', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('a double-click writes a text in place on the canvas, and the inspector makes it a bold heading', async ({ page }) => {
  await newProject(page)
  const at = await onCanvas(page, 40, 40)
  await page.mouse.click(at.x, at.y, { button: 'right' })
  await page.getByRole('menu', { name: 'Canvas' }).getByRole('menuitem', { name: 'Add a text here' }).click()
  const [text] = await parts(page)
  const there = await partAt(page, text.id)
  await page.mouse.dblclick(there.x, there.y)
  const field = page.locator('.inline-text')
  await expect(field).toBeFocused()
  await field.fill('Carry chain')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  const writing = page.locator('.inspector [data-name-field]')
  await expect(writing).toHaveValue('Carry chain')

  await page.locator('.inspector').getByLabel('Size').selectOption({ label: 'Heading' })
  await page.locator('.inspector').getByRole('checkbox', { name: 'Bold' }).check()
  await expect(page.locator('.inspector').getByRole('checkbox', { name: 'Bold' })).toBeChecked()
  // Each is one step back.
  await page.locator('canvas.canvas').focus()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(page.locator('.inspector').getByLabel('Size')).toHaveValue('1')
  await page.keyboard.press('Control+z')
  await expect(writing).not.toHaveValue('Carry chain')
})

test('the mouse resting on a tab shows a picture of that circuit', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'AND', await onCanvas(page))
  await page.locator('.tab-add').click()
  await page.keyboard.press('Escape')
  await expect(circuitTab(page, 'Circuit 2')).toHaveAttribute('aria-current', 'page')
  await circuitTab(page, 'Main').hover()
  const card = page.locator('.tab-preview')
  await expect(card).toBeVisible()
  await expect(card).toContainText('Main')
  await expect(card).toContainText('1 part')
  await expect(card.locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml/)
  await page.mouse.move(10, 400)
  await expect(card).toHaveCount(0)
})
