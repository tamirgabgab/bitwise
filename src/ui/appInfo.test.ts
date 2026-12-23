// @vitest-environment jsdom
import './domTesting.ts'
import { describe, expect, it } from 'vitest'
import { APP_VERSION, noteError, reportDetails } from './appInfo.ts'
import pkg from '../../package.json'

describe('the details of a bug report', () => {
  it('carries the version of package.json, the settings, and no more than the latest errors', () => {
    expect(APP_VERSION).toBe(pkg.version)
    for (let i = 1; i <= 7; i++) noteError(`Error number ${i}`)
    const details = reportDetails()
    expect(details).toContain(`Bitwise ${APP_VERSION} (web)`)
    expect(details).toContain('Radix: 2')
    expect(details).toContain('- Error number 7')
    expect(details).not.toContain('Error number 2')
  })
})
