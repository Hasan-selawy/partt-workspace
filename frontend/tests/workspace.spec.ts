import { expect, test, type Locator, type Page } from '@playwright/test'

const DEMO = { Admin: 'Admin demo', Manager: 'Manager demo', Employee: 'Employee demo' } as const
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function signIn(page: Page, role: keyof typeof DEMO) {
  await page.goto('/?signIn=1')
  await page.getByRole('button', { name: DEMO[role] }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })).toBeVisible()
}

async function csrf(page: Page) {
  return { 'X-CSRF-TOKEN': (await (await page.request.get('/api/session')).json()).csrf as string }
}

async function taskId(page: Page, title: string) {
  const tasks: { id: number; title: string }[] = await (await page.request.get('/api/tasks')).json()
  return tasks.find(t => t.title === title)?.id
}

test('a manager creates a shared task and both assigned employees see one status', async ({ page, browser, baseURL }) => {
  await signIn(page, 'Manager')
  const name = 'E2E shared brief ' + Date.now()
  await page.getByRole('button', { name: 'Create task' }).first().click()
  const form = page.getByRole('dialog', { name: 'New task' })
  await form.getByLabel('Title').fill(name)
  await form.getByLabel('Client').click()
  await page.getByRole('menuitemradio', { name: 'Studio North' }).click()
  await form.getByLabel('Assigned to').click()
  await page.getByRole('menuitemcheckbox', { name: /Olivia Chen/ }).click()
  await page.getByRole('menuitemcheckbox', { name: /Marcus Reed/ }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await form.getByRole('radio', { name: 'High' }).click()
  await form.getByLabel('Description').fill('Shared browser workflow test')
  await form.getByRole('button', { name: 'Create task' }).click()
  await expect(page.getByText('Task created for 2 people')).toBeVisible()
  const id = await taskId(page, name)
  const employee = await browser.newPage({ baseURL })
  try {
    await signIn(employee, 'Employee')
    await expect(employee.getByRole('button', { name: 'Create task' })).toHaveCount(0)
    await employee.getByRole('button', { name, exact: true }).first().click()
    const drawer = employee.getByRole('dialog', { name })
    await expect(drawer.getByText('Shared by 2 people')).toBeVisible()
    await drawer.getByRole('button', { name: 'Change status' }).click()
    await employee.getByRole('menuitemradio', { name: 'Done' }).click()
    await expect(employee.getByText(`“${name}” is done`)).toBeVisible()
    expect((await (await page.request.get('/api/tasks/' + id)).json()).status).toBe('DONE')
    await page.goto('/#tasks')
    await page.reload()
    await page.getByRole('button', { name: 'Completed', exact: true }).click()
    await expect(page.getByRole('row', { name: new RegExp(escape(name)) }).getByRole('button', { name: 'Status: Done. Change' })).toBeVisible()
  } finally {
    await employee.close()
    if (id) await page.request.delete('/api/tasks/' + id, { headers: await csrf(page) })
  }
})

test('an admin uploads, finds, downloads and deletes an attachment', async ({ page }) => {
  await signIn(page, 'Admin')
  const docs = await page.request.get('/v3/api-docs')
  expect(docs.ok()).toBe(true)
  expect((await docs.json()).info.title).toBe('PARTT Workspace API')
  await page.getByRole('navigation', { name: 'Overview' }).getByRole('button', { name: /^Overdue/ }).click()
  await expect(page.getByRole('heading', { name: 'All tasks', exact: true })).toBeVisible()
  await expect(page.locator('.fbtn.on', { hasText: 'Overdue' })).toBeVisible()
  await page.getByRole('button', { name: 'Finalize brand guidelines', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Finalize brand guidelines' })
  const name = `e2e-design-brief-${Date.now()}.txt`
  await drawer.getByRole('button', { name: 'Change where files are saved' }).click()
  const where = page.getByRole('dialog', { name: 'Where should these files go?' })
  await where.getByRole('button', { name: /^Category/ }).click()
  await page.getByRole('menuitemradio', { name: '03 - Graphic Design' }).click()
  await where.getByRole('button', { name: 'Use this folder' }).click()
  const target = (await drawer.locator('.saveto b').innerText()).split(' › ')
  expect(target.slice(1, 2).concat(target.slice(4))).toEqual(['05 - Monthly Work', '03 - Graphic Design'])
  await drawer.getByLabel('Choose files').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('Workspace attachment test') })
  const link = drawer.getByRole('link', { name: `Download ${name}` })
  await expect(link).toBeVisible()
  const download = page.waitForEvent('download')
  await link.click()
  expect((await download).suggestedFilename()).toBe(name)
  await expect(drawer.getByText('uploaded ' + name)).toBeVisible()
  await drawer.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Files', exact: true }).click()
  await page.locator('.folds button', { hasText: new RegExp(`^\\d+ - ${escape(target[0])}`) }).click()
  for (const folder of target.slice(1)) await page.locator('.folds button', { hasText: folder }).first().click()
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toContainText('03 - Graphic Design')
  const row = page.getByRole('row', { name: new RegExp(escape(name)) })
  await expect(row).toContainText('Alex Morgan')
  await expect(row).toContainText('Finalize brand guidelines')

  const direct = `e2e-direct-${Date.now()}.txt`
  await page.getByLabel('Choose files to upload here').setInputFiles({ name: direct, mimeType: 'text/plain', buffer: Buffer.from('Uploaded into the folder') })
  await expect(page.getByRole('row', { name: new RegExp(escape(direct)) })).toBeVisible()

  await row.getByRole('button', { name: 'File actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  await page.getByRole('dialog', { name: 'Move this file to the trash?' }).getByRole('button', { name: 'Move to trash' }).click()
  await expect(page.getByText('File moved to the trash')).toBeVisible()
  await expect(row).toHaveCount(0)

  await page.getByRole('navigation', { name: 'Folder path' }).getByRole('button', { name: target[3] }).click()
  await page.locator('.folds button', { hasText: '04 - Photography' }).click()
  await page.getByRole('button', { name: 'New shoot' }).click()
  const shoot = page.getByRole('dialog', { name: 'New shoot' })
  await shoot.getByLabel('Shoot name').fill('E2E Product Shoot')
  await shoot.getByRole('button', { name: 'Create' }).click()
  await page.locator('.folds button', { hasText: 'E2E Product Shoot' }).click()
  await expect(page.locator('.folds button')).toHaveText([/Edited/, /RAW/])
})

test('a mobile employee navigates with the tab bar and switches theme', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await signIn(page, 'Employee')
  const tabs = page.getByRole('navigation', { name: 'Main' })
  await tabs.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Deadlines' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Team workload' })).toHaveCount(0)
  await tabs.getByRole('link', { name: 'Board', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible()
  await tabs.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Dark mode' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393)
})

test('the wall display fits TV sizes and returns to the dashboard', async ({ page }) => {
  await signIn(page, 'Manager')
  await page.getByRole('button', { name: 'Wall display' }).click()
  await expect(page.getByRole('heading', { name: 'Team overview' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Deadlines/ })).toBeVisible()
  for (const [width, height] of [[1280, 720], [1920, 1080], [3840, 2160]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])
    expect(size[0]).toBeLessThanOrEqual(width)
    expect(size[1]).toBeLessThanOrEqual(height)
  }
  await page.getByRole('switch', { name: 'Hide client names' }).click()
  await expect(page.getByRole('heading', { name: /^Work by status/ })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })).toBeVisible()
})

