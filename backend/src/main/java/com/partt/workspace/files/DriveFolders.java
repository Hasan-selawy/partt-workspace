package com.partt.workspace.files;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@Component
@ConditionalOnProperty(name = "partt.storage.provider", havingValue = "drive")
class DriveFolders implements FolderStore {
    static final String FOLDER = "application/vnd.google-apps.folder";
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,200}");
    private static final String ENTRY_FIELDS = "id,name,mimeType,size,modifiedTime,lastModifyingUser(displayName),webViewLink";
    private final DriveConnection connection;
    private final RestClient drive;

    DriveFolders(DriveConnection connection) {
        this.connection = connection;
        var requests = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
        requests.setReadTimeout(Duration.ofSeconds(30));
        drive = RestClient.builder().baseUrl("https://www.googleapis.com").requestFactory(requests).build();
    }

    @Override
    public String root() { return connection.root(); }

    @Override
    public List<Entry> list(String folderId) throws IOException {
        requireId(folderId);
        var entries = new ArrayList<Entry>();
        String cursor = "";
        do {
            String uri = "/drive/v3/files?q={q}&fields={fields}&pageSize=1000&orderBy=folder,name_natural"
                    + "&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives"
                    + (cursor.isEmpty() ? "" : "&pageToken={cursor}");
            var page = get(uri, "'" + folderId + "' in parents and trashed = false", "nextPageToken,files(" + ENTRY_FIELDS + ")", cursor);
            for (var file : page.path("files")) {
                boolean folder = FOLDER.equals(file.path("mimeType").asText());
                entries.add(new Entry(file.path("id").asText(), file.path("name").asText(), folder, file.path("mimeType").asText(),
                        folder || !file.hasNonNull("size") ? null : file.path("size").asLong(),
                        file.hasNonNull("modifiedTime") ? OffsetDateTime.parse(file.path("modifiedTime").asText()) : null,
                        file.path("lastModifyingUser").path("displayName").asText(null), file.path("webViewLink").asText(null)));
            }
            cursor = page.path("nextPageToken").asText("");
        } while (!cursor.isEmpty());
        return entries;
    }

    @Override
    public String createFolder(String parentId, String name) throws IOException {
        requireId(parentId);
        try {
            var created = drive.post().uri("/drive/v3/files?supportsAllDrives=true&fields=id")
                    .headers(headers -> headers.setBearerAuth(connection.accessToken())).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("name", name, "mimeType", FOLDER, "parents", List.of(parentId))).retrieve().body(JsonNode.class);
            if (created == null || created.path("id").asText().isBlank()) throw new IOException("Drive did not return a folder ID.");
            return created.path("id").asText();
        } catch (RestClientException error) {
            throw new IOException("Drive could not create the folder.", error);
        }
    }

    @Override
    public Item item(String id) throws IOException {
        if (!ID.matcher(id).matches()) return null;
        try {
            var file = get("/drive/v3/files/{id}?supportsAllDrives=true&fields={fields}", id, "id,name,mimeType,size,parents,webViewLink,trashed", "");
            if (file.path("trashed").asBoolean()) return null;
            var parents = new ArrayList<String>();
            file.path("parents").forEach(parent -> parents.add(parent.asText()));
            boolean folder = FOLDER.equals(file.path("mimeType").asText());
            return new Item(file.path("id").asText(), file.path("name").asText(), folder, file.path("mimeType").asText(),
                    file.hasNonNull("size") ? file.path("size").asLong() : null, parents, file.path("webViewLink").asText(null));
        } catch (HttpClientErrorException.NotFound missing) {
            return null;
        }
    }

    @Override
    public void trash(String id) throws IOException {
        requireId(id);
        try {
            drive.patch().uri("/drive/v3/files/{id}?supportsAllDrives=true&fields=id", id)
                    .headers(headers -> headers.setBearerAuth(connection.accessToken())).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("trashed", true)).retrieve().toBodilessEntity();
        } catch (RestClientException error) {
            throw new IOException("Drive could not move the file to the trash.", error);
        }
    }

    private JsonNode get(String uri, Object first, Object second, Object third) throws IOException {
        try {
            var body = drive.get().uri(uri, first, second, third)
                    .headers(headers -> headers.setBearerAuth(connection.accessToken())).retrieve().body(JsonNode.class);
            if (body == null) throw new IOException("Drive returned an empty response.");
            return body;
        } catch (HttpClientErrorException.NotFound missing) {
            throw missing;
        } catch (RestClientException error) {
            throw new IOException("Drive could not list the folder.", error);
        }
    }

    private static void requireId(String id) throws IOException {
        if (!ID.matcher(id).matches()) throw new IOException("Invalid Drive ID.");
    }
}
