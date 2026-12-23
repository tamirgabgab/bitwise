import { expect, test } from '@playwright/test'
import { dropPart, newProject, onCanvas, parts } from './helpers.ts'

test('a deleted project goes to the trash, comes back by Undo and from the trash', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'AND', await onCanvas(page))
  // Kept in the browser a moment after the change, then the next visit starts at home.
  await expect(page.locator('.statusbar')).toContainText('Saved')
  await page.reload()
  const home = page.getByRole('dialog')
  await expect(home.getByRole('heading', { name: /Projects in this browser/ })).toBeVisible()

  await home.getByRole('button', { name: 'Move Untitled project to the trash' }).click()
  const trash = home.getByRole('region', { name: /Trash/ })
  const kept = home.getByRole('region', { name: /Projects in this browser/ }).locator('.home-name')
  await expect(trash.getByText('Untitled project', { exact: true })).toBeVisible()
  // The message is drawn inside the open window, where its button can be reached.
  await home.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByText('Brought back “Untitled project”')).toBeVisible()
  await expect(trash).toHaveCount(0)
  // It is open again under its own name, with its part, and the empty stand-in is gone.
  await expect(kept).toHaveText(['Untitled project'])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await parts(page)).map((part) => part.type)).toEqual(['and'])

  // Through the trash this time.
  await page.reload()
  await home.getByRole('button', { name: 'Move Untitled project to the trash' }).click()
  await trash.getByRole('button', { name: 'Bring back Untitled project' }).click()
  await expect(trash).toHaveCount(0)
  // Beside the empty project that opened in its place, which only Undo takes away.
  await expect(kept).toHaveText(['Untitled project', 'Untitled project 2'])
})

test('a star makes a part a favorite, at the top of the palette from then on', async ({ page }) => {
  await newProject(page)
  const palette = page.getByRole('navigation', { name: 'Parts' })
  await palette.getByRole('button', { name: 'Counter', exact: true }).hover()
  await palette.getByRole('button', { name: 'Add Counter to favorites' }).click()
  const favorites = page.locator('#palette-favorites')
  await expect(favorites.getByRole('button', { name: 'Counter', exact: true })).toBeVisible()
  // Kept for the next visit, like the rest of the palette.
  await page.reload()
  await page.keyboard.press('Escape')
  await expect(favorites.getByRole('button', { name: 'Counter', exact: true })).toBeVisible()

  // The part's menu takes it away again.
  await favorites.getByRole('button', { name: 'Counter', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove from favorites' }).click()
  await expect(favorites).toHaveCount(0)
})

test('a table pasted on the canvas is built as a new circuit', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await newProject(page)
  await page.evaluate(() => navigator.clipboard.writeText('a\tb\tsum\tcarry\n0\t0\t0\t0\n0\t1\t1\t0\n1\t0\t1\t0\n1\t1\t0\t1'))
  await page.keyboard.press('Control+v')
  const dialog = page.getByRole('dialog', { name: 'Build from a table' })
  await expect(dialog.getByRole('columnheader')).toHaveText(['a', 'b', 'sum', 'carry'])
  await dialog.getByRole('button', { name: 'Inputs: lower' }).click()
  await dialog.getByRole('textbox', { name: 'Name of the circuit' }).fill('Half adder')
  await dialog.getByRole('button', { name: 'Build circuit' }).click()
  await expect(page.getByText('Built “Half adder” from the table')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Circuits' }).getByText('Half adder')).toBeVisible()
  const types = (await parts(page)).map((part) => part.type)
  expect(types.filter((type) => type === 'input')).toHaveLength(2)
  expect(types.filter((type) => type === 'output')).toHaveLength(2)
})
