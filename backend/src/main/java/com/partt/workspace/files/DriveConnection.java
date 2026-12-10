package com.partt.workspace.files;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.net.URI;
import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@Component
class DriveConnection {
    private static final String TOKEN_CONTEXT = "drive-refresh";
    private final JdbcClient db;
    private final TransactionTemplate transactions;
    private final DriveSecrets secrets;
    private final Clock clock;
    private final String clientId;
    private final String clientSecret;
    private final String redirect;
    private final RestClient oauth;
    private final RestClient drive;
    private Access cachedAccess;

    record Connection(String rootFolderId, String sharedDriveId, String encryptedRefreshToken) {}
    record State(String value, String verifier, String parent, String sharedDrive, long expires, String account) {}
    record Authorization(String url, State state) {}
    record Tokens(@JsonProperty("access_token") String access, @JsonProperty("refresh_token") String refresh,
                  @JsonProperty("expires_in") long expires) {}
    record Access(String token, long expires, String connectionToken) {}
    record Folder(String id) {}

    DriveConnection(JdbcClient db, TransactionTemplate transactions, DriveSecrets secrets, Clock clock,
                    @Value("${partt.storage.oauth-client-id}") String clientId,
                    @Value("${partt.storage.oauth-client-secret}") String clientSecret,
                    @Value("${partt.storage.oauth-redirect-uri}") String redirect) {
        this.db = db;
        this.transactions = transactions;
        this.secrets = secrets;
        this.clock = clock;
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.redirect = redirect;
        var requests = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
        requests.setReadTimeout(Duration.ofSeconds(30));
        oauth = RestClient.builder().baseUrl("https://oauth2.googleapis.com").requestFactory(requests).build();
        drive = RestClient.builder().baseUrl("https://www.googleapis.com").requestFactory(requests).build();
    }

    boolean configured() {
        return !clientId.isBlank() && !clientSecret.isBlank() && !redirect.isBlank() && secrets.configured();
    }

    Optional<Connection> current() {
        return db.sql("SELECT root_folder_id, shared_drive_id, encrypted_refresh_token FROM drive_connections WHERE id = 1")
                .query(Connection.class).optional();
    }

