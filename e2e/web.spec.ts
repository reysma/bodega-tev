import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { TED_FICTICIO } from './ted-datos'
import { crearPng } from './pdf417'

// Credenciales desechables: archivo fuera del repo indicado en BODEGA_CRED.
const cred = JSON.parse(fs.readFileSync(process.env.BODEGA_CRED!, 'utf8'))
// Contraseña nueva aleatoria por corrida (cumple la política de Cognito); nada fijo en el repo.
const NUEVA = 'Zz9!' + randomBytes(9).toString('hex')
const errores: string[] = []

// JPEG ficticio de 2400x1800 generado con canvas en el navegador.
async function jpeg(page: Page, color: string) {
  const b64 = await page.evaluate((c) => {
    const cv = document.createElement('canvas'); cv.width = 2400; cv.height = 1800
    const x = cv.getContext('2d')!; x.fillStyle = c; x.fillRect(0, 0, 2400, 1800)
    return cv.toDataURL('image/jpeg', 0.8).split(',')[1]
  }, color)
  return { name: 'f.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }
}

async function entrar(page: Page, rol: 'admin' | 'operador') {
  await page.goto('/')
  await page.getByTestId('login-email').fill(cred[rol].email)
  await page.getByTestId('login-password').fill(cred[rol].clave)
  await page.getByTestId('login-submit').click()
  await page.getByTestId('nueva-password').fill(NUEVA)
  await page.getByTestId('nueva-password-submit').click()
  await expect(page.getByTestId('nav-recibida')).toBeVisible()
}

// Cámara falsa para probar el escáner sin hardware.
test.use({
  permissions: ['camera'],
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
})

test.beforeEach(({ page }) => {
  page.on('dialog', (d) => d.accept())
  page.on('console', (m) => { if (m.type() === 'error') errores.push(`${m.text()} ${m.location().url}`) })
  page.on('pageerror', (e) => errores.push(String(e)))
})

test.describe.serial('web por rol', () => {
  test('admin: cambia clave, ve Clientes y crea cliente', async ({ page }) => {
    await entrar(page, 'admin')
    await expect(page.getByTestId('nav-clientes')).toBeVisible()
    await page.getByTestId('nav-clientes').click()
    await page.getByTestId('cliente-nombre').fill('Cliente Ficticio E2E')
    await page.getByTestId('cliente-guardar').click()
    await expect(page.getByTestId('cliente-item').filter({ hasText: 'Cliente Ficticio E2E' }).first()).toBeVisible()
  })

  test('operador: sin Clientes y sin Borrar', async ({ page }) => {
    await entrar(page, 'operador')
    await expect(page.getByTestId('nav-clientes')).toHaveCount(0)
    await page.goto('/#/clientes')
    await expect(page.getByText('Sin permiso')).toBeVisible()
  })

  test('operador: validaciones y cargas recibida/despachada', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('login-email').fill(cred.operador.email)
    await page.getByTestId('login-password').fill(NUEVA)
    await page.getByTestId('login-submit').click()
    await expect(page.getByTestId('nav-recibida')).toBeVisible()

    await page.goto('/#/nueva/recibida')
    await page.getByTestId('guardar-carga').click()
    await expect(page.getByTestId('error-form')).toBeVisible()          // falta cliente y foto

    await page.getByTestId('campo-cliente').selectOption({ label: 'Cliente Ficticio E2E' })
    await page.getByTestId('guardar-carga').click()
    await expect(page.getByTestId('error-form')).toBeVisible()          // falta foto de carga

    await page.getByTestId('campo-numeroGuia').fill('GUIA-E2E-001')
    await page.getByTestId('campo-proveedor').fill('Proveedor Ficticio E2E')
    await expect(page.getByTestId('escanear-guia')).toBeVisible()
    await page.getByTestId('foto-guia').setInputFiles(await jpeg(page, '#888'))
    await page.getByTestId('foto-carga').setInputFiles(await jpeg(page, '#a33'))
    await page.getByTestId('foto-carga').setInputFiles(await jpeg(page, '#3a3'))
    await page.getByTestId('guardar-carga').click()
    await expect(page.getByTestId('editar-carga')).toBeVisible({ timeout: 30_000 })
    await page.goto('/#/recibida')
    await expect(page.getByTestId('carga-item').first()).toBeVisible()

    await page.goto('/#/nueva/despachada')
    // Lector USB: escribe la guía y manda Enter. No debe enviar el formulario.
    await page.getByTestId('campo-numeroGuia').fill('GUIA-E2E-001')
    await page.getByTestId('campo-numeroGuia').press('Enter')
    await expect(page.getByTestId('aviso-guia-existe')).toBeVisible()
    await expect(page).toHaveURL(/nueva\/despachada/)
    await page.getByTestId('copiar-guia').click()
    await expect(page.getByTestId('campo-proveedor')).toHaveValue('Proveedor Ficticio E2E')
    await expect(page.getByTestId('campo-cliente')).not.toHaveValue('')
    // Timbre SII (TED ficticio) pegado en el campo: guía = folio, fecha = FE.
    await page.getByTestId('campo-numeroGuia').fill(TED_FICTICIO)
    await page.getByTestId('campo-numeroGuia').press('Enter')
    await expect(page.getByTestId('campo-numeroGuia')).toHaveValue('99001')
    await expect(page.getByTestId('campo-fecha')).toHaveValue('2026-12-10')
    await expect(page.getByTestId('panel-ted')).toContainText('11111111-1')
    await expect(page.getByTestId('panel-ted')).toContainText('Cliente Ficticio E2E')
    await page.getByTestId('ted-proveedor').click()
    await expect(page.getByTestId('campo-proveedor')).toHaveValue('11111111-1')
    await page.getByTestId('campo-cliente').selectOption({ label: 'Cliente Ficticio E2E' })
    await page.getByTestId('campo-numeroGuia').fill('GUIA-E2E-002')
    await page.getByTestId('foto-carga').setInputFiles(await jpeg(page, '#33a'))
    await page.getByTestId('guardar-carga').click()
    await expect(page.getByTestId('editar-carga')).toBeVisible({ timeout: 30_000 })
    await page.goto('/#/despachada')
    await expect(page.getByTestId('carga-item').first()).toBeVisible()

    await page.getByTestId('carga-item').first().click()
    await expect(page.getByTestId('borrar-carga')).toHaveCount(0)
  })

  // Con la web publicada esto valida el CSP: wasm del lector, cámara y subida de fotos al bucket.
  test.describe('escáner', () => {
    test('operador: foto del timbre y cámara abren sin romper el CSP', async ({ page }) => {
      await page.goto('/')
      await page.getByTestId('login-email').fill(cred.operador.email)
      await page.getByTestId('login-password').fill(NUEVA)
      await page.getByTestId('login-submit').click()
      await expect(page.getByTestId('nav-recibida')).toBeVisible()
      await page.goto('/#/nueva/recibida')

      // Foto del timbre (PDF417 ficticio): carga el wasm y rellena guía y fecha.
      const png = Buffer.from(await crearPng(TED_FICTICIO), 'base64')
      await page.getByTestId('input-foto-timbre').setInputFiles({ name: 'timbre.png', mimeType: 'image/png', buffer: png })
      await expect(page.getByTestId('campo-numeroGuia')).toHaveValue('99001', { timeout: 30_000 })
      await expect(page.getByTestId('panel-ted')).toContainText('11111111-1')

      // Cámara (falsa): el escáner abre, pide la cámara y no muestra el error de "no se pudo abrir".
      await page.getByTestId('escanear-guia').click()
      await expect(page.getByTestId('escaner')).toBeVisible()
      await page.waitForTimeout(3000)
      await expect(page.getByTestId('escaner').locator('video')).toBeVisible()
      await expect(page.getByTestId('escaner').getByText('No se pudo abrir la cámara')).toHaveCount(0)
      await page.getByTestId('escaner-cancelar').click()
    })
  })

  test('admin: limpia cargas y cliente', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('login-email').fill(cred.admin.email)
    await page.getByTestId('login-password').fill(NUEVA)
    await page.getByTestId('login-submit').click()
    for (const tipo of ['recibida', 'despachada']) {
      await page.goto(`/#/${tipo}`)
      await expect(page.getByTestId('nueva-carga')).toBeVisible()
      await expect(page.getByTestId('carga-item').first()).toBeVisible({ timeout: 10_000 }).catch(() => {})
      while (await page.getByTestId('carga-item').count()) {
        await page.getByTestId('carga-item').first().click()
        await page.getByTestId('borrar-carga').click()
        await page.waitForTimeout(800)
      }
    }
    await page.goto('/#/clientes')
    const mios = page.getByTestId('cliente-item').filter({ hasText: 'Cliente Ficticio E2E' })
    await expect(mios.first()).toBeVisible()
    while (await mios.count()) {
      await mios.first().getByTestId('borrar-cliente').click()
      await page.waitForTimeout(800)
    }
    await expect(page.getByText('Cliente Ficticio E2E')).toHaveCount(0)
  })

  test('consola sin errores', () => {
    expect(errores.filter((e) => !/favicon/.test(e))).toEqual([])
  })
})
