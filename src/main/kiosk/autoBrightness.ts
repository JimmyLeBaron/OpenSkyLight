import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  evaluateBrightnessCurve,
  learnCurvePoint,
  lightLevelLabel,
  REFERENCE_EXPOSURE,
  sampleToLightLevel,
  smoothLightLevel,
  trimmedMeanLuma,
  type AutoBrightnessStatus
} from '@shared/autoBrightness'
import { resolveFfmpegPath } from '../services/cameraService'
import type { SettingsService } from '../services/settingsService'
import type { Kiosk } from './kiosk'
import { getDdcBrightness, setDdcBrightness } from './brightness'

const execFileAsync = promisify(execFile)

const DEFAULT_SAMPLE_INTERVAL_MS = 60_000
const STARTUP_DELAY_MS = 3_000
const DEFAULT_DEADBAND = 3
const FRAME_WIDTH = 64
const FRAME_HEIGHT = 48
const FRAME_BYTES = FRAME_WIDTH * FRAME_HEIGHT

export type AmbientSampleResult =
  | {
      ok: true
      luma: number
      exposure: number | null
      mode: 'manual' | 'auto'
      device: string
    }
  | {
      ok: false
      reason: 'busy' | 'unavailable' | 'error'
      message: string
    }

const PYTHON_CAPTURE_SCRIPT = `
import errno, fcntl, json, os, struct, subprocess, sys

ffmpeg_path = sys.argv[1]
preferred_exp = int(sys.argv[2])

VIDIOC_QUERYCAP = 0x80685600
VIDIOC_QUERYCTRL = 0xC0445624
VIDIOC_G_CTRL = 0xC008561B
VIDIOC_S_CTRL = 0xC008561C
V4L2_CAP_VIDEO_CAPTURE = 0x00000001
V4L2_CAP_DEVICE_CAPS = 0x80000000
V4L2_CTRL_FLAG_DISABLED = 0x0001
CID_AE = 0x009a0901
CID_EXP = 0x009a0902
FRAME_SIZE = ${FRAME_BYTES}

def emit(obj):
    sys.stdout.write(json.dumps(obj))

def find_capture_device():
    saw_busy = False
    for idx in range(10):
        dev = f"/dev/video{idx}"
        if not os.path.exists(dev):
            continue
        fd = None
        try:
            fd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
            cap = bytearray(104)
            fcntl.ioctl(fd, VIDIOC_QUERYCAP, cap)
            capabilities, device_caps = struct.unpack_from("<II", cap, 84)
            caps = device_caps if (capabilities & V4L2_CAP_DEVICE_CAPS) else capabilities
            if caps & V4L2_CAP_VIDEO_CAPTURE:
                return dev, None
        except OSError as e:
            if e.errno == errno.EBUSY:
                saw_busy = True
        finally:
            if fd is not None:
                os.close(fd)
    if saw_busy:
        return None, "busy"
    return None, "unavailable"

def query_ctrl(fd, cid):
    buf = bytearray(68)
    struct.pack_into("<I", buf, 0, cid)
    try:
        fcntl.ioctl(fd, VIDIOC_QUERYCTRL, buf)
    except OSError:
        return None
    _id, _typ, _name, mn, mx, _step, _def, flags = struct.unpack_from("<II32siiiiI", buf, 0)
    if flags & V4L2_CTRL_FLAG_DISABLED:
        return None
    return (mn, mx)

def get_ctrl(fd, cid):
    buf = bytearray(struct.pack("<Ii", cid, 0))
    fcntl.ioctl(fd, VIDIOC_G_CTRL, buf)
    return struct.unpack("<Ii", buf)[1]

def set_ctrl(fd, cid, val):
    buf = bytearray(struct.pack("<Ii", cid, int(val)))
    fcntl.ioctl(fd, VIDIOC_S_CTRL, buf)

def trimmed_mean(frame):
    arr = sorted(frame)
    n = len(arr)
    drop = int(n * 0.1)
    end = n - drop
    if end <= drop:
        return float(arr[n // 2])
    return sum(arr[drop:end]) / (end - drop)

def grab_luma(dev, frames=4):
    p = subprocess.run(
        [
            ffmpeg_path,
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "v4l2",
            "-i",
            dev,
            "-vf",
            "scale=${FRAME_WIDTH}:${FRAME_HEIGHT}",
            "-frames:v",
            str(frames),
            "-f",
            "rawvideo",
            "-pix_fmt",
            "gray",
            "pipe:1",
        ],
        capture_output=True,
        timeout=8,
    )
    if p.returncode != 0:
        err = p.stderr.decode("utf-8", "ignore").strip()
        if "busy" in err.lower():
            return None, ("busy", "Webcam is currently in use")
        return None, ("error", err[:160] or "Failed to read frame from webcam")
    data = p.stdout
    if len(data) < FRAME_SIZE:
        return None, ("error", "Incomplete webcam frame")
    return trimmed_mean(data[-FRAME_SIZE:]), None

def main():
    dev, err_reason = find_capture_device()
    if dev is None:
        if err_reason == "busy":
            emit({"ok": False, "reason": "busy", "message": "Webcam is currently in use"})
        else:
            emit({"ok": False, "reason": "unavailable", "message": "No webcam detected"})
        return

    fd = None
    orig_ae = None
    orig_exp = None
    manual_supported = False
    exp_min = 0
    exp_max = 0

    try:
        try:
            fd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
        except OSError as e:
            if e.errno == errno.EBUSY:
                emit({"ok": False, "reason": "busy", "message": "Webcam is currently in use"})
                return
            emit({"ok": False, "reason": "error", "message": str(e)})
            return

        ae_info = query_ctrl(fd, CID_AE)
        exp_info = query_ctrl(fd, CID_EXP)
        if ae_info is not None and exp_info is not None:
            exp_min, exp_max = exp_info
            orig_ae = get_ctrl(fd, CID_AE)
            orig_exp = get_ctrl(fd, CID_EXP)
            manual_supported = True
        os.close(fd)
        fd = None

        if not manual_supported:
            luma, err = grab_luma(dev, frames=5)
            if err is not None:
                emit({"ok": False, "reason": err[0], "message": err[1]})
                return
            emit({"ok": True, "luma": round(luma, 2), "exposure": None, "mode": "auto", "device": dev})
            return

        low_exp = max(exp_min, 25)
        high_exp = min(exp_max, 624)
        exp = max(exp_min, min(exp_max, preferred_exp))

        fd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
        set_ctrl(fd, CID_AE, 1)
        set_ctrl(fd, CID_EXP, exp)
        os.close(fd)
        fd = None

        luma, err = grab_luma(dev, frames=4)
        if err is not None:
            emit({"ok": False, "reason": err[0], "message": err[1]})
            return

        if luma < 15 and exp < high_exp:
            exp = high_exp
            fd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
            set_ctrl(fd, CID_EXP, exp)
            os.close(fd)
            fd = None
            luma2, err2 = grab_luma(dev, frames=4)
            if err2 is None:
                luma = luma2
        elif luma > 225 and exp > low_exp:
            exp = low_exp
            fd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
            set_ctrl(fd, CID_EXP, exp)
            os.close(fd)
            fd = None
            luma2, err2 = grab_luma(dev, frames=4)
            if err2 is None:
                luma = luma2

        emit({"ok": True, "luma": round(luma, 2), "exposure": exp, "mode": "manual", "device": dev})
    except subprocess.TimeoutExpired:
        emit({"ok": False, "reason": "error", "message": "Webcam capture timed out"})
    except OSError as e:
        if e.errno == errno.EBUSY:
            emit({"ok": False, "reason": "busy", "message": "Webcam is currently in use"})
        else:
            emit({"ok": False, "reason": "error", "message": str(e)})
    except Exception as e:
        emit({"ok": False, "reason": "error", "message": str(e)[:160]})
    finally:
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
        if manual_supported:
            rfd = None
            try:
                rfd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
                if orig_exp is not None:
                    set_ctrl(rfd, CID_EXP, orig_exp)
                if orig_ae is not None:
                    set_ctrl(rfd, CID_AE, orig_ae)
            except OSError:
                pass
            finally:
                if rfd is not None:
                    try:
                        os.close(rfd)
                    except OSError:
                        pass

main()
`

