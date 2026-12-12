import { useEffect, useRef, useState } from 'react'
import { obtenerDetector } from './lectorCodigos'

interface Props {
  onLeer: (texto: string) => void
  onCerrar: () => void
}

const MSG_ERROR = 'No se pudo abrir la cámara. Usa "Foto del timbre", escribe el número o usa el lector USB.'
const INTERVALO_MS = 200

export default function Escaner({ onLeer, onCerrar }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  // Los callbacks cambian en cada render; se guardan en refs para no reiniciar la cámara.
  const alLeer = useRef(onLeer)
  useEffect(() => {
    alLeer.current = onLeer
  })

  useEffect(() => {
    let vivo = true
    let timer: number | undefined
    let flujo: MediaStream | undefined
    ;(async () => {
      try {
        const detector = await obtenerDetector()
        // El PDF417 es denso: cámara trasera en alta resolución.
        flujo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
        const v = video.current
        if (!vivo || !v) {
          flujo.getTracks().forEach((t) => t.stop())
          return
        }
        v.srcObject = flujo
        await v.play()
        const paso = async () => {
          if (!vivo) return
          try {
            if (v.readyState >= 2) {
              const texto = (await detector.detect(v)).find((r) => r.rawValue)?.rawValue
              if (texto && vivo) {
                vivo = false
                alLeer.current(texto)
                return
              }
            }
          } catch {
            // un cuadro que falla no detiene la lectura
          }
          if (vivo) timer = window.setTimeout(paso, INTERVALO_MS)
        }
        void paso()
      } catch {
        if (vivo) setError(MSG_ERROR)
      }
    })()
    return () => {
      vivo = false
      window.clearTimeout(timer)
      flujo?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return (
    <div className="escaner" role="dialog" aria-label="Escanear guía" data-testid="escaner">
      <video ref={video} muted playsInline />
      <div className="escaner-marco" aria-hidden="true" />
      <div className="escaner-pie">
        {error ? (
          <p role="alert" className="error">{error}</p>
        ) : (
          <p className="escaner-ayuda">Apunta al timbre electrónico (recuadro con puntos) o al código de barras</p>
        )}
        <button type="button" className="btn primario" onClick={onCerrar} data-testid="escaner-cancelar">
          {error ? 'Cerrar' : 'Cancelar'}
        </button>
      </div>
    </div>
  )
}