test('the wall display refreshes every minute and labels stale data during an outage', async ({ page }) => {
  await page.clock.install()
  await signIn(page, 'Employee')
  await page.getByRole('button', { name: /^Account menu/ }).click()
  await page.getByRole('menuitem', { name: 'Wall display' }).click()
  await expect(page.getByRole('heading', { name: 'My overview' })).toBeVisible()
  await page.route('**/api/tasks', route => route.abort())
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('alert')).toContainText('Refresh delayed')
  await page.unroute('**/api/tasks')
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

async function pickFilter(page: Page, button: string, option: string) {
  await page.locator('.tools').getByRole('button', { name: button, exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: option }).click()
  await page.keyboard.press('Escape')
}

test('client and person filters work together in the table, the board and client pages', async ({ page }) => {
  await signIn(page, 'Manager')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'All tasks', exact: true }).click()
  await pickFilter(page, 'Client', 'Studio North')
  await pickFilter(page, 'Employee', 'Olivia Chen')
  const table = page.locator('.tt tbody')
  await expect(table.getByRole('button', { name: 'Finalize brand guidelines', exact: true })).toBeVisible()
  await expect(table.getByRole('button', { name: 'Send revised campaign proposal', exact: true })).toHaveCount(0)
  await page.locator('.tools').getByRole('button', { name: 'Olivia Chen', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Olivia Chen' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Daniel Kim' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'No tasks match' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(table.getByRole('button', { name: 'Send revised campaign proposal', exact: true })).toBeVisible()
  await nav.getByRole('link', { name: 'Board', exact: true }).click()
  await pickFilter(page, 'Client', 'Studio North')
  await pickFilter(page, 'Employee', 'Marcus Reed')
  await expect(page.locator('.board article.card')).toHaveCount(1)
  await expect(page.locator('.board article.card')).toContainText('Finalize brand guidelines')
  await nav.getByRole('link', { name: 'Clients', exact: true }).click()
  await page.getByRole('link', { name: 'Studio North' }).click()
  await expect(page.getByRole('heading', { name: 'Studio North', level: 1 })).toBeVisible()
  await page.getByRole('tab', { name: /^Tasks/ }).click()
  await expect(page.locator('.tt tbody').getByRole('button', { name: 'Finalize brand guidelines', exact: true })).toBeVisible()
})

test('team members share calendar events and only the organizer can change them', async ({ page, browser, baseURL }) => {
  await signIn(page, 'Employee')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Calendar', exact: true }).click()
  const title = 'Creative review ' + Date.now()
  await page.getByRole('button', { name: 'New event' }).click()
  const editor = page.getByRole('dialog', { name: 'New event' })
  await editor.getByLabel('Title').fill(title)
  await editor.getByRole('radio', { name: 'Event' }).click()
  await editor.getByLabel('Location').fill('Meeting room B')
  await editor.getByRole('button', { name: 'Add event' }).click()
  const item = page.locator('.cals .cag', { hasText: title })
  await expect(item).toContainText('Meeting room B')
  const teammate = await browser.newPage({ baseURL, viewport: { width: 393, height: 852 } })
  try {
    await signIn(teammate, 'Manager')
    await teammate.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click()
    await teammate.getByRole('menuitem', { name: 'Calendar' }).click()
    const shared = teammate.locator('.cals .cag', { hasText: title })
    await expect(shared).toContainText('Meeting room B')
    await shared.click()
    await expect(teammate.getByRole('dialog', { name: title })).toContainText('Only Olivia Chen or an administrator can change this event.')
    await teammate.getByRole('dialog', { name: title }).getByRole('button', { name: 'Close' }).first().click()
    expect(await teammate.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393)
    await item.click()
    await page.getByRole('dialog', { name: 'Edit event' }).getByLabel('Location').fill('Design studio')
    await page.getByRole('dialog', { name: 'Edit event' }).getByRole('button', { name: 'Save changes' }).click()
    await expect(item).toContainText('Design studio')
    await teammate.getByRole('button', { name: 'Next month' }).click()
    await teammate.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(shared).toContainText('Design studio')
  } finally {
    await teammate.close()
    await item.click()
    await page.getByRole('dialog', { name: 'Edit event' }).getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('dialog', { name: 'Delete this event?' }).getByRole('button', { name: 'Delete event' }).click()
    await expect(item).toHaveCount(0)
  }
})

test('an admin can grant and revoke employee deadline editing in a running session', async ({ page, browser, baseURL }) => {
  await signIn(page, 'Admin')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Team', exact: true }).click()
  const grant = page.getByRole('switch', { name: 'Can change deadlines' })
  const setGrant = async (on: boolean) => {
    await page.getByRole('button', { name: 'Actions for Olivia Chen' }).click()
    await page.getByRole('menuitem', { name: 'Edit and change role' }).click()
    const original = await grant.getAttribute('aria-checked') === 'true'
    if (original !== on) await grant.click()
    await page.getByRole('dialog', { name: 'Edit employee' }).getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('dialog', { name: 'Edit employee' })).toHaveCount(0)
    return original
  }
  const original = await setGrant(true)
  const employee = await browser.newPage({ baseURL })
  try {
    await signIn(employee, 'Employee')
    const task = employee.getByRole('button', { name: 'Finalize brand guidelines', exact: true }).first()
    const drawer = employee.getByRole('dialog', { name: 'Finalize brand guidelines' })
    await task.click()
    await expect(drawer.getByRole('button', { name: 'Change deadline' })).toBeVisible()
    await drawer.getByRole('button', { name: 'Close' }).click()
    await setGrant(false)
    await task.click()
    await expect(drawer.getByRole('button', { name: 'Change deadline' })).toHaveCount(0)
    await expect(drawer.getByRole('button', { name: 'Change status' })).toBeVisible()
  } finally {
    await employee.close()
    await setGrant(original)
  }
})

