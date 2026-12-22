import { expect, test } from '@playwright/test'
import { dropPart, onCanvas, parts, pinAt, visit } from './helpers.ts'

test('the first challenge is solved with one NAND, and the next level opens', async ({ page }) => {
  await visit(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Challenges' }).click()
  const levels = page.getByRole('dialog', { name: 'Challenges' })
  // A locked level has a lock and no button to start it.
  await expect(levels.getByRole('button', { name: /Start the level “AND from NAND”/ })).toHaveCount(0)
  await expect(levels.getByRole('img', { name: 'Locked' }).first()).toBeVisible()
  await levels.getByRole('button', { name: /Start the level “NOT from NAND”/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const bar = page.getByRole('region', { name: 'Challenge' })
  await expect(bar).toContainText('NOT from NAND')
  await bar.getByRole('button', { name: 'Check' }).click()
  await expect(bar).toContainText('should be')

  const nand = await dropPart(page, 'NAND', await onCanvas(page, 0, 140))
  const all = await parts(page)
  const a = all.find((part) => part.label === 'a')!.id
  const y = all.find((part) => part.label === 'y')!.id
  const wire = async (fromId: string, from: string, toId: string, to: string) => {
    const start = await pinAt(page, fromId, from)
    const end = await pinAt(page, toId, to)
    await page.mouse.click(start.x, start.y)
    await page.mouse.click(end.x, end.y)
  }
  await wire(a, 'out', nand, 'in0')
  await wire(a, 'out', nand, 'in1')
  await wire(nand, 'out', y, 'in')
  await bar.getByRole('button', { name: 'Check' }).click()
  await expect(bar).toContainText('Solved with one gate')
  await bar.getByRole('button', { name: 'Next level' }).click()
  await expect(page.getByRole('region', { name: 'Challenge' })).toContainText('AND from NAND')
})
