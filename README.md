# PARTT Workspace

An internal task, client, and file workspace for a marketing agency. PARTT runs a React and TypeScript frontend built with Vite on the PARTT design system in `frontend/src/design.css`, and a modular Java 21 and Spring Boot backend with PostgreSQL. Flyway applies migrations at startup.

## Start locally

Install Docker with the Compose plugin, then run from the repository root.

```sh
cp .env.example .env
docker compose up --build -d --wait
```

Open [PARTT Workspace on port 3000](http://localhost:3000). The demo database loads clients, employees, a manager, an admin, and tasks with deadlines relative to the Amman business date. The sign-in page lists one demo account for each role. Choose one to fill in the form, then select **Sign in**. Demo attachments use a private local volume and need no credentials.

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

- Managers start on **Dashboard**, which shows the deadline strip, what needs attention, team workload, and client progress. Employees start on **My tasks**, which suggests the task to start with. Press **Ctrl K** or **/** to search tasks, clients, people, and files, and **C** to create a task.
- In **All tasks**, **Board**, or **Calendar**, combine the **Client**, **Employee**, **Status**, **Priority**, and **Deadline** filters. In **All tasks**, group rows, switch between active and completed work, or select rows to change status, priority, deadline, or assignees together. Each client page has its own overview, tasks, board, files, and team.
- On the **Board**, drag a card into a status column to move it for all assignees. In **Calendar**, drag a task to a day to change its deadline, or to **No deadline** to unschedule it. Calendar moves use the employee’s deadline permission. Organizers can drag their events to another day.
- On touchscreens, hold a card briefly and drag. With a keyboard, press **Tab** to reach the hidden **Move** handle on a card, press **Space**, use the arrow keys to choose a destination, and press **Space** to drop or **Escape** to cancel.
- Open **Calendar**, select a date, and choose **New event**. Set the type, start and end, and optional location and notes. Everyone signed in can see the entry. The organizer and administrators can edit or delete it. Times use Amman time, including when someone opens the workspace abroad.
- **Files** lists every attachment you can see in one folder per client and one per task. Images, video, and PDFs open in a preview.
- As an administrator, open **Team**, open the actions menu beside an employee, choose **Edit and change role**, and turn on **Can change deadlines**, **Can change priority**, or **Can edit notes**. Each right is independent and applies to future edits, including in existing sessions. Task activity records who made each change.
- **Settings → Appearance** switches light, dark, or device theme, the sidebar color, and the collapsed sidebar for this browser.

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

Playwright expects a running demo workspace at `http://localhost:3000`. Use `PLAYWRIGHT_BASE_URL` for another URL or `PLAYWRIGHT_CHROMIUM_EXECUTABLE` for a compatible system browser. GitHub Actions runs the Java, TypeScript, Vite, and browser suites on every push and pull request.

## Import a Google Sheets CSV

In Google Sheets choose **File → Download → Comma separated values**. Then open **Settings → Import tasks** as a manager or administrator and follow the seven steps.

1. Upload the CSV, or choose **Use a sample sheet** to try the flow.
2. Preview the first rows.
3. Match each column to Task, Client or project, Assigned to, Deadline, Status, or Notes. Common header names are matched automatically.
4. Match each person to an active employee or leave them unassigned, and match each client to an existing client, a new client, or no client. Several owners in one cell can be separated by commas, `&`, `+`, or `and`.
5. Check every row. The server flags duplicates by title, client, and deadline. Dates accept `DD/MM/YYYY`, `YYYY-MM-DD`, and `12 Dec 2026`. A row without a task name is skipped, and an unreadable date imports without a deadline.
6. Confirm. New clients are created first, then the selected rows are imported.
7. Review the result.

Nothing changes before the confirmation step. Each file may contain up to 1,000 rows and 2 MB. The server endpoint still accepts a CSV with `Deadline,Project,Task,Owner,Status,Notes,Days left` headers for scripted imports.

## API documentation

Sign in as an administrator and open [Swagger UI](http://localhost:3000/swagger-ui/index.html) or [OpenAPI JSON](http://localhost:3000/v3/api-docs). Use [the API notes](docs/api.md) for login, CSRF, and resumable uploads.

## Production deployment

To run on free hosting, follow [Deploy on Render with Supabase](docs/deploy-render-supabase.md). It uses `render.yaml` and the root `Dockerfile`, which bundles the browser app into the Spring Boot service. The steps below describe a self-hosted Docker Compose deployment.

Deploy a single backend replica behind the frontend proxy and a TLS-terminating internal ingress. Keep PostgreSQL and the backend on the private Compose network. Limit ingress to your organization and keep the port bound to loopback when the HTTPS proxy runs on the same host.

1. On the server, copy `.env.production.example` to `.env`. It sets `PARTT_PROFILE=production`, `PARTT_DEMO=false`, `COOKIE_SECURE=true`, and `STORAGE_PROVIDER=drive`. Start with a fresh database.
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

[Architecture](docs/architecture.md) · [Deploy on Render with Supabase](docs/deploy-render-supabase.md) · [Google Drive setup](docs/google-drive.md) · [Implementation checklist](docs/implementation-checklist.md)

## Wall display

Choose **Dashboard → Wall display**, or **Wall display** in the account menu, or bookmark `/#wall` after signing in. The layout scales to the screen. It shows open, urgent, overdue, and due-today counts, deadlines for the next seven days, client progress, and each person’s workload. Deadlines page automatically every 10 seconds. The display uses the current account’s authorized tasks and refreshes once a minute. If a refresh fails, it says so and keeps the last update. Move the mouse to show the controls for full screen, hiding client names, light or dark theme, and closing.

The logo, brand mark, and typography are sourced from the PARTT agency website. Poppins, Bebas Neue, and IBM Plex Sans Arabic are bundled through Fontsource under the SIL Open Font License.