async function captureWithFfmpegFallback(ffmpegPath: string): Promise<AmbientSampleResult> {
  try {
    const { stdout } = await execFileAsync(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'v4l2',
        '-i',
        '/dev/video0',
        '-vf',
        `scale=${FRAME_WIDTH}:${FRAME_HEIGHT}`,
        '-frames:v',
        '5',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'gray',
        'pipe:1'
      ],
      { timeout: 8_000, encoding: 'buffer', maxBuffer: 1024 * 1024 }
    )
    if (stdout.length < FRAME_BYTES) {
      return { ok: false, reason: 'error', message: 'Incomplete webcam frame' }
    }
    const lastFrame = stdout.subarray(stdout.length - FRAME_BYTES)
    const luma = trimmedMeanLuma(lastFrame)
    return {
      ok: true,
      luma: Math.round(luma * 100) / 100,
      exposure: null,
      mode: 'auto',
      device: '/dev/video0'
    }
  } catch (err) {
    const e = err as { code?: string; stderr?: Buffer | string; message?: string }
    const stderr = typeof e.stderr === 'string' ? e.stderr : e.stderr?.toString('utf8') ?? ''
    if (/busy/i.test(stderr) || /busy/i.test(e.message ?? '')) {
      return { ok: false, reason: 'busy', message: 'Webcam is currently in use' }
    }
    if (/No such file or directory/i.test(stderr) || e.code === 'ENOENT') {
      return { ok: false, reason: 'unavailable', message: 'No webcam detected' }
    }
    return { ok: false, reason: 'error', message: (stderr.trim() || e.message || 'Webcam capture failed').slice(0, 160) }
  }
}