async function createMoveTask(page: Page) {
  const headers = await csrf(page)
  const people: { id: number; name: string }[] = await (await page.request.get('/api/employees')).json()
  const title = 'Schedule proof ' + Date.now()
  const response = await page.request.post('/api/tasks', { headers, data: {
    title, status: 'TODO', priority: 'NORMAL', notes: '', description: '', deadline: null,
    assigneeIds: [people.find(person => person.name === 'Olivia Chen')!.id],
  } })
  expect(response.ok()).toBe(true)
  const { id } = await response.json()
  return { title, id: id as number, remove: () => page.request.delete('/api/tasks/' + id, { headers }) }
}

async function dragTo(page: Page, handle: Locator, target: Locator) {
  // Drags are locked while the previous drop is still saving.
  await expect(page.locator('button.grip:disabled')).toHaveCount(0)
  await handle.scrollIntoViewIfNeeded()
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2, { steps: 3 })
  await target.scrollIntoViewIfNeeded()
  const to = (await target.boundingBox())!
  await page.mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 60), { steps: 12 })
  await expect(target).toHaveClass(/\bover\b/)
  await page.mouse.up()
}

test('a manager moves a task by mouse and keyboard between calendar dates and board columns', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1050 })
  await signIn(page, 'Manager')
  const task = await createMoveTask(page)
  const zone = (key: string) => page.locator(`[data-drop-zone="${key}"]`)
  const chip = (key: string) => zone(key).locator('.dragw', { hasText: task.title })
  const card = (key: string) => zone(key).locator('article.card', { hasText: task.title })
  try {
    await page.goto('/#calendar')
    await page.reload()
    const days = page.locator('.cc1:not(.out)')
    const first = (await days.nth(3).getAttribute('data-drop-zone'))!
    const second = (await days.nth(4).getAttribute('data-drop-zone'))!
    await dragTo(page, chip('none'), zone(first))
    await expect(chip(first)).toBeVisible()
    await page.route(`**/api/tasks/${task.id}`, route => route.request().method() === 'PUT'
      ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ detail: 'Deadline editing permission was revoked.' }) })
      : route.continue(), { times: 1 })
    await dragTo(page, chip(first), zone(second))
    await expect(page.getByText('Deadline editing permission was revoked.')).toBeVisible()
    await expect(chip(first)).toBeVisible()
    await dragTo(page, chip(first), zone(second))
    await expect(chip(second)).toBeVisible()
    await page.reload()
    await expect(chip(second)).toBeVisible()
    await dragTo(page, chip(second), zone('none'))
    await expect(chip('none')).toBeVisible()
    expect((await (await page.request.get('/api/tasks/' + task.id)).json()).deadline).toBeNull()
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Board', exact: true }).click()
    await dragTo(page, card('TODO'), zone('WAITING'))
    await expect(card('WAITING')).toBeVisible()
    const handle = zone('WAITING').getByRole('button', { name: 'Move ' + task.title, exact: true })
    await expect(handle).toBeEnabled()
    await handle.focus()
    await expect(handle).toBeFocused()
    await page.keyboard.press('Space')
    await expect(page.locator('.drag-preview')).toBeVisible()
    // An arrow key pressed before dnd-kit measures the columns is ignored. Done is the last column, so retrying cannot overshoot.
    await expect(async () => {
      await page.keyboard.press('ArrowRight')
      await expect(zone('DONE')).toHaveClass(/\bover\b/, { timeout: 500 })
    }).toPass()
    await page.keyboard.press('Space')
    await expect(card('DONE')).toBeVisible()
    await page.reload()
    await expect(card('DONE')).toBeVisible()
    expect((await (await page.request.get('/api/tasks/' + task.id)).json()).status).toBe('DONE')
  } finally { await task.remove() }
})

