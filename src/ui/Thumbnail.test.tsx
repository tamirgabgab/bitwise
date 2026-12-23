// @vitest-environment jsdom
import './domTesting.ts'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EXAMPLES } from '../editor/index.ts'
import { emptyProject, toProjectData } from '../editor/project.ts'
import { Thumbnail } from './Thumbnail.tsx'

describe('a project picture', () => {
  it('says a project with nothing in it is still empty, instead of a blank picture', async () => {
    render(<Thumbnail cacheKey="empty-test" data={() => toProjectData(emptyProject())} />)
    expect(await screen.findByText('Still empty')).toBeTruthy()
  })

  it('draws a project with parts in it', async () => {
    const { container } = render(<Thumbnail cacheKey="example-test" data={() => EXAMPLES[0].build()} />)
    await waitFor(() => expect(container.querySelector('img')).not.toBeNull())
    expect(screen.queryByText('Still empty')).toBeNull()
  })
})
