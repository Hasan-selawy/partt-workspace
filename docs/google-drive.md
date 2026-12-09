# Connect Google Drive

The application runs in development with `STORAGE_PROVIDER=mock`. A real Drive connection uses OAuth 2.0 and a company-controlled Google account. One application connection serves the workspace. Use a private Drive parent folder or a private Workspace Shared Drive with membership limited to the intended people.

## Google Cloud and Workspace setup

1. In the organization’s Google Cloud project, enable **Google Drive API**.
2. Configure the OAuth consent screen. For a Google Workspace organization, select **Internal** when available. Authorize the Drive scope `https://www.googleapis.com/auth/drive`. The app needs this scope to create and access files under a company-selected existing folder or Shared Drive. An external OAuth app using this restricted scope may require Google verification and additional review. See your Workspace administrator for OAuth app access controls.
3. Create an OAuth client of type **Web application**. Add the exact authorized redirect URI, for example `https://partt.example.com/api/drive/callback`. For local OAuth verification, the corresponding loopback URI is `http://localhost:3000/api/drive/callback`.
4. Assign the Google account permission to add, read, and remove content in the target folder. For a Shared Drive, use an account with sufficient management permissions for permanent deletion. Some organizations restrict permanent deletion to Shared Drive managers. For My Drive, choose an organization-managed account whose storage allocation covers the workspace files.
5. Set `STORAGE_PROVIDER=drive`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `GOOGLE_OAUTH_REDIRECT_URI`. Generate the application encryption key with `openssl rand -base64 32` and set `DRIVE_ENCRYPTION_KEY` using the secret manager. Retain a secure backup of the key.
6. Restart the application. As a PARTT administrator, open **Google Drive**, optionally enter the parent folder ID and Shared Drive ID, and click **Connect Google Drive**. Leave the parent empty to create the folder at the Shared Drive root or, if no Shared Drive ID was entered, the authorized user’s My Drive root.
7. Complete Google consent in the browser. The callback checks the session, state, expiry, and PKCE verifier. The app creates **PARTT Workspace** under the selected parent. Upload a small test file, verify access with an assigned employee, and remove the attachment in PARTT.

The app stores files under **PARTT Workspace / Client / Task ID / Files** and uses **No client** for unlinked tasks. Folder IDs are tracked independently of client names. Existing files stay in their original Drive folders if a task changes clients. PARTT still displays the attachment under the task. Set up a fresh workspace when provisioning a different Drive root.

In **Google Drive**, **Reconnect Google Drive** reauthorizes the existing root. Choose a Google account with access to that root. It may be necessary to revoke application access from the old account in Google after a successful reconnect.

## Files and recovery

The browser transfers files in 4 MiB chunks via the backend so Drive tokens and session URLs stay server-side. To resume after a disconnect, choose the same file again in the task. The backend reconciles the stored state with Google and continues at the confirmed offset. The default attachment limit is 2 GiB and can be changed using `MAX_FILE_BYTES`. The workspace accepts common image, video, PDF, archive, and design formats including PSD and AI. Image, video, and PDF previews use authorized range requests. Other supported formats download as attachments.

File removal is queued and retried after the database transaction commits. The queue remains in PostgreSQL if Drive denies deletion. Check the authorized account’s Drive role if deleted files remain in Drive. Changes to Drive membership are governed by Google. Downloads through PARTT require an authenticated user authorized for the task.

Live OAuth setup needs company credentials. The development provider exercises upload, resume, download, preview authorization, and delete flows without those credentials.
