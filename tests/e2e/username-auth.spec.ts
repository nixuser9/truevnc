/**
 * Username + password authentication (VeNCrypt "Plain"), as used by servers
 * that log in with an account rather than a single VNC password.
 *
 * Needs a TigerVNC server started with `-SecurityTypes Plain -PlainUsers=<user>`
 * (see README "Testing"). Skipped when TRUEVNC_TEST_PLAIN_VNC is not set.
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

const server = process.env['TRUEVNC_TEST_PLAIN_VNC']
const username = process.env['TRUEVNC_TEST_PLAIN_USER'] ?? 'vncuser'
const password = process.env['TRUEVNC_TEST_PLAIN_PASSWORD'] ?? 'Plain-Pass1'

test.skip(!server, 'TRUEVNC_TEST_PLAIN_VNC not set; see README "Testing"')

let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  const noSandbox =
    process.getuid?.() === 0 || process.env['TRUEVNC_E2E_NO_SANDBOX'] ? ['--no-sandbox'] : []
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
})

async function fill(user: string, pass: string): Promise<void> {
  const [host, port] = server!.split(':')
  await page.getByLabel('Host').fill(host!)
  await page.getByLabel('Port').fill(port!)
  await page.getByLabel('Username').fill(user)
  await page.getByLabel('Password', { exact: true }).fill(pass)
  await connect()
}

test('logs in with username and password from the connect form', async () => {
  await fill(username, password)
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await expect(page.getByTestId('viewer-title')).toHaveText('TrueVNC plain auth')
  await page.screenshot({ path: 'test-results/plain-auth-connected.png' })
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible()
})

test('rejects a wrong password', async () => {
  await fill(username, 'not-the-password')
  await expect(page.getByRole('alert')).toContainText('Authentication failed', { timeout: 15_000 })
})

test('asks for the username and password when the form left them empty', async () => {
  await fill('', '')
  await expect(page.getByText('This server requires authentication')).toBeVisible({ timeout: 15_000 })
  await page.getByPlaceholder('Username').fill(username)
  await page.getByPlaceholder('Password').fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('viewer-status')).toHaveText('Connected', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
})
