import { expect, test } from '@playwright/test'
import { dropPart, newProject, onCanvas, partAt, pinAt, wires } from './helpers.ts'

test('a click on a pin and a click on another connect them', async ({ page }) => {
  await newProject(page)
  const input = await dropPart(page, 'Input', await onCanvas(page, -160, 0))
  const output = await dropPart(page, 'Output', await onCanvas(page, 160, 0))
  const out = await pinAt(page, input, 'out')
  const into = await pinAt(page, output, 'in')
  await page.mouse.click(out.x, out.y)
  await page.mouse.click(into.x, into.y)
  await expect.poll(() => wires(page)).toEqual([[`${input}:out`, `${output}:in`]])
})

test('a selected wire is disconnected from its inspector', async ({ page }) => {
  await newProject(page)
  const input = await dropPart(page, 'Input', await onCanvas(page, -160, 0))
  const output = await dropPart(page, 'Output', await onCanvas(page, 160, 0))
  const out = await pinAt(page, input, 'out')
  const into = await pinAt(page, output, 'in')
  await page.mouse.click(out.x, out.y)
  await page.mouse.click(into.x, into.y)
  await expect.poll(async () => (await wires(page)).length).toBe(1)
  // The middle of the wire, on the straight line between the two pins.
  await page.mouse.click((out.x + into.x) / 2, out.y)
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect.poll(async () => (await wires(page)).length).toBe(0)
})

test('Esc lets go of a pin chosen by a click', async ({ page }) => {
  await newProject(page)
  const input = await dropPart(page, 'Input', await onCanvas(page, -160, 0))
  const out = await pinAt(page, input, 'out')
  await page.mouse.click(out.x, out.y)
  const bar = page.getByRole('group', { name: 'Connecting' })
  await expect(bar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(bar).toBeHidden()
})

test('a part dragged until its pin meets another pin is wired to it, in one step back', async ({ page }) => {
  await newProject(page)
  const input = await dropPart(page, 'Input', await onCanvas(page, -160, 0))
  const not = await dropPart(page, 'NOT', await onCanvas(page, 160, 80))
  expect(await wires(page)).toEqual([])
  const out = await pinAt(page, input, 'out')
  const into = await pinAt(page, not, 'in')
  const body = await partAt(page, not)
  await page.keyboard.press('Escape')
  await page.mouse.move(body.x, body.y)
  await page.mouse.down()
  await page.mouse.move(body.x + out.x - into.x, body.y + out.y - into.y, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => wires(page)).toEqual([[`${input}:out`, `${not}:in`]])
  await page.keyboard.press('Control+z')
  await expect.poll(() => wires(page)).toEqual([])
  await expect(page.locator('.toast').last()).toContainText('Undid: Move NOT and connect it')
})
