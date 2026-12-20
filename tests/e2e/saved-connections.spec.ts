/**
 * Saved connections: save a server with its password, restart the app, and
 * connect from the saved list without typing anything.
 *
 * Needs the same server as viewer.spec.ts (scripts/test-vnc-server.sh start).
 * Password saving needs an unlocked OS key store; on Linux run the tests
 * inside `dbus-run-session` with gnome-keyring-daemon unlocked (see README
 * "Testing"). Without one, the password tests are skipped and the app is
 * checked to refuse saving passwords instead.
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const server = process.env['TRUEVNC_TEST_VNC']
const password = process.env['TRUEVNC_TEST_PASSWORD'] ?? 'truevnc'

test.skip(!server, 'TRUEVNC_TEST_VNC not set; see README "Testing"')
test.describe.configure({ mode: 'serial' })

const userData = mkdtempSync(join(tmpdir(), 'truevnc-saved-'))
let app: ElectronApplication
let page: Page
let keyStore = true

async function launch(): Promise<void> {
  const noSandbox =
    process.getuid?.() === 0 || process.env['TRUEVNC_E2E_NO_SANDBOX'] ? ['--no-sandbox'] : []
  app = await electron.launch({
    args: [...noSandbox, 'out/main/index.js'],
    // Playwright forces Electron's insecure "basic" password store, so the
    // app takes the real one from TRUEVNC_PASSWORD_STORE (e.g. gnome-libsecret).
    env: { ...process.env, TRUEVNC_USER_DATA_DIR: userData }
  })
  page = await app.firstWindow()
}

test.afterAll(async () => {
  await app?.close()
})

test('saves a connection with its password', async () => {
  await launch()
  const [host, port] = server!.split(':')
  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Save this connection').check()
  await page.getByLabel('Connection name').fill('Test server')

  const remember = page.getByLabel('Remember password')
  const noStoreNote = page.getByText('no secure key store')
  await expect(remember.and(page.locator(':enabled')).or(noStoreNote)).toBeVisible()
  keyStore = await remember.isEnabled()
  test.skip(!keyStore, 'No secure key store on this machine')
  await expect(remember).toBeChecked()

  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Disconnect' }).click()

  const row = page.getByTestId('saved-connection')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Test server')
  await expect(row).toContainText('password saved')

  const file = readFileSync(join(userData, 'connections.json'), 'utf8')
  expect(file).toContain('Test server')
  expect(file).not.toContain(password)
})

test('connects from the saved list after a restart, without typing the password', async () => {
  test.skip(!keyStore, 'No secure key store on this machine')
  await app.close()
  await launch()
  await page.getByRole('button', { name: 'Connect to Test server' }).click()
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await expect(page.getByText('This server requires authentication')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/saved-connection-connected.png' })
  await page.getByRole('button', { name: 'Disconnect' }).click()
})

test('edits a saved connection and keeps the stored password', async () => {
  test.skip(!keyStore, 'No secure key store on this machine')
  await page.getByTestId('saved-connection').getByText('Test server').click()
  await expect(page.getByRole('form', { name: 'Edit connection' })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('placeholder', /Saved password/)
  await page.getByLabel('Connection name').fill('Renamed server')
  await page.screenshot({ path: 'test-results/saved-connection-edit.png' })
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByTestId('saved-connection')).toContainText('Renamed server')
  await expect(page.getByTestId('saved-connection')).toContainText('password saved')
})

test('removes a saved connection', async () => {
  test.skip(!keyStore, 'No secure key store on this machine')
  await page.getByRole('button', { name: 'Remove Renamed server' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByTestId('saved-connection')).toHaveCount(0)
  expect(readFileSync(join(userData, 'connections.json'), 'utf8')).not.toContain('Renamed server')
})

test('without a key store, refuses to remember passwords but still saves the server', async () => {
  test.skip(keyStore, 'Only runs where no secure key store is available')
  await app?.close()
  await launch()
  const [host, port] = server!.split(':')
  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Save this connection').check()
  await expect(page.getByLabel('Remember password')).toBeDisabled()
  await expect(page.getByText('no secure key store')).toBeVisible()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByTestId('saved-connection')).toHaveCount(1)
  await expect(page.getByTestId('saved-connection')).not.toContainText('password saved')
})
