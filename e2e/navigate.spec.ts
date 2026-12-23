import { expect, test } from '@playwright/test'
import { circuitTab, dropPart, newProject, onCanvas, partAt, parts, pinAt } from './helpers.ts'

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