test('an employee without deadline rights moves status by touch and sees a read-only calendar task', async ({ page, browser, baseURL }) => {
  await signIn(page, 'Admin')
  const task = await createMoveTask(page)
  const employee = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 1080, height: 900 } })
  try {
    await signIn(employee, 'Employee')
    const nav = employee.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('link', { name: 'Calendar', exact: true }).click()
    const undated = employee.locator('[data-drop-zone="none"]')
    await expect(undated.getByRole('button', { name: new RegExp(escape(task.title)) })).toBeVisible()
    await expect(undated.getByRole('button', { name: 'Move ' + task.title })).toHaveCount(0)
    await nav.getByRole('link', { name: 'Board', exact: true }).click()
    const card = employee.locator('[data-drop-zone="TODO"] article.card', { hasText: task.title })
    const target = employee.locator('[data-drop-zone="IN_PROGRESS"]')
    await card.scrollIntoViewIfNeeded()
    const box = (await card.boundingBox())!, lane = (await target.boundingBox())!
    const touches = await employee.context().newCDPSession(employee)
    await touches.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 20, y: box.y + 20 }] })
    await expect(employee.locator('.drag-preview')).toContainText(task.title)
    await touches.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: lane.x + lane.width / 2, y: lane.y + 60 }] })
    await expect(target).toHaveClass(/\bover\b/)
    await touches.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(target.locator('article.card', { hasText: task.title })).toBeVisible()
    expect((await (await page.request.get('/api/tasks/' + task.id)).json()).status).toBe('IN_PROGRESS')
  } finally {
    await employee.close()
    await task.remove()
  }
})

