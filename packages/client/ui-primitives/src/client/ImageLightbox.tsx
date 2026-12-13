import type { HTMLAttributes } from 'react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconCloseOutlineRegular } from './icons/index.tsx'
import css from './ImageLightbox.module.css'

/** Lightbox strings the owner resolves from its own locale namespace. */
export interface ImageLightboxLabels {
  /** Accessible name of the preview dialog. */
  dialog: string
  /** Accessible label of the close control. */
  close: string
}

/** Props of the default original-image preview. */
export interface ImageLightboxProps {
  /** Original image URL. */
  src: string
  /** Image alt text. */
  alt: string
  /** Dialog and close-control strings. */
  labels: ImageLightboxLabels
  /** Dismiss callback owned by the opener. */
  onClose: () => void
  /** Optional original-image gesture bindings. */
  contextMenuProps?: Pick<HTMLAttributes<HTMLElement>, 'onContextMenu' | 'onKeyDown' | 'tabIndex'> | undefined
}

/**
 * Document-level original-image preview opened by clicking a thumbnail: fits
 * the image to the viewport and closes on Escape, backdrop press, or the close
 * control, restoring focus to the opener. Rendered through a body portal so an
 * opener inside a transformed or filtered ancestor cannot trap the fixed
 * backdrop. A client plugin may replace it through the optional `imageViewer`
 * service.
 *
 * @param props - image URL, alt text, labels, and the dismiss callback.
 * @returns the modal preview dialog.
 */
export function ImageLightbox({ src, alt, labels, onClose, contextMenuProps }: ImageLightboxProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
      if (event.key === 'Tab') { event.preventDefault(); closeRef.current?.focus() }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      restoreRef.current?.focus()
    }
  }, [onClose])

  return createPortal(
    <div className={css.backdrop} role="dialog" aria-modal="true" aria-label={labels.dialog}>
      <div className={css.stage}>
        <div className={css.mask} aria-hidden="true" onMouseDown={onClose} />
        <img className={css.image} data-ready src={src} alt={alt} draggable={false} {...contextMenuProps} />
        <button ref={closeRef} type="button" className={css.close} aria-label={labels.close} onClick={onClose}>
          <IconCloseOutlineRegular size={16} />
        </button>
      </div>
    </div>,
    document.body,
  )
}