export async function captureWebcamAmbientLight(
  preferredExposure: number = REFERENCE_EXPOSURE
): Promise<AmbientSampleResult> {
  if (process.platform !== 'linux') {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'Webcam auto-brightness is only supported on Linux'
    }
  }
  const ffmpegPath = resolveFfmpegPath()
  if (!ffmpegPath) {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'ffmpeg binary not found'
    }
  }
  try {
    const { stdout } = await execFileAsync(
      'python3',
      ['-c', PYTHON_CAPTURE_SCRIPT, ffmpegPath, String(Math.round(preferredExposure))],
      { timeout: 10_000, maxBuffer: 256 * 1024 }
    )
    const parsed = JSON.parse(stdout.trim()) as AmbientSampleResult
    if (parsed && typeof parsed === 'object' && typeof parsed.ok === 'boolean') {
      return parsed
    }
    return { ok: false, reason: 'error', message: 'Unexpected webcam sensor output' }
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (e.code === 'ENOENT') {
      return captureWithFfmpegFallback(ffmpegPath)
    }
    return {
      ok: false,
      reason: 'error',
      message: (e.message ?? 'Webcam sensor failed').slice(0, 160)
    }
  }
}

export function createAutoBrightnessService(deps: {
  settings: SettingsService
  kiosk: Pick<Kiosk, 'isSleeping' | 'onSleepChange'>
  broadcast: (ch: string, p: unknown) => void
  getBrightness?: typeof getDdcBrightness
  setBrightness?: typeof setDdcBrightness
  sampleAmbient?: (preferredExposure?: number) => Promise<AmbientSampleResult>
  sampleIntervalMs?: number
  deadband?: number
  now?: () => number
}) {
  const {
    settings,
    kiosk,
    broadcast,
    getBrightness = getDdcBrightness,
    setBrightness = setDdcBrightness,
    sampleAmbient = captureWebcamAmbientLight,
    sampleIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS,
    deadband = DEFAULT_DEADBAND,
    now = () => Date.now()
  } = deps

  let timer: NodeJS.Timeout | null = null
  let startupTimer: NodeJS.Timeout | null = null
  let unsubscribeSleep: (() => void) | null = null
  let sampling = false
  let wasEnabled = false
  let smoothedLight: number | null = null
  let lastAppliedBrightness: number | null = null
  let lastExposure: number | null = null

  const status: AutoBrightnessStatus = {
    enabled: false,
    state: 'idle',
    cameraAvailable: true,
    lightLevel: null,
    lightLabel: null,
    targetBrightness: null,
    currentBrightness: null,
    exposureMode: null,
    customized: false,
    lastSampledAt: null,
    error: null
  }

  function syncFromSettings(): { enabled: boolean; curve: { light: number; brightness: number }[] } {
    const cfg = settings.getAll().autoBrightness
    status.enabled = cfg.enabled
    status.customized = cfg.curve.length > 0
    return cfg
  }

  function clearTimers(): void {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    if (startupTimer) {
      clearTimeout(startupTimer)
      startupTimer = null
    }
  }

  function startInterval(): void {
    if (timer) return
    timer = setInterval(() => {
      void sampleNow(false)
    }, sampleIntervalMs)
  }

  async function sampleNow(forceApply = false): Promise<AutoBrightnessStatus> {
    const cfg = syncFromSettings()
    if (!cfg.enabled) {
      status.state = 'idle'
      status.error = null
      return getStatus()
    }
    if (kiosk.isSleeping()) {
      status.state = 'sleeping'
      status.error = null
      return getStatus()
    }
    if (sampling) return getStatus()

    sampling = true
    try {
      const display = await getBrightness()
      if (!display.supported) {
        status.state = 'display_unsupported'
        status.error = display.error ?? 'No DDC/CI external display detected'
        broadcast('push:dataChanged', { domain: 'brightness' })
        return getStatus()
      }
      if (lastAppliedBrightness === null && display.value !== null) {
        lastAppliedBrightness = display.value
      }
      status.currentBrightness = lastAppliedBrightness ?? display.value

      const sample = await sampleAmbient(lastExposure ?? REFERENCE_EXPOSURE)
      if (!sample.ok) {
        if (sample.reason === 'busy') {
          status.state = 'camera_busy'
          status.cameraAvailable = true
          status.error = sample.message
        } else if (sample.reason === 'unavailable') {
          status.state = 'camera_unavailable'
          status.cameraAvailable = false
          status.error = sample.message
        } else {
          status.state = 'error'
          status.error = sample.message
        }
        broadcast('push:dataChanged', { domain: 'brightness' })
        return getStatus()
      }

      if (sample.mode === 'manual' && sample.exposure !== null) {
        lastExposure = sample.exposure
      }

      const rawLight = sampleToLightLevel({
        luma: sample.luma,
        exposure: sample.exposure,
        mode: sample.mode
      })
      smoothedLight = smoothLightLevel(smoothedLight, rawLight)

      const latestCfg = syncFromSettings()
      if (!latestCfg.enabled) {
        status.state = 'idle'
        status.error = null
        return getStatus()
      }

      const target = evaluateBrightnessCurve(smoothedLight, latestCfg.curve)
      status.cameraAvailable = true
      status.state = 'active'
      status.lightLevel = smoothedLight
      status.lightLabel = lightLevelLabel(smoothedLight)
      status.targetBrightness = target
      status.exposureMode = sample.mode
      status.lastSampledAt = new Date(now()).toISOString()
      status.error = null

      const shouldApply =
        forceApply || lastAppliedBrightness === null || Math.abs(target - lastAppliedBrightness) >= deadband
      if (shouldApply) {
        const applied = await setBrightness(target)
        lastAppliedBrightness = applied.value
        status.currentBrightness = applied.value
      }

      broadcast('push:dataChanged', { domain: 'brightness' })
      return getStatus()
    } catch (err) {
      status.state = 'error'
      status.error = err instanceof Error ? err.message : 'Auto-brightness update failed'
      broadcast('push:dataChanged', { domain: 'brightness' })
      return getStatus()
    } finally {
      sampling = false
    }
  }

  function applySettings(): void {
    const cfg = syncFromSettings()
    if (cfg.enabled) {
      startInterval()
      if (!wasEnabled) {
        wasEnabled = true
        void sampleNow(true)
      }
    } else {
      wasEnabled = false
      clearTimers()
      status.state = 'idle'
      status.error = null
      broadcast('push:dataChanged', { domain: 'brightness' })
    }
  }

  function start(): void {
    const cfg = syncFromSettings()
    wasEnabled = cfg.enabled
    unsubscribeSleep = kiosk.onSleepChange((sleeping) => {
      const current = syncFromSettings()
      if (!current.enabled) return
      if (sleeping) {
        status.state = 'sleeping'
        status.error = null
        broadcast('push:dataChanged', { domain: 'brightness' })
      } else {
        void sampleNow(true)
      }
    })
    if (cfg.enabled) {
      startInterval()
      startupTimer = setTimeout(() => {
        startupTimer = null
        void sampleNow(false)
      }, STARTUP_DELAY_MS)
    }
  }

  function stop(): void {
    clearTimers()
    if (unsubscribeSleep) {
      unsubscribeSleep()
      unsubscribeSleep = null
    }
  }

  function recordManualAdjustment(value: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(value)))
    lastAppliedBrightness = clamped
    status.currentBrightness = clamped

    const cfg = syncFromSettings()
    if (cfg.enabled && smoothedLight !== null) {
      const nextCurve = learnCurvePoint(cfg.curve, smoothedLight, clamped)
      settings.set({ autoBrightness: { ...cfg, curve: nextCurve } })
      status.targetBrightness = clamped
      status.customized = true
      broadcast('push:dataChanged', { domain: 'settings' })
    }
    broadcast('push:dataChanged', { domain: 'brightness' })
  }

  async function resetCurve(): Promise<AutoBrightnessStatus> {
    const cfg = syncFromSettings()
    settings.set({ autoBrightness: { ...cfg, curve: [] } })
    status.customized = false
    if (cfg.enabled && smoothedLight !== null && !kiosk.isSleeping()) {
      const target = evaluateBrightnessCurve(smoothedLight, [])
      status.targetBrightness = target
      try {
        const applied = await setBrightness(target)
        lastAppliedBrightness = applied.value
        status.currentBrightness = applied.value
      } catch (err) {
        status.state = 'error'
        status.error = err instanceof Error ? err.message : 'Failed to apply default brightness'
      }
    }
    broadcast('push:dataChanged', { domain: 'settings' })
    broadcast('push:dataChanged', { domain: 'brightness' })
    return getStatus()
  }

  function getStatus(): AutoBrightnessStatus {
    const cfg = syncFromSettings()
    if (!cfg.enabled) {
      status.state = 'idle'
    } else if (kiosk.isSleeping()) {
      status.state = 'sleeping'
    }
    return { ...status }
  }

  return {
    start,
    stop,
    applySettings,
    sampleNow,
    recordManualAdjustment,
    resetCurve,
    getStatus
  }
}

export type AutoBrightnessService = ReturnType<typeof createAutoBrightnessService>
