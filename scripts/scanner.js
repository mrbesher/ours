import BinaryBitmap from '@zxing/library/es2015/core/BinaryBitmap'
import HybridBinarizer from '@zxing/library/es2015/core/common/HybridBinarizer'
import RGBLuminanceSource from '@zxing/library/es2015/core/RGBLuminanceSource'
import EAN13Reader from '@zxing/library/es2015/core/oned/EAN13Reader'
import EAN8Reader from '@zxing/library/es2015/core/oned/EAN8Reader'

// UPC-A appears as an EAN-13 with a leading zero. The catalog pads EAN-8 too.
const readers = [new EAN13Reader(), new EAN8Reader()]
export function decode(canvas) {
  const { width, height } = canvas
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
  const source = new RGBLuminanceSource(new Int32Array(pixels.buffer), width, height)
  const bitmap = new BinaryBitmap(new HybridBinarizer(source))
  for (const reader of readers) {
    try {
      return reader.decode(bitmap).getText()
    } catch {
      // No complete, checksum-valid symbol on these scan lines.
    }
  }
}

export async function scan(video, signal, found) {
  if (signal.aborted) return
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
  })
  let timer
  function stop() {
    clearTimeout(timer)
    stream.getTracks().forEach((track) => track.stop())
    video.srcObject = null
  }
  if (signal.aborted) return stop()
  signal.addEventListener('abort', stop, { once: true })
  video.srcObject = stream
  await video.play()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let frame = 0
  function read() {
    if (signal.aborted) return
    const w = video.videoWidth, h = video.videoHeight
    if (video.readyState >= 2 && w && h) {
      // Sample only the middle strip. Turn every third frame for vertical labels.
      const rotate = ++frame % 3 === 0
      const length = rotate ? h : w
      canvas.width = Math.min(length, 1280)
      canvas.height = 96
      const scale = canvas.width / length
      ctx.translate(canvas.width / 2, canvas.height / 2)
      if (rotate) ctx.rotate(Math.PI / 2)
      ctx.scale(scale, scale)
      ctx.drawImage(video, -w / 2, -h / 2)
      const code = decode(canvas)
      if (code) return found(code)
    }
    timer = setTimeout(read, 160)
  }
  read()
}
