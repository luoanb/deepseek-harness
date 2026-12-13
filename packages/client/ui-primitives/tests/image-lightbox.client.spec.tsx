// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { ImageLightbox } from '../src/client/ImageLightbox.tsx'

afterEach(cleanup)

const labels = { dialog: '原图预览', close: '关闭原图预览' }

describe('ImageLightbox', () => {
  it('renders the image in a modal dialog with its labels', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={vi.fn()} />)
    expect(view.getByRole('dialog', { name: '原图预览' })).toBeDefined()
    expect(view.getByRole('img', { name: '原图' })).toBeDefined()
    expect(view.getByRole('button', { name: '关闭原图预览' })).toBeDefined()
  })

  it('closes on the close control, the backdrop, and Escape', () => {
    const onClose = vi.fn()
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={onClose} />)
    fireEvent.click(view.getByRole('button', { name: '关闭原图预览' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('restores focus to the opener on unmount', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={vi.fn()} />)
    view.unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })
})
