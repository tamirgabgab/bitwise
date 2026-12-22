import { expect, test } from '@playwright/test'
import { partAt, parts, visit } from './helpers.ts'

test('the timing diagram lists its changes, and the heat map comes on', async ({ page }) => {
  await visit(page)
  await page.getByRole('dialog').getByRole('button', { name: /A glitch/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Timing diagram', exact: true }).click()
  const timing = page.getByRole('region', { name: 'Timing diagram' })
  await timing.getByRole('button', { name: 'List', exact: true }).click()
  const list = timing.getByRole('table')
  await expect(list.getByRole('columnheader', { name: 'Tick' })).toBeVisible()
  const before = await list.getByRole('row').count()
  await page.getByRole('region', { name: 'Presentation steps' }).getByRole('button', { name: 'Next step' }).click()
  await expect.poll(() => list.getByRole('row').count()).toBeGreaterThan(before)

  const heat = page.getByRole('button', { name: 'Heat map' })
  await heat.click()
  await expect(heat).toHaveAttribute('aria-pressed', 'true')
})

test('a named circuit is looked into with the values of that use', async ({ page }) => {
  await visit(page)
  await page.getByRole('dialog').getByRole('button', { name: /Two-bit adder/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const used = (await parts(page)).find((part) => part.type === 'circuit')!
  const at = await partAt(page, used.id)
  await page.mouse.click(at.x + 30, at.y + 20, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Look inside' }).click()
  const inside = page.getByRole('dialog', { name: /^Inside / })
  await expect(inside.getByRole('img', { name: /^The inside of / })).toBeVisible()
  await inside.getByRole('button', { name: 'Close the view inside' }).click()
  await expect(inside).toHaveCount(0)
})
