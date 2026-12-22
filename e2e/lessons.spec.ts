import { expect, test } from '@playwright/test'
import { visit } from './helpers.ts'

test('a lesson opens with its steps, and the timing diagram rings its glitch', async ({ page }) => {
  await visit(page)
  await page.getByRole('dialog').getByRole('button', { name: /A glitch/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const steps = page.getByRole('region', { name: 'Presentation steps' })
  await expect(steps.getByRole('textbox')).toHaveValue(/which should always be 0/)

  await page.getByRole('button', { name: 'Timing diagram', exact: true }).click()
  const timing = page.getByRole('region', { name: 'Timing diagram' })
  await timing.getByRole('button', { name: 'Find glitches' }).click()
  await expect(timing.getByText('No glitches in view')).toBeVisible()
  // The next step turns A on, and Y flashes for one tick.
  await steps.getByRole('button', { name: 'Next step' }).click()
  await expect(timing.getByText('One glitch in view')).toBeVisible({ timeout: 10_000 })
})
