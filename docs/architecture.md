# Architecture

PARTT is a single Spring Boot application with packages grouped around accounts, clients, tasks, calendar, and file storage. React renders the views and talks to Spring through a same-origin Nginx proxy. During development, Vite proxies requests to Spring. The single-service image in the root `Dockerfile`, used on Render, serves the built React app from Spring Boot instead of Nginx.

```mermaid
flowchart LR
    Browser[React browser client] --> Proxy[Nginx or Vite proxy]
    Proxy --> App[Spring Boot]
    App --> DB[(PostgreSQL)]
    App --> Storage[Attachment provider]
    Storage --> Drive[Google Drive API v3]
    Storage --> Mock[Development mock filesystem]
```

## Modules and data

| Module | Responsibilities |
| --- | --- |
| Accounts | Email authentication, bcrypt hashes, role tiers, administrative account actions, and session revocation |
| Calendar | Shared meetings and events, Amman wall-clock times, and versioned organizer or administrator edits |
| Clients | Contacts, archival, and authorized client attachments |
| Tasks | Work items, assignments, completion timestamps, dashboard SQL, CSV import, and activity history |
| Files | Provider abstraction, OAuth, upload recovery, streaming downloads, folder mapping, and durable deletion retries |
| Config | Security filters, Flyway startup, application health, initial administrator, and opt-in demo data |

One task row owns its current status. A normalized `assignments` table represents the many-to-many user relationship. Task activity records capture the actor and event. Deleted task activity retains the original task ID in `subject_id`. Archived clients and deactivated accounts remain referenced by their historical records.

Task and file actions share an authorization check against the assignment table. Writes that affect a task lock its row before checking assignments and updating metadata. Attachment deletion queues the storage object in a transaction. A scheduled job retries outstanding deletes. Incomplete upload sessions expire after six days.

The browser sends file chunks to Spring through the authenticated same-origin session. The backend buffers at most one 4 MiB chunk per request and streams downloads. Resuming probes the provider offset with a CSRF-protected request before continuing. The browser stores the opaque upload UUID locally for the selected file and resumes when the same file is selected again. Retrying finalization returns the existing attachment. The backend keeps Google access tokens in process memory and encrypts refresh tokens and resumable URLs in PostgreSQL. PostgreSQL stores file metadata and relationships.

## Permission and operating boundaries

Spring Security uses session cookies, role checks, and CSRF tokens. The user’s account status and session version are checked on protected requests. Sessions and login rate limits are managed by one application instance. The frontend uses client-side task filters and table pagination on the authorized task list. Dashboard totals and progress are computed by PostgreSQL. A larger deployment can move task list pagination and filtering into SQL without changing the role model.

The Drive provider creates private folders under one configured parent and uses inherited Drive permissions. PARTT access checks apply to requests through the app. Google Drive users with independent access to the parent can also access those files through Drive. Configure that parent with the organization’s intended membership.

Delegated task writes lock the task and read the active account under a shared row lock. Assignment and permission checks run within the same transaction as field and activity updates. Calendar mutations lock the event and compare its version so an old browser tab cannot silently overwrite another edit.
