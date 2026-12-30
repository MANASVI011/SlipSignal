import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'

export function Camera({ onCode }: { onCode: (s: string) => void }) {
  const frame = useRef<HTMLVideoElement>(null)
  const handler = useRef(onCode)
  handler.current = onCode
  const [error, setError] = useState(false)
  useEffect(() => {
    let dead = false,
      timer: number | undefined,
      stream: MediaStream | undefined
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (dead) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const video = frame.current!
        video.srcObject = stream
        await video.play()
        const canvas = document.createElement('canvas'),
          ctx = canvas.getContext('2d', { willReadFrequently: true })!
        function scan() {
          if (dead) return
          if (video.videoWidth) {
            canvas.width = Math.min(640, video.videoWidth)
            canvas.height = Math.round((video.videoHeight * canvas.width) / video.videoWidth)
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
            const hit = jsQR(data.data, data.width, data.height)
            if (hit) {
              handler.current(hit.data)
              return
            }
          }
          timer = window.setTimeout(scan, 180)
        }
        scan()
      } catch {
        if (!dead) setError(true)
      }
    }
    void start()
    return () => {
      dead = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  return error ? (
    <p className="warn">Camera unavailable. Enter the code from the slip instead.</p>
  ) : (
    <video muted autoPlay playsInline ref={frame} />
  )
}
