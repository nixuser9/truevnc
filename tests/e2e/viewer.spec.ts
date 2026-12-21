/**
 * Vertical-slice E2E: launch the built app, connect to a real TigerVNC server
 * through the WebSocket bridge, and drive the remote desktop with keyboard and
 * mouse.
 *
 * Needs a running server and two remote apps on its display:
 *   scripts/test-vnc-server.sh start
 *   TRUEVNC_TEST_VNC=127.0.0.1:5942 TRUEVNC_TEST_DISPLAY=:42 npm run test:e2e
 * (see README "Testing"). Skipped when TRUEVNC_TEST_VNC is not set.
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, openSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const server = process.env['TRUEVNC_TEST_VNC']
const remoteDisplay = process.env['TRUEVNC_TEST_DISPLAY'] ?? ':42'
const password = process.env['TRUEVNC_TEST_PASSWORD'] ?? 'truevnc'
const REMOTE_W = 1280
const REMOTE_H = 800

test.skip(!server, 'TRUEVNC_TEST_VNC not set; see README "Testing"')

let app: ElectronApplication
let page: Page
const remoteApps: ChildProcess[] = []
const work = mkdtempSync(join(tmpdir(), 'truevnc-e2e-'))
const xevLog = join(work, 'xev.log')

function startRemote(cmd: string, args: string[], stdoutFile?: string): void {
  const out = stdoutFile ? openSync(stdoutFile, 'w') : 'ignore'
  const child = spawn(cmd, args, {
    env: { ...process.env, DISPLAY: remoteDisplay },
    stdio: ['ignore', out, 'ignore']
  })
  remoteApps.push(child)
}

test.beforeAll(async () => {
  // Without a window manager, X uses focus-follows-pointer, so whichever
  // window the remote pointer is over receives keystrokes.
  startRemote('xterm', ['-geometry', '80x24+0+0', '-fa', 'Monospace', '-fs', '11'])
  startRemote('xev', ['-geometry', '400x300+800+400'], xevLog)
  await new Promise((r) => setTimeout(r, 1500))

  // Chromium's OS sandbox cannot run as root or under some CI kernels; tests only.
  const noSandbox =
    process.getuid?.() === 0 || process.env['TRUEVNC_E2E_NO_SANDBOX'] ? ['--no-sandbox'] : []
  // TRUEVNC_E2E_EXECUTABLE runs the suite against a packaged build instead.
  const executablePath = process.env['TRUEVNC_E2E_EXECUTABLE']
  app = executablePath
    ? await electron.launch({ executablePath, args: noSandbox })
    : await electron.launch({ args: [...noSandbox, 'out/main/index.js'] })
  page = await app.firstWindow()
})

/** Connects from the form without adding the server to the session list. */
async function connect(): Promise<void> {
  await page.getByLabel('Save to session list').uncheck()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

test.afterAll(async () => {
  await app?.close()
  for (const c of remoteApps) c.kill()
})

/** Page coordinates for a remote desktop coordinate, using the canvas box. */
async function toPage(x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('[data-testid="vnc-screen"] canvas').boundingBox()
  if (!box) throw new Error('no canvas')
  return { x: box.x + (x * box.width) / REMOTE_W, y: box.y + (y * box.height) / REMOTE_H }
}

test('connects to TigerVNC and controls the desktop', async () => {
  const [host, port] = server!.split(':')

  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await connect()

  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await expect(page.getByTestId('viewer-title')).toHaveText('TrueVNC test desktop')
  const canvas = page.locator('[data-testid="vnc-screen"] canvas')
  await expect(canvas).toBeVisible()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: 'test-results/connected.png' })

  // Keyboard: type a shell command into the remote xterm.
  const marker = join(work, 'typed.txt')
  const overTerm = await toPage(200, 150)
  await page.mouse.move(overTerm.x, overTerm.y)
  await page.mouse.click(overTerm.x, overTerm.y)
  await page.keyboard.type(`echo "Hello, TrueVNC!" > ${marker}`, { delay: 15 })
  await page.keyboard.press('Enter')
  await expect.poll(() => existsSync(marker) && readFileSync(marker, 'utf8'), { timeout: 10_000 }).toBe(
    'Hello, TrueVNC!\n'
  )

  // Mouse: move and click inside the remote xev window and check what X saw.
  const target = await toPage(1000, 550)
  await page.mouse.move(target.x, target.y, { steps: 5 })
  await page.mouse.click(target.x, target.y)
  await page.mouse.click(target.x, target.y, { button: 'right' })
  await page.mouse.click(target.x, target.y, { button: 'middle' })
  await page.mouse.wheel(0, -120)

  await expect
    .poll(() => readFileSync(xevLog, 'utf8'), { timeout: 10_000 })
    .toMatch(/ButtonPress[\s\S]*button 1[\s\S]*ButtonPress[\s\S]*button 3[\s\S]*ButtonPress[\s\S]*button 2[\s\S]*button 4/)

  // The last button press should land within a couple of pixels of where we aimed.
  const presses = [...readFileSync(xevLog, 'utf8').matchAll(/ButtonPress[^\n]*\n[^\n]*root:\((\d+),(\d+)\)/g)]
  const last = presses.at(-1)
  expect(last).toBeTruthy()
  expect(Math.abs(Number(last![1]) - 1000)).toBeLessThanOrEqual(3)
  expect(Math.abs(Number(last![2]) - 550)).toBeLessThanOrEqual(3)

  await page.screenshot({ path: 'test-results/after-input.png' })

  // Disconnect returns to the connection screen.
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible()
})

test('asks for a password when none was given', async () => {
  const [host, port] = server!.split(':')
  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Password', { exact: true }).fill('')
  await connect()
  await expect(page.getByText('This server requires authentication')).toBeVisible({ timeout: 15_000 })
  await page.getByPlaceholder('Password').fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible()
})

test('reports a wrong password', async () => {
  const [host, port] = server!.split(':')
  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Password', { exact: true }).fill('wrong-password')
  await connect()
  await expect(page.getByRole('alert')).toContainText('Authentication failed', { timeout: 15_000 })
})

test('shows a clear error when nothing is listening', async () => {
  await page.getByLabel('Host').fill('127.0.0.1')
  await page.getByLabel('Port').fill('1')
  await page.getByLabel('Password', { exact: true }).fill('')
  await connect()
  await expect(page.getByRole('alert')).toContainText('Connection refused', { timeout: 15_000 })
})
