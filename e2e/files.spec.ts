import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { dropPart, newProject, onCanvas, parts } from './helpers.ts'

const menu = async (page: import('@playwright/test').Page, row: string): Promise<void> => {
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${row}`) }).click()
}

test('a project saved as a file opens again as a project of its own', async ({ page }) => {
  await newProject(page)
  await dropPart(page, 'Input', await onCanvas(page, -80, 0))
  await dropPart(page, 'Output', await onCanvas(page, 80, 0))

  const saving = page.waitForEvent('download')
  await menu(page, 'Save the project as a file')
  const file = await (await saving).path()
  const text = await readFile(file, 'utf8')
  expect(JSON.parse(text)).toHaveProperty('format')

  await newProject(page)
  expect(await parts(page)).toHaveLength(0)
  const choosing = page.waitForEvent('filechooser')
  await menu(page, 'Open a project file')
  await (await choosing).setFiles(file)
  await expect.poll(async () => (await parts(page)).map((part) => part.type).sort()).toEqual(['input', 'output'])
})

test('a share link carries the project into another tab', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await newProject(page)
  await dropPart(page, 'Input', await onCanvas(page, 0, 0))
  await menu(page, 'Copy a link to this project')
  // The link is packed before it is copied, so the clipboard fills a moment later.
  let link = ''
  await expect
    .poll(async () => (link = await page.evaluate(() => navigator.clipboard.readText())))
    .toMatch(/#n=.*&p=/)

  const other = await context.newPage()
  await other.goto(link)
  await expect.poll(async () => (await parts(other)).map((part) => part.type)).toEqual(['input'])
  // The address forgets the project once it is open, so a reload does not open it twice.
  await expect.poll(() => new URL(other.url()).hash).toBe('')
})

test('the code to embed shows the circuit in a page that runs it and edits nothing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await newProject(page)
  await dropPart(page, 'Input', await onCanvas(page, 0, 0))
  await menu(page, 'Copy code to embed this project in a web page')
  let code = ''
  await expect
    .poll(async () => (code = await page.evaluate(() => navigator.clipboard.readText())))
    .toMatch(/^<iframe src="[^"]*embed=1/)
  const src = code.match(/src="([^"]*)"/)![1].replace(/&amp;/g, '&')

  const other = await context.newPage()
  await other.goto(src)
  await expect.poll(async () => (await parts(other)).map((part) => part.type)).toEqual(['input'])
  await expect(other.getByRole('link', { name: 'Open in Bitwise' })).toHaveAttribute('href', /#n=.*&p=/)
  await expect(other.getByRole('button', { name: /^(Run|Pause)$/ })).toBeVisible()
  // No palette, no menus: and a key that would delete does nothing.
  await expect(other.locator('.palette')).toHaveCount(0)
  const canvas = other.locator('canvas.canvas')
  await canvas.click({ position: { x: 20, y: 20 } })
  await other.keyboard.press('Control+A')
  await other.keyboard.press('Delete')
  await expect.poll(async () => (await parts(other)).length).toBe(1)
  // The address keeps the project, so a reload shows it again.
  expect(new URL(other.url()).hash).toContain('embed=1')
})

test('a Logisim file opens as a project of its own', async ({ page }) => {
  await newProject(page)
  const circ = `<?xml version="1.0" encoding="UTF-8"?>
<project source="3.8.0" version="1.0">
  <lib desc="#Wiring" name="0"/>
  <lib desc="#Gates" name="1"/>
  <main name="inverter"/>
  <circuit name="inverter">
    <wire from="(100,100)" to="(170,100)"/>
    <wire from="(200,100)" to="(240,100)"/>
    <comp lib="0" loc="(100,100)" name="Pin"><a name="label" val="A"/></comp>
    <comp lib="1" loc="(200,100)" name="NOT Gate"/>
    <comp lib="0" loc="(240,100)" name="Pin"><a name="facing" val="west"/><a name="output" val="true"/><a name="label" val="Y"/></comp>
  </circuit>
</project>
`
  const choosing = page.waitForEvent('filechooser')
  await menu(page, 'Open a Logisim file')
  await (await choosing).setFiles({ name: 'inverter.circ', mimeType: 'application/xml', buffer: Buffer.from(circ) })
  await expect.poll(async () => (await parts(page)).map((part) => part.type).sort()).toEqual(['input', 'not', 'output'])
  await expect(page.locator('.tabs').getByText('inverter', { exact: true })).toBeVisible()
})
