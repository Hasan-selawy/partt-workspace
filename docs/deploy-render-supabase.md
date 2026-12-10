# Deploy on Render (free) with Supabase (free)

PARTT runs as one Render web service built from the root `Dockerfile`. Spring Boot serves both the API and the browser app. Supabase hosts PostgreSQL. Files are stored in Google Drive, because a Render instance loses its local files whenever it restarts or sleeps.

What to expect on the free plans:

- Render stops the app after 15 minutes without visitors. The next visit shows Render's loading page for about one to two minutes while the app starts. Everyone who was signed in has to sign in again after the app sleeps.
- Render gives each workspace 750 free hours a month, shared by all free services in that workspace. A sleeping service uses no hours.
- Supabase pauses a free project after about a week without database activity. The data is kept, and you resume it from the Supabase dashboard.
- Supabase free projects have no automatic backups. Take your own, as described under [Back up the database](#back-up-the-database).

## 1. Create the Supabase database

1. In [Supabase](https://supabase.com/dashboard), create a project. Choose the region **Central EU (Frankfurt)** to match the Render region in `render.yaml`.
2. Set a database password of at least 16 characters. The app refuses to start in production with a shorter one. Letters and digits only avoids copy and paste mistakes. Save it in your password manager.
3. When the project is ready, select **Connect**, choose **Session pooler**, and note two values from the connection string:
   - the host, such as `aws-0-eu-central-1.pooler.supabase.com`
   - the user, which looks like `postgres.abcdefghijklmnop`

   Use the session pooler, not the direct connection. The direct connection only works over IPv6, which Render does not support. Do not use the transaction pooler on port 6543.
4. Recommended: in **Project Settings → Data API**, turn off the Data API. PARTT talks to PostgreSQL directly and keeps its tables in its own `partt` schema, which the Data API does not publish.

## 2. Generate the secrets

Generate a Drive encryption key. It protects the stored Google credentials. Keep a copy in your password manager, separate from database backups. Without it, Drive has to be reconnected.

```sh
openssl rand -base64 32
```

In PowerShell:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Choose the first administrator's email and a password of 12 or more characters.

## 3. Create the Render service

1. In [Render](https://dashboard.render.com), choose **New → Blueprint** and connect the GitHub repository. Select the branch to deploy. Render reads `render.yaml`.
2. Enter the values Render asks for:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | `jdbc:postgresql://<pooler host>:5432/postgres?sslmode=require` |
   | `POSTGRES_USER` | The session pooler user, `postgres.<project ref>` |
   | `POSTGRES_PASSWORD` | The Supabase database password |
   | `PARTT_ADMIN_EMAIL` | The first administrator's email |
   | `PARTT_ADMIN_PASSWORD` | The first administrator's password |
   | `DRIVE_ENCRYPTION_KEY` | The key from step 2 |
   | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | Leave empty for now. Step 5 fills them in. |

3. Apply the Blueprint. The first build takes several minutes. Render deploys again after each push to the branch, once the GitHub checks pass.
4. When the service shows **Live**, open its `onrender.com` address. Sign in with the administrator account.
5. Open **Settings → Your account** to set your name, and **Settings → Password** to change the password. Then delete `PARTT_ADMIN_PASSWORD` from the service's **Environment** page. It is only read when the database is empty.

Until Google Drive is connected, everything works except attachments, and **Settings → Google Drive** says that Drive isn't set up.

## 4. Invite the team

As the administrator, open **Team** and create an account for each person with the right role. Managers can import existing work from Google Sheets under **Settings → Import tasks**.

## 5. Connect Google Drive

1. Follow [the Google Drive setup guide](google-drive.md). Use the redirect URI `https://<your service>.onrender.com/api/drive/callback`, or the same path on your custom domain.
2. On the Render **Environment** page, set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `GOOGLE_OAUTH_REDIRECT_URI`. Render restarts the service.
3. In PARTT, open **Settings → Google Drive**, select **Connect Google Drive**, and approve access. Upload a small test file to a task, download it, and delete it.

## Back up the database

Run this from any computer with Docker, using the session pooler values. It saves only the PARTT schema.

```sh
docker run --rm -e PGPASSWORD='<database password>' postgres:17-alpine \
  pg_dump -h <pooler host> -p 5432 -U postgres.<project ref> -d postgres -n partt -Fc > partt-backup.dump
```

Keep the dump somewhere safe and encrypted, and keep the Drive encryption key separately. To restore, use `pg_restore` with the same connection details into an empty project.

## Troubleshooting

| Symptom in the Render logs | Fix |
| --- | --- |
| `Production requires demo disabled, Drive storage, HTTPS cookies, and a strong database password` | The database password is shorter than 16 characters, or one of the fixed values in `render.yaml` was changed. |
| `Tenant or user not found` or password authentication failed | `POSTGRES_USER` must be the pooler user `postgres.<project ref>`, and `POSTGRES_PASSWORD` the database password. |
| Connection attempts time out | `DATABASE_URL` points to the direct host `db.<ref>.supabase.co`. Use the session pooler host. |
| `DRIVE_ENCRYPTION_KEY must be a Base64-encoded 32-byte key` | Generate the key again with the command in step 2. Leave the variable empty only if Drive was never connected. |
| `Set PARTT_ADMIN_EMAIL and PARTT_ADMIN_PASSWORD` | The database is empty and the administrator values are missing. Set them and redeploy. |
| The Supabase project is paused | Resume it from the Supabase dashboard, then open the app again. |