test('a manager finds a task with search and imports a sheet through the wizard', async ({ page }) => {
  await signIn(page, 'Manager')
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox').fill('Finalize brand')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Finalize brand guidelines' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Finalize brand guidelines' }).getByRole('button', { name: 'Close' }).click()
  await page.goto('/#setup-import')
  await page.getByRole('button', { name: 'Use a sample sheet' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('button', { name: 'Field for Project' })).toHaveText(/Client or project/)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Choose a person' }).click()
  await page.getByRole('menuitemradio', { name: 'Leave unassigned' }).click()
  await page.locator('.maps', { has: page.getByText('Petra Studio') }).getByRole('button', { name: /new client/ }).click()
  await page.getByRole('menuitemradio', { name: 'No client' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText(/rows? ready/)).toBeVisible()
  await expect(page.getByText('No task name, this row can’t be imported')).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  const run = page.getByRole('button', { name: /^Import \d+ tasks?$/ })
  const count = Number((await run.textContent())!.match(/\d+/)![0])
  const titles = ['Prepare gift box mockups', 'Shoot store walkthrough', 'Print table menus', 'Update profile bio', 'Prepare staff uniforms brief', 'Create welcome presentation']
  try {
    await run.click()
    await expect(page.locator('.big1.ok strong')).toHaveText(String(count))
    await expect(page.getByText(count === 1 ? 'task imported' : 'tasks imported')).toBeVisible()
  } finally {
    const headers = await csrf(page)
    const tasks: { id: number; title: string; createdAt: string }[] = await (await page.request.get('/api/tasks')).json()
    const recent = Date.now() - 10 * 60_000
    for (const t of tasks.filter(t => titles.includes(t.title) && Date.parse(t.createdAt) > recent)) await page.request.delete('/api/tasks/' + t.id, { headers })
  }
})
