import { expect, test, type Page } from '@playwright/test'

async function signIn(page: Page, role: 'Admin' | 'Manager' | 'Employee') {
  await page.goto('/?signIn=1')
  const logout = page.getByRole('button', { name: 'Sign out', exact: true })
  const demo = page.getByRole('button', { name: role + ' demo' })
  await expect(logout.or(demo)).toBeVisible()
  if (await logout.isVisible()) await logout.click()
  await demo.click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: /task overview/i })).toBeVisible()
}

test('management creates a shared task, and assigned employees share one status', async ({ page, browser, baseURL }) => {
  await signIn(page, 'Manager')
  const name = 'E2E shared brief ' + Date.now()
  await page.getByRole('button', { name: 'New task', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Task title').fill(name)
  await dialog.getByRole('combobox', { name: 'Client', exact: true }).selectOption({ label: 'Studio North' })
  await dialog.getByLabel('Description').fill('Shared browser workflow test')
  await dialog.getByRole('checkbox', { name: /Olivia Chen/ }).check()
  await dialog.getByRole('checkbox', { name: /Marcus Reed/ }).check()
  await dialog.getByRole('button', { name: 'Create task', exact: true }).click()
  await expect(page.getByText('Task created.')).toBeVisible()
  const employee = await browser.newPage({ baseURL })
  try {
    await signIn(employee, 'Employee')
    const task = employee.getByRole('button', { name, exact: true })
    await expect(task).toBeVisible()
    await task.click()
    const details = employee.getByRole('dialog')
    await expect(details.getByRole('heading', { name })).toBeVisible()
    await details.getByRole('combobox', { name: 'Status', exact: true }).selectOption('DONE')
    await details.getByRole('button', { name: 'Save changes' }).click()
    await expect(employee.getByText('Task updated.')).toBeVisible()
    await employee.getByRole('button', { name: 'Completed', exact: true }).first().click()
    await expect(task).toBeVisible()
    await expect(employee.getByRole('button', { name: 'New task', exact: true })).toHaveCount(0)
    await page.reload()
    await expect(page.getByLabel(`Status for ${name}`)).toHaveValue('DONE')
  } finally {
    await employee.close()
    await page.getByRole('button', { name, exact: true }).click()
    await dialog.getByRole('button', { name: 'Delete task' }).click()
    await dialog.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText('Task deleted.')).toBeVisible()
  }
})

test('admin filters deadlines and uploads, downloads, and deletes an attachment', async ({ page }) => {
  await signIn(page, 'Admin')
  const docs = await page.request.get('/v3/api-docs')
  expect(docs.ok()).toBe(true)
  expect((await docs.json()).info.title).toBe('PARTT Workspace API')
  await page.getByRole('button', { name: /Overdue.*past their deadline/i }).click()
  await expect(page.getByRole('heading', { name: 'All tasks', exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Overdue', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Finalize brand guidelines', exact: true }).click()
  const details = page.getByRole('dialog')
  const name = 'e2e-design-brief.txt'
  await details.getByLabel('Choose files', { exact: false }).setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from('Workspace attachment test'),
  })
  await expect(details.getByText(name, { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await details.getByRole('link', { name: `Download ${name}` }).click()
  expect((await download).suggestedFilename()).toBe(name)
  await details.getByRole('button', { name: `Delete ${name}` }).click()
  await details.getByRole('button', { name: 'Delete attachment' }).click()
  await expect(details.getByText(name, { exact: true })).toHaveCount(0)
})

test('mobile employee can navigate and switch theme', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await signIn(page, 'Employee')
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('button', { name: 'My tasks', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'My tasks', exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Use dark mode' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393)
})

test('wall display fits TV sizes, refreshes data, and preserves navigation', async ({ page }) => {
  await signIn(page, 'Manager')
  await page.getByRole('button', { name: 'Wall display' }).click()
  await expect(page.getByRole('heading', { name: 'Team overview' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Deadline queue' })).toBeVisible()
  for (const [width, height] of [[1280, 720], [1920, 1080], [3840, 2160]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])
    expect(dimensions[0]).toBeLessThanOrEqual(width)
    expect(dimensions[1]).toBeLessThanOrEqual(height)
  }
  await page.getByRole('button', { name: /^Urgent/ }).click()
  await expect(page.getByRole('heading', { name: 'Urgent tasks' })).toBeVisible()
  const refresh = page.waitForResponse(response => response.url().endsWith('/api/dashboard') && response.ok())
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await refresh
  await page.getByRole('button', { name: 'Workspace', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
})

test('wall display refreshes after a minute and labels stale data during an outage', async ({ page }) => {
  await signIn(page, 'Employee')
  await page.clock.install()
  await page.getByRole('button', { name: 'Wall display' }).click()
  await expect(page.getByRole('heading', { name: 'Deadline queue' })).toBeVisible()
  await page.route('**/api/dashboard', route => route.abort())
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('alert')).toContainText('Refresh delayed')
  await expect(page.getByRole('heading', { name: 'My progress' })).toBeVisible()
  await page.unroute('**/api/dashboard')
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
