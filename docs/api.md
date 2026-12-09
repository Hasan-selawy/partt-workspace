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

The browser app runs on the same origin as these endpoints, and uploads remain associated with their initiating account.
