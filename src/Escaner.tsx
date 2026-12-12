import { useEffect, useRef, useState } from 'react'
import type { DecodeHintType as TipoHint } from '@zxing/library'

interface Props {
  onLeer: (texto: string) => void
  onCerrar: () => void
}

const MSG_ERROR = 'No se pudo abrir la cámara. Escribe el número o usa el lector USB.'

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
    let parar: (() => void) | undefined
    ;(async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ])
        if (!vivo || !video.current) return
        const hints = new Map<TipoHint, unknown>()
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.PDF_417, // Timbre Electrónico SII
          BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.CODE_93,
          BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A,
          BarcodeFormat.ITF, BarcodeFormat.CODABAR,
        ])
        hints.set(DecodeHintType.TRY_HARDER, true)
        const lector = new BrowserMultiFormatReader(hints)
        // El PDF417 es denso: pedimos la cámara trasera en alta resolución.
        const controles = await lector.decodeFromConstraints(
          { video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } },
          video.current,
          (resultado, _err, ctl) => {
            if (!resultado || !vivo) return
            vivo = false
            ctl.stop()
            alLeer.current(resultado.getText())
          },
        )
        if (vivo) parar = () => controles.stop()
        else controles.stop()
      } catch {
        if (vivo) setError(MSG_ERROR)
      }
    })()
    return () => {
      vivo = false
      parar?.()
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
