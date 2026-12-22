import { expect, test } from '@playwright/test'
import { visit } from './helpers.ts'

test('the test table of an example runs and says which rows pass', async ({ page }) => {
  await visit(page)
  await page.getByRole('dialog').getByRole('button', { name: /Two-bit adder/ }).first().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: /Test table/ }).click()
  const dialog = page.getByRole('dialog', { name: /Test table/ })
  await dialog.getByRole('button', { name: 'Fill from the circuit' }).click()
  await dialog.getByRole('button', { name: 'Run the tests' }).click()
  await expect(dialog.getByText(/All \d+ rows passed/)).toBeVisible()
  // A row made wrong on purpose fails, with what it should show.
  const field = dialog.getByRole('textbox')
  const text = await field.inputValue()
  const lines = text.trim().split('\n')
  const last = lines[lines.length - 1].replace(/(\d)$/, (digit) => (digit === '0' ? '1' : '0'))
  await field.fill([...lines.slice(0, -1), last].join('\n'))
  await dialog.getByRole('button', { name: 'Run the tests' }).click()
  await expect(dialog.getByText(/1 failed/)).toBeVisible()
  await expect(dialog.getByText(/should be/)).toBeVisible()
})
