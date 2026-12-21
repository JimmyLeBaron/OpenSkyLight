import { describe, expect, it } from 'vitest'
import {
  applyScreenPan,
  clientToSvg,
  svgToWorld,
  svgUnitsPerPixel,
  zoomAroundAnchor,
  type CameraState,
  type SvgSpace,
  type ViewportRect
} from '@shared/panZoom'

const KIOSK_SPACE: SvgSpace = { viewW: 1000, viewH: 500, worldCx: 500, worldCy: 295 }
const PHONE_SPACE: SvgSpace = { viewW: 1000, viewH: 540, worldCx: 500, worldCy: 295 }

function worldToClient(
  world: { x: number; y: number },
  cam: CameraState,
  rect: ViewportRect,
  space: SvgSpace
): { x: number; y: number } {
  const { svgScale, offsetX, offsetY } = svgUnitsPerPixel(rect, space)
  const svgX = space.viewW / 2 + cam.panX + cam.zoom * (world.x - space.worldCx)
  const svgY = space.viewH / 2 + cam.panY + cam.zoom * (world.y - space.worldCy)
  return {
    x: rect.left + offsetX + svgX * svgScale,
    y: rect.top + offsetY + svgY * svgScale
  }
}

describe('panZoom', () => {
  it('tracks finger drag 1:1 in CSS pixels across kiosk and phone sizes and zoom levels', () => {
    const cases: { rect: ViewportRect; space: SvgSpace; zoom: number }[] = [
      { rect: { left: 24, top: 120, width: 1552, height: 740 }, space: KIOSK_SPACE, zoom: 1.0 },
      { rect: { left: 24, top: 120, width: 1552, height: 740 }, space: KIOSK_SPACE, zoom: 2.1 },
      { rect: { left: 16, top: 80, width: 1248, height: 620 }, space: KIOSK_SPACE, zoom: 0.94 },
      { rect: { left: 16, top: 160, width: 358, height: 320 }, space: PHONE_SPACE, zoom: 1.45 }
    ]

    for (const { rect, space, zoom } of cases) {
      const startCam: CameraState = { zoom, panX: 15, panY: -10 }
      const ornamentWorld = { x: 418, y: 252 }
      const before = worldToClient(ornamentWorld, startCam, rect, space)

      const dx = 137
      const dy = -64
      const nextPan = applyScreenPan(startCam, dx, dy, zoom, rect, space)
      const after = worldToClient(ornamentWorld, { zoom, ...nextPan }, rect, space)

      expect(after.x - before.x).toBeCloseTo(dx, 5)
      expect(after.y - before.y).toBeCloseTo(dy, 5)
    }
  })

  it('keeps the world point glued to the midpoint between two fingers during pinch-to-zoom + pan', () => {
    const rect: ViewportRect = { left: 24, top: 120, width: 1552, height: 740 }
    const startCam: CameraState = { zoom: 1.0, panX: 0, panY: 8 }

    // Initial two-finger touch midpoint on screen
    const mid0Client = { x: 640, y: 410 }
    const mid0Svg = clientToSvg(mid0Client.x, mid0Client.y, rect, KIOSK_SPACE)
    const anchorWorld = svgToWorld(mid0Svg.x, mid0Svg.y, startCam, KIOSK_SPACE)

    // Fingers spread 1.75x wider while simultaneously shifting (+90, -45) px
    const mid1Client = { x: mid0Client.x + 90, y: mid0Client.y - 45 }
    const mid1Svg = clientToSvg(mid1Client.x, mid1Client.y, rect, KIOSK_SPACE)
    const nextCam = zoomAroundAnchor(anchorWorld, mid1Svg, startCam.zoom * 1.75, KIOSK_SPACE)

    const anchorAfterClient = worldToClient(anchorWorld, nextCam, rect, KIOSK_SPACE)
    expect(nextCam.zoom).toBeCloseTo(1.75, 5)
    expect(anchorAfterClient.x).toBeCloseTo(mid1Client.x, 5)
    expect(anchorAfterClient.y).toBeCloseTo(mid1Client.y, 5)
  })
})