    String root() {
        return current().map(Connection::rootFolderId).orElseThrow(() -> new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE, "An administrator must connect Google Drive."));
    }

    /** Points the workspace at an existing private folder that the connected account can write to. */
    synchronized void useRoot(String folderId) {
        var connection = current().orElseThrow(() -> new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE, "An administrator must connect Google Drive."));
        String token = accessToken();
        com.fasterxml.jackson.databind.JsonNode folder;
        try {
            folder = drive.get().uri("/drive/v3/files/{id}?supportsAllDrives=true&fields=mimeType,trashed,driveId,capabilities(canAddChildren)", folderId)
                    .headers(headers -> headers.setBearerAuth(token)).retrieve().body(com.fasterxml.jackson.databind.JsonNode.class);
        } catch (org.springframework.web.client.HttpClientErrorException.NotFound missing) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The connected Google account cannot see that folder.");
        }
        if (folder == null || !DriveFolders.FOLDER.equals(folder.path("mimeType").asText()) || folder.path("trashed").asBoolean()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a Google Drive folder that is not in the trash.");
        }
        if (!folder.path("capabilities").path("canAddChildren").asBoolean()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The connected Google account cannot add files to that folder.");
        }
        String shared = folder.path("driveId").asText(null);
        try {
            requirePrivateFolder(folderId, shared, token);
        } catch (IllegalStateException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, error.getMessage());
        }
        db.sql("UPDATE drive_connections SET root_folder_id = :root, shared_drive_id = :shared WHERE id = 1")
                .param("root", folderId).param("shared", shared).update();
    }

    Authorization authorize(String parent, String sharedDrive, String actor) {
        if (!configured()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Configure Google OAuth on the server.");
        var active = current();
        if (active.isPresent()) {
            parent = "";
            sharedDrive = active.get().sharedDriveId();
        }
        var state = new State(UUID.randomUUID().toString(), UUID.randomUUID().toString() + UUID.randomUUID(),
                parent, sharedDrive, clock.millis() + Duration.ofMinutes(10).toMillis(), actor);
        String challenge;
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                    .digest(state.verifier().getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            challenge = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
        String url = UriComponentsBuilder.fromUriString("https://accounts.google.com/o/oauth2/v2/auth")
                .queryParam("client_id", "{client}").queryParam("redirect_uri", "{redirect}")
                .queryParam("response_type", "code").queryParam("scope", "{scope}")
                .queryParam("access_type", "offline").queryParam("prompt", "consent").queryParam("state", "{state}")
                .queryParam("code_challenge", challenge).queryParam("code_challenge_method", "S256").encode()
                .buildAndExpand(Map.of("client", clientId, "redirect", redirect, "scope", "https://www.googleapis.com/auth/drive",
                        "state", state.value())).toUriString();
        return new Authorization(url, state);
    }

    synchronized void connect(State state, String value, String code, String actor) {
        if (state == null || !state.account().equals(actor) || state.expires() <= clock.millis() || !state.value().equals(value)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Start a new Google Drive authorization.");
        }
        Tokens tokens = exchange(Map.of("grant_type", "authorization_code", "code", code,
                "redirect_uri", redirect, "code_verifier", state.verifier()));
        if (tokens.refresh() == null || tokens.refresh().isBlank()) throw new IllegalStateException("Google did not grant offline access.");
        transactions.executeWithoutResult(transaction -> {
            db.sql("SELECT pg_advisory_xact_lock(48231005)").query((row, index) -> true).single();
            var active = current();
            String root;
            String shared = state.sharedDrive();
            if (active.isPresent()) {
                root = active.get().rootFolderId();
                shared = active.get().sharedDriveId();
                var capability = drive.get().uri("/drive/v3/files/{id}?supportsAllDrives=true&fields=capabilities(canAddChildren)", root)
                        .headers(headers -> headers.setBearerAuth(tokens.access())).retrieve().body(com.fasterxml.jackson.databind.JsonNode.class);
                if (capability == null || !capability.path("capabilities").path("canAddChildren").asBoolean()) {
                    throw new IllegalStateException("The selected Google account cannot write to the workspace folder.");
                }
            } else {
                String parent = state.parent().isBlank() ? shared : state.parent();
                if (parent != null && !parent.isBlank()) requirePrivateFolder(parent, shared, tokens.access());
                root = createFolder("PARTT Workspace", parent, tokens.access());
            }
            requirePrivateFolder(root, shared, tokens.access());
            String sealed = secrets.seal(tokens.refresh(), TOKEN_CONTEXT);
            db.sql("""
                    INSERT INTO drive_connections (id, root_folder_id, shared_drive_id, encrypted_refresh_token)
                    VALUES (1, :root, :shared, :token)
                    ON CONFLICT (id) DO UPDATE SET encrypted_refresh_token = EXCLUDED.encrypted_refresh_token, connected_at = now()
                    """).param("root", root).param("shared", shared).param("token", sealed).update();
            cachedAccess = new Access(tokens.access(), expiry(tokens), sealed);
        });
    }

    synchronized String accessToken() {
        var connection = current().orElseThrow(() -> new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE, "An administrator must connect Google Drive."));
        if (cachedAccess == null || cachedAccess.expires() <= clock.millis()
                || !cachedAccess.connectionToken().equals(connection.encryptedRefreshToken())) {
            Tokens tokens = exchange(Map.of("grant_type", "refresh_token", "refresh_token",
                    secrets.open(connection.encryptedRefreshToken(), TOKEN_CONTEXT)));
            cachedAccess = new Access(tokens.access(), expiry(tokens), connection.encryptedRefreshToken());
        }
        return cachedAccess.token();
    }

    private long expiry(Tokens tokens) {
        return clock.millis() + Duration.ofSeconds(Math.max(0, tokens.expires() - 60)).toMillis();
    }

    String taskFolder(BlobStorage.Destination destination) {
        String token = accessToken();
        String root = current().orElseThrow().rootFolderId();
        return transactions.execute(transaction -> {
            db.sql("SELECT pg_advisory_xact_lock(48231006)").query((row, index) -> true).single();
            String clientKey = "client:" + destination.clientId();
            String client = folder(clientKey, destination.clientName() == null ? "No client" : destination.clientName(), root, token);
            String taskKey = clientKey + ":task:" + destination.taskId();
            String task = folder(taskKey, "Task " + destination.taskId(), client, token);
            return folder(taskKey + ":files", "Files", task, token);
        });
    }

    private String folder(String key, String name, String parent, String token) {
        return db.sql("SELECT folder_id FROM drive_folders WHERE folder_key = :key").param("key", key)
                .query(String.class).optional().orElseGet(() -> {
                    String id = createFolder(name, parent, token);
                    db.sql("INSERT INTO drive_folders VALUES (:key, :id)").param("key", key).param("id", id).update();
                    return id;
                });
    }

    private void requirePrivateFolder(String id, String sharedDrive, String token) {
        if (sharedDrive != null && !sharedDrive.isBlank()) {
            var folder = drive.get().uri("/drive/v3/files/{id}?supportsAllDrives=true&fields=driveId", id)
                    .headers(headers -> headers.setBearerAuth(token)).retrieve().body(com.fasterxml.jackson.databind.JsonNode.class);
            if (folder == null || !sharedDrive.equals(folder.path("driveId").asText())) {
                throw new IllegalStateException("The parent folder is outside the selected Shared Drive.");
            }
        }
        String cursor = "";
        do {
            // Drive rejects an empty pageToken as expired, so only send it for later pages.
            String uri = "/drive/v3/files/{id}/permissions?supportsAllDrives=true&fields=nextPageToken,permissions(type)"
                    + (cursor.isEmpty() ? "" : "&pageToken={cursor}");
            var page = drive.get().uri(uri, id, cursor)
                    .headers(headers -> headers.setBearerAuth(token)).retrieve().body(com.fasterxml.jackson.databind.JsonNode.class);
            if (page == null) throw new IllegalStateException("The Drive folder permissions could not be verified.");
            for (var permission : page.path("permissions")) {
                if ("anyone".equals(permission.path("type").asText())) {
                    throw new IllegalStateException("Select a private Google Drive folder.");
                }
            }
            cursor = page.path("nextPageToken").asText("");
        } while (!cursor.isEmpty());
    }

    private String createFolder(String name, String parent, String token) {
        var metadata = new java.util.HashMap<String, Object>();
        metadata.put("name", name);
        metadata.put("mimeType", "application/vnd.google-apps.folder");
        if (parent != null && !parent.isBlank()) metadata.put("parents", List.of(parent));
        var created = drive.post().uri("/drive/v3/files?supportsAllDrives=true&fields=id")
                .headers(headers -> headers.setBearerAuth(token)).contentType(MediaType.APPLICATION_JSON).body(metadata)
                .retrieve().body(Folder.class);
        if (created == null || created.id() == null) throw new IllegalStateException("Drive did not return a folder ID.");
        return created.id();
    }

    private Tokens exchange(Map<String, String> values) {
        var form = new LinkedMultiValueMap<String, String>();
        form.add("client_id", clientId);
        form.add("client_secret", clientSecret);
        values.forEach(form::add);
        var tokens = oauth.post().uri("/token").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(form).retrieve().body(Tokens.class);
        if (tokens == null || tokens.access() == null) throw new IllegalStateException("Google did not grant access.");
        return tokens;
    }
}
