# API usage

The generated OpenAPI specification is available to administrators at `/v3/api-docs`. Swagger UI is at `/swagger-ui/index.html`.

## Session and CSRF

1. GET `/api/session` and retain the session cookie. Read the returned `csrf` value.
2. POST `/api/login` with URL-encoded `email` and `password`. Send the CSRF value in `X-CSRF-TOKEN`. Success returns HTTP 204.
3. GET `/api/session` again after login to obtain the rotated CSRF token and current account.
4. Include the current cookie on API requests and include `X-CSRF-TOKEN` on writes. POST `/api/logout` to end the session.

Use GET `/api/health` for a database-backed health check. Protected tasks return 404 when the caller lacks access to the specific record.

## Resumable attachments

1. POST `/api/tasks/{taskId}/uploads` with `name`, `mimeType`, and `sizeBytes`. The response includes an upload ID and a confirmed byte offset.
2. PUT `/api/tasks/{taskId}/uploads/{uploadId}` as `application/octet-stream` with `Content-Range: bytes start-end/total`. Send chunks of 4 MiB or smaller. Non-final chunks must be multiples of 256 KiB.
3. After an interruption, POST `/api/tasks/{taskId}/uploads/{uploadId}/resume` and continue at the returned offset. If the session expired, start a new upload. After completion, the response includes attachment metadata.
4. GET `/api/tasks/{taskId}/attachments/{id}` to download. Add `?preview=true` for supported inline types. Send a single HTTP range for partial content.

GET `/api/attachments` lists every attachment on tasks the caller can see, newest first. Each item includes `taskId`, `uploadedBy`, and `createdAt`. Attachments uploaded before this field existed report `uploadedBy` as `null`.

The browser app runs on the same origin as these endpoints, and uploads remain associated with their initiating account.

## Team calendar

GET `/api/calendar?month=2026-01-01` lists workspace events overlapping the specified month. Event windows include their start and exclude their end. Timestamps represent local dates and times in `Asia/Amman`.

Any signed-in member can POST `/api/calendar` with an event object like the following.

```json
{
  "title": "Campaign review",
  "kind": "MEETING",
  "startsAt": "2026-01-16T09:00",
  "endsAt": "2026-01-16T09:45",
  "location": "Studio",
  "notes": "Bring the latest concept boards."
}
```

The supported kinds are `MEETING`, `EVENT`, `REMINDER`, and `OTHER`. To update, the organizer or an administrator sends the full event input and its last observed `version` to PUT `/api/calendar/{id}`. To delete, send DELETE `/api/calendar/{id}?version=N`. A stale version returns HTTP 409. Reload the calendar to retrieve the current version.

## Delegated task editing

Admins can use POST `/api/employees` or PUT `/api/employees/{id}` to set the employee account flags `editDeadlines`, `editPriorities`, and `editNotes`. New accounts default to false. Omitting a flag on update preserves the current setting for an employee. GET `/api/session` returns the caller’s current flags.

PATCH `/api/tasks/{id}/details` accepts changed fields from an assigned employee. Send `{"changeDeadline":true,"deadline":null}` to clear a deadline. An ISO date sets a deadline. The other optional fields are `priority`, `notes`, and `status`. The server checks current permissions and assignment on every request. Requesting a forbidden change returns HTTP 403 and rolls back the entire update. An inaccessible task returns HTTP 404.
