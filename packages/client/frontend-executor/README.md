---
description: "Model-facing app_render tool and the browser execution channel that renders mermaid diagrams on the user's connected DSH page."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-frontend-executor

English | [中文](README.zh.md)

## Summary

`app_render` turns mermaid source into a conversation image. The Host validates it, forwards one Agent-scoped render request to the page the user has open, commits the returned PNG as an attachment, and copies it to `.dsh/figures/` in the Session workspace, naming that relative path so a reply can show the diagram with ordinary Markdown. The page renders with its pinned mermaid build under `securityLevel: 'strict'`, then rasterizes the SVG through the browser's own image and canvas pipeline, so fonts and layout come from the user's machine. Without a connected page the tool fails immediately instead of hanging.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The Host half registers `app_render` while a Client transport is mounted, so Web and desktop expose it and a headless profile never does. A call accepts mermaid source, an optional `theme` (`default`, `dark`, `forest`, `neutral`), an optional `scale` (1 through 4, default 2), and an optional `#RRGGBB` background. The result is one persisted PNG attachment rendered into the conversation as an image block plus a line naming its size and scale and, when the workspace copy succeeded, its path.

Failures stay readable and never produce a partial image:

- No page is connected: `frontend-unavailable`, with a hint to open the session in the Web or desktop app.
- The page does not answer within 20 seconds: `frontend-timeout`.
- The turn is interrupted: `frontend-cancelled`, and no image is committed.
- The source does not parse or render: `mermaid-invalid`, carrying mermaid's own first error line.
- The generated image exceeds the 8192px edge or the deployment's image limits: `artifact-too-large`.
- The page returns bytes that are not a valid PNG: `raster-failed`.

## Understand the implementation

The channel is one forwarded Cordis waterfall, `frontend-executor/request`, allowlisted beside `approval/request` and `user-questions/request`. The Host dispatches it through the calling Agent's scope, and the Gateway delivers it only to that Agent's owning page. The request carries its Agent and cancellation lifetime on the Host side; the forwarding layer strips both before transport and injects the page-side equivalents, so the payload needs no custom serialization.

The page half loads mermaid through a dynamic import, so a session that never renders never downloads it. Rendering is serialized because mermaid identifies its temporary DOM node by caller-supplied id, and each render removes its node. The rasterizer refuses documents containing `<script>`, event-handler attributes, external `href`/`src` references, `@import`, or external `url()` resources before decoding, then draws the SVG at the requested scale and encodes the canvas as PNG.

Durable state stays in the Session log: only the committed attachment reference and the rendered size reach history. Image bytes never enter the log. The `.dsh/figures/` copy is a derived convenience for Markdown references; a failed copy leaves the attachment intact and only omits the path line.

## Model Experience

### `app_render`

#### What the model sees

`app_render` is model-visible with parameters `mermaid` (required source), `theme`, `scale`, and `background`. Its result carries one image block plus a compact text envelope with dimensions, scale, and — when the workspace copy succeeded — the relative path of the PNG.

#### Token effect

One tool definition and one short result envelope per call. The diagram itself is an attachment, not tokens; the source the model wrote is already in its own message.

#### KV Cache effect

Adding the tool changes the cached system prefix once when the profile composition changes. Calls afterwards consume the cached prefix unchanged.

## Known Limitations and Deferred Work

- **No page, no render** — a headless deployment cannot answer the request; callers need a page-backed alternative when the tool is absent.
- **One diagram per call** — batches, multiple images, animation, and PDF output are out of scope.
- **Pinned mermaid version** — the version travels with this package; upgrading it can change diagram appearance and needs a fresh visual check.
- **Same-version rendering only** — the page guarantees consistent output for one source at one version; cross-version pixel equality is not promised.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The package specs under `tests/` drive the Host tool and the page renderer directly. `apps/web/tests/frontend-executor.e2e.ts` covers the assembled route only: it launches the Web scaffold, needs a model key, and is skipped without `DEEPSEEK_API_KEY`, because the answer comes from a live page rather than a replay fixture.

</details>
