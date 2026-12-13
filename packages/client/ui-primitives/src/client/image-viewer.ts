/** Optional image viewer registered by a client plugin; absent keeps the default lightbox. */

import type { ComponentType } from 'react'
import type { ImageLightboxProps } from './ImageLightbox.tsx'

/** Viewer face the attachment gallery consumes when a plugin provides one. */
export interface ImageViewerFace {
  /** Replaces the default lightbox; receives the same props. */
  readonly Lightbox: ComponentType<ImageLightboxProps>
}
