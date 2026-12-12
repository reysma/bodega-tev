import { test, expect } from '@playwright/test'
import { TED_FICTICIO } from './ted-datos'
import { leerTed, nombreTipoDte, normalizarRut } from '../src/ted'

test.describe('leerTed', () => {
  test('lee los campos del timbre', () => {
    const t = leerTed(TED_FICTICIO)
    expect(t).toMatchObject({
      rutEmisor: '11111111-1', tipoDoc: '52', folio: '99001', fecha: '2026-12-10',
      rutReceptor: '22222222-2', razonSocialReceptor: 'Cliente Ficticio E2E', monto: '15000', item1: 'Cajas de prueba',
    })
  })

  test('decodifica entidades XML y no toma el F del CAF', () => {
    const t = leerTed(TED_FICTICIO.replace('Cliente Ficticio E2E', 'Muebles &amp; Cía &lt;Ficticia&gt;'))
    expect(t?.razonSocialReceptor).toBe('Muebles & Cía <Ficticia>')
    expect(t?.folio).toBe('99001')
  })

  test('texto que no es TED devuelve null', () => {
    expect(leerTed('7801234567890')).toBeNull()
    expect(leerTed('GUIA-123')).toBeNull()
    expect(leerTed('<TED><DD><RE>1-9</RE></DD></TED>')).toBeNull() // sin folio
  })

  test('fecha inválida se ignora', () => {
    expect(leerTed(TED_FICTICIO.replace('2026-12-10', '10/12/2026'))?.fecha).toBeUndefined()
  })

  test('tipos de documento y RUT', () => {
    expect(nombreTipoDte('33')).toBe('Factura')
    expect(nombreTipoDte('52')).toBe('Guía de despacho')
    expect(nombreTipoDte('99')).toBe('Documento tipo 99')
    expect(normalizarRut('11.111.111-k')).toBe('11111111K')
  })
})
