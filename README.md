# PARTT Workspace

An internal task, client, and file workspace for a marketing agency. PARTT runs a React and TypeScript frontend with Vite, Tailwind CSS, and shadcn/ui components, and a modular Java 21 and Spring Boot backend with PostgreSQL. Flyway applies migrations at startup.

## Start locally

Install Docker with the Compose plugin, then run from the repository root.

```sh
cp .env.example .env
docker compose up --build -d --wait
```

Open [PARTT Workspace on port 3000](http://localhost:3000). The demo database loads clients, employees, a manager, an admin, and tasks with deadlines relative to the Amman business date. The login screen provides buttons for each demo role. Demo attachments use a private local volume and need no credentials.

```sh
docker compose ps
docker compose logs -f backend
docker compose down
```

Compose retains the PostgreSQL and mock attachment volumes across restarts. Use a separate empty database when moving from demo to production.

## Roles

| Capability | Administrator | Manager | Employee |
| --- | --- | --- | --- |
| View tasks | All | All | Assigned tasks, including completed work |
| Change task status | All | All | Assigned tasks |
| Create, edit, assign, and delete tasks | Yes | Yes | |
| Change deadlines, priority, and notes | All tasks | All tasks | Assigned tasks, separately granted by an admin |
| Grant or revoke employee task permissions | Yes | | |
| View and create team calendar entries | Yes | Yes | Yes |
| Edit or delete team calendar entries | All events | Own events | Own events |
| Manage or archive clients and import CSV | Yes | Yes | |
| View employee workloads | Yes | Yes | |
| Create accounts, set roles, reset passwords, and deactivate accounts | Yes | | |
| Configure Drive and use Swagger | Yes | | |
| Upload and download attachments | All tasks | All tasks | Assigned tasks |
| Remove attachments | Yes | Yes | |
| Change own password | Yes | Yes | Yes |

Each assigned employee sees the same task and status. Deactivation revokes sign-in and existing sessions while preserving assignments and history. Archiving excludes a client from new assignments and keeps its tasks and files available. The business date is calculated in `Asia/Amman`. Upcoming includes today through seven calendar days ahead. Urgent, overdue, and unassigned counters cover open tasks.

## Find work, schedule an event, or grant access

- In **All tasks**, **Kanban board**, or **Clients**, select a **Person**, a **Project**, or both. Projects use the client names from the imported spreadsheet. Shared tasks appear once for each matching search. In the client directory, **View client tasks** carries the person filter into the task table.
- On the **Kanban board**, drag a task into a status column to move it for all assignees. In **Calendar**, drag a task to a day to change its deadline, or to **No deadline** to unschedule it. Calendar moves use the employee’s deadline permission. You can also open the task to pick any date.
- On touchscreens, hold the grip briefly and drag. With a keyboard, focus the **Move** grip, press **Space**, use the arrow keys to choose a destination, and press **Space** to drop or **Escape** to cancel.
- Open **Calendar**, select a date, and choose **New event**. Set the type, start and end, and optional location and notes. Everyone signed in can see the entry. The organizer and administrators can edit or delete it. Times use Amman time, including when someone opens the workspace abroad.
- As an administrator, open **Team**, choose **Edit** beside an employee, and select permissions under **Permissions on assigned tasks**. Deadline, priority, and notes editing are independent. Save the account to apply changes immediately to future edits, including in existing sessions. Employees can reopen a task to see the updated controls. Task activity records who made each change.

## Develop without application containers

Use a Java 21 **JDK**, Maven 3.9+, Node.js 22.12+, npm, and PostgreSQL 17. Create a local database and role that own the database. An example PostgreSQL container for host development is below.

```sh
docker run -d --name partt-dev-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_DB=partt -e POSTGRES_USER=partt -e POSTGRES_PASSWORD=partt-local postgres:17-alpine
```

Run the backend and frontend in separate terminals. The Vite proxy keeps browser traffic same-origin.

```sh
cd backend
PARTT_DEMO=true mvn spring-boot:run
```

```sh
cd frontend
npm ci
npm run dev
```

The backend uses port 8080 and Vite uses port 3000. Override `API_PROXY_TARGET` if the backend uses another address. When running outside Compose, export variables from your shell or secret manager. Spring Boot does not automatically read the root `.env` file.

## Run tests

The backend suite uses an actual PostgreSQL instance. Its integration tests create a dedicated schema inside the configured database, so the role needs schema-creation permission. Use a disposable test database. Override `TEST_DATABASE_URL`, `TEST_DATABASE_USER`, and `TEST_DATABASE_PASSWORD` when using a different local connection.

```sh
cd backend
mvn verify
```

```sh
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright expects a running demo workspace at `http://localhost:3000`. Use `PLAYWRIGHT_BASE_URL` for another URL or `PLAYWRIGHT_CHROMIUM_EXECUTABLE` for a compatible system browser. GitHub Actions runs the Java, TypeScript, Vite, and browser suites on the PR.

## Import a Google Sheets CSV

Export the sheet as UTF-8 CSV with `Deadline,Project,Task,Owner,Status,Notes,Days left` headers. Create the named clients and active employee accounts first. Match clients by project name. Match owners by name or email, separate multiple owners with `+`, or use `Entire team`. Leave deadline or owner blank when applicable. Dates accept ISO `YYYY-MM-DD` and US `M/D/YYYY`.

In **All tasks → Import CSV**, choose a file and select **Preview CSV**. The preview identifies unknown clients or owners, invalid dates and statuses, and duplicates by title, client, and deadline. Download a CSV error report or import the valid rows. The importer derives deadline buckets from the deadline and ignores the source `Days left` column. Each file may contain up to 1,000 rows and 2 MB.

## API documentation

Sign in as an administrator and open [Swagger UI](http://localhost:3000/swagger-ui/index.html) or [OpenAPI JSON](http://localhost:3000/v3/api-docs). Use [the API notes](docs/api.md) for login, CSRF, and resumable uploads.

## Production deployment

Deploy a single backend replica behind the frontend proxy and a TLS-terminating internal ingress. Keep PostgreSQL and the backend on the private Compose network. Limit ingress to your organization and keep the port bound to loopback when the HTTPS proxy runs on the same host.

1. Start with a fresh database and set `PARTT_PROFILE=production`, `PARTT_DEMO=false`, `COOKIE_SECURE=true`, and `STORAGE_PROVIDER=drive`.
2. Set a strong `POSTGRES_PASSWORD` and supply `PARTT_ADMIN_EMAIL` and a unique `PARTT_ADMIN_PASSWORD` for the first boot. The password must be at least 12 characters and at most 72 UTF-8 bytes. Move credentials into your secret manager and have the administrator change the initial password. Remove bootstrap values after initialization.
3. Set the Drive OAuth values and a 32-byte encryption key using the [Google Drive setup guide](docs/google-drive.md).
4. Run `docker compose up --build -d --wait`. Check service health and sign in through the public HTTPS hostname. Complete Google authorization in the app. Verify uploads, downloads, and deletion using a test task.
5. Keep `WEB_BIND`, `WEB_PORT`, the ingress body-size limit, and proxy timeouts aligned with your deployment. Uploads use 4 MiB chunks, so permit at least 5 MiB per request. Keep access logs from recording the OAuth callback query string.

The production profile checks storage, demo mode, cookie security, and the database password on startup. Accounts, task history, and metadata live in PostgreSQL. Drive refresh credentials and in-flight Drive session URLs use AES-GCM with a key supplied outside the database. Persist the encryption key separately from the database backup.

## Backup and recovery

Back up PostgreSQL with `pg_dump` and keep an encrypted copy outside the host. With your Compose environment active, run:

```sh
docker compose exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > partt-backup.dump
```

To verify recovery, restore into a fresh database on a recovery environment. The database role must own the target database. Point the application at the restored database and provide the original Drive encryption key before starting it.

```sh
docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" partt_restore'
docker compose exec -T db sh -c 'pg_restore --no-owner -U "$POSTGRES_USER" -d partt_restore' < partt-backup.dump
```

For an actual cutover, stop application writes, deploy against the restored database, then verify account access, task counts, and downloads. Drive content follows your organization’s Drive recovery and retention policy. For a demo workspace, archive the mock files volume alongside the database if the demo uploads matter.

[Architecture](docs/architecture.md) · [Google Drive setup](docs/google-drive.md) · [Implementation checklist](docs/implementation-checklist.md)

## Wall display

Choose **Dashboard → Wall display** or bookmark `/#wall` after signing in. Use the fullscreen control on a connected TV. The display uses the current account’s authorized tasks, refreshes once a minute, and shows the Amman time and last successful update. Select a metric to change the deadline queue. Use the arrows for additional tasks. Use the sun or moon control to switch between light and dark themes.

The logo, brand mark, and typography are sourced from the PARTT agency website. Font licenses are included in `frontend/public/brand`.
