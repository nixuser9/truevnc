/**
 * Session manager: save sessions into folders, reconnect after a restart
 * without typing the password, run several sessions in tabs, and manage the
 * list (edit, duplicate, favorites, search, delete, folders, export/import).
 *
 * Needs the same server as viewer.spec.ts (scripts/test-vnc-server.sh start).
 * Password saving needs an unlocked OS key store; on Linux run the tests
 * inside `dbus-run-session` with gnome-keyring-daemon unlocked (see README
 * "Testing"). Without one, the saved-password checks are skipped and the app
 * is checked to refuse saving passwords instead.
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
const exportPath = join(mkdtempSync(join(tmpdir(), 'truevnc-export-')), 'sessions.json')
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

const rows = (): ReturnType<Page['getByTestId']> => page.getByTestId('saved-connection')
const row = (name: string): ReturnType<Page['getByTestId']> =>
  rows().filter({ has: page.getByText(name, { exact: true }) })
const tabs = (): ReturnType<Page['getByTestId']> => page.getByTestId('session-tab')

async function expectConnected(): Promise<void> {
  await expect(page.locator('[data-testid="viewer"]:visible [data-testid="viewer-status"]')).toHaveText(
    'Connected',
    { timeout: 15_000 }
  )
}

test.afterAll(async () => {
  await app?.close()
})

test('starts with an empty session list and saves new sessions by default', async () => {
  await launch()
  await expect(page.getByText('No saved sessions yet.')).toBeVisible()
  await expect(page.getByLabel('Save to session list')).toBeChecked()

  const [host, port] = server!.split(':')
  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Session name').fill('Test server')
  await page.getByLabel('Folder').fill('Lab')

  const remember = page.getByLabel('Remember password')
  const noStoreNote = page.getByText('no secure key store')
  await expect(remember.and(page.locator(':enabled')).or(noStoreNote)).toBeVisible()
  keyStore = await remember.isEnabled()
  if (keyStore) await expect(remember).toBeChecked()

  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expectConnected()
  await expect(tabs()).toHaveCount(1)
  await expect(tabs()).toContainText('Test server')

  // Back to the list while the session keeps running in its tab.
  await page.getByRole('tab', { name: 'Home' }).click()
  await expect(page.getByTestId('session-folder')).toContainText('Lab')
  await expect(row('Test server')).toHaveCount(1)
  await expect(page.getByTestId('recent-session')).toContainText('Test server')
  if (keyStore) await expect(row('Test server')).toContainText('password saved')

  const file = readFileSync(join(userData, 'connections.json'), 'utf8')
  expect(file).toContain('Test server')
  expect(file).not.toContain(password)
})

test('opens a second session in another tab with quick connect', async () => {
  await page.getByLabel('Quick connect').fill(server!)
  await page.getByLabel('Quick connect').press('Enter')
  await expect(page.getByText('This server requires authentication')).toBeVisible({ timeout: 15_000 })
  await page.getByPlaceholder('Password').fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expectConnected()
  await expect(tabs()).toHaveCount(2)
  await page.screenshot({ path: 'test-results/session-tabs.png' })

  // Closing a tab ends only that session.
  await page.getByRole('button', { name: /^Close tab / }).last().click()
  await expect(tabs()).toHaveCount(1)
  await tabs().first().click()
  await expectConnected()
  // The session that was hidden behind the other tab still fills the window.
  const box = await page.locator('[data-testid="viewer"]:visible canvas').boundingBox()
  expect(box?.width).toBeGreaterThan(600)
  await page.getByRole('tab', { name: 'Home' }).click()
  await page.getByLabel('Session name').fill('')
  await page.screenshot({ path: 'test-results/session-home.png' })
  await tabs().first().click()
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(tabs()).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible()
})

test('connects from the saved list after a restart, without typing the password', async () => {
  test.skip(!keyStore, 'No secure key store on this machine')
  await app.close()
  await launch()
  await expect(row('Test server')).toHaveCount(1)
  await page.getByRole('button', { name: 'Connect to Test server' }).click()
  await expectConnected()
  await expect(page.getByText('This server requires authentication')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/saved-connection-connected.png' })
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await row('Test server').getByText('Test server').click()
  await expect(page.getByTestId('session-stats')).toContainText('2 connections')
})

test('edits a saved session and keeps the stored password', async () => {
  await row('Test server').getByText('Test server').click()
  await expect(page.getByRole('form', { name: 'Edit connection' })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
  if (keyStore) {
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('placeholder', /Saved password/)
  }
  await page.getByLabel('Session name').fill('Renamed server')
  await page.getByRole('radio', { name: 'Green' }).click()
  await page.getByLabel('Notes').fill('TigerVNC test box')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Saved “Renamed server”')
  await expect(row('Renamed server')).toHaveCount(1)
  if (keyStore) await expect(row('Renamed server')).toContainText('password saved')
})

test('duplicates, favorites and searches sessions from the right-click menu', async () => {
  await row('Renamed server').getByText('Renamed server').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(rows()).toHaveCount(2)
  await expect(row('Renamed server (copy)')).toHaveCount(1)

  await row('Renamed server (copy)').getByText('Renamed server (copy)').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add to favorites' }).click()
  await expect(row('Renamed server (copy)').getByLabel('Favorite')).toBeVisible()
  await page.getByRole('button', { name: 'Show favorites only' }).click()
  await expect(rows()).toHaveCount(1)
  await page.getByRole('button', { name: 'Show favorites only' }).click()
  await expect(rows()).toHaveCount(2)

  await page.getByLabel('Search sessions').fill('copy')
  await expect(rows()).toHaveCount(1)
  await page.getByLabel('Search sessions').fill('tigervnc') // matches notes
  await expect(rows()).toHaveCount(2)
  await page.getByLabel('Search sessions').fill('')
  await page.screenshot({ path: 'test-results/session-manager.png' })
})

test('renames a folder from its right-click menu', async () => {
  await page.getByTestId('session-folder').getByText('Lab').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename folder…' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Servers/Test')
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(page.getByTestId('session-folder').first()).toContainText('Servers')
  await expect(page.getByTestId('session-folder')).toHaveCount(2)
  await expect(rows()).toHaveCount(2)
})

test('exports, deletes and imports sessions', async () => {
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog
  }, exportPath)

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Exported 2 sessions')
  const exported = readFileSync(exportPath, 'utf8')
  expect(JSON.parse(exported).sessions).toHaveLength(2)
  expect(exported).not.toContain(`"${password}"`)
  expect(exported).not.toMatch(/password/i)

  for (const name of ['Renamed server (copy)', 'Renamed server']) {
    await row(name).getByText(name, { exact: true }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete…' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(row(name)).toHaveCount(0)
  }
  await expect(page.getByText('No saved sessions yet.')).toBeVisible()
  expect(readFileSync(join(userData, 'connections.json'), 'utf8')).not.toContain('Renamed server')

  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Imported 1 session, skipped 1')
  // Both had the same address, so the second counts as already in the list.
  await expect(rows()).toHaveCount(1)
  await expect(rows().first()).not.toContainText('password saved')
})

test('without a key store, refuses to remember passwords but still saves the server', async () => {
  test.skip(keyStore, 'Only runs where no secure key store is available')
  await page.getByRole('button', { name: '+ New session' }).click()
  await expect(page.getByLabel('Remember password')).toBeDisabled()
  await expect(page.getByText('no secure key store')).toBeVisible()
})
