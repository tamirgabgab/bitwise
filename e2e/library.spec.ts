import { expect, test } from '@playwright/test'
import { visit } from './helpers.ts'

const openLibrary = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: /^Circuit library/ }).click()
  return page.getByRole('dialog', { name: 'Circuit library' })
}

test('a circuit put in the library is added to another project', async ({ page }) => {
  await visit(page)
  await page.getByRole('dialog').getByRole('button', { name: /Two-bit adder/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  let library = await openLibrary(page)
  await library.getByRole('button', { name: 'Put “Two-bit adder” in the library' }).click()
  await expect(library.getByText('In this project')).toBeVisible()
  await library.getByRole('button', { name: 'Close the library' }).click()

  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: /^Start a new project/ }).click()
  await expect(page.locator('.tabs').getByText('Two-bit adder', { exact: true })).toHaveCount(0)

  library = await openLibrary(page)
  await library.getByRole('button', { name: 'Add to the project' }).click()
  const tabs = page.locator('.tabs')
  for (const name of ['Two-bit adder', 'Full adder', 'Half adder']) {
    await expect(tabs.getByText(name, { exact: true })).toBeVisible()
  }
})
