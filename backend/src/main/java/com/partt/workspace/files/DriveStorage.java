package com.partt.workspace.files;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "partt.storage.provider", havingValue = "drive")
class DriveStorage implements BlobStorage {
    private static final String BASE = "https://www.googleapis.com";
    private final HttpClient http;
    private final DriveConnection connection;
    private final ObjectMapper json;

    @org.springframework.beans.factory.annotation.Autowired
    DriveStorage(DriveConnection connection, ObjectMapper json) {
        this(connection, json, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
    }

    DriveStorage(DriveConnection connection, ObjectMapper json, HttpClient http) {
        this.http = http;
        this.connection = connection;
        this.json = json;
    }

    @Override
    public String name() { return "drive"; }

    @Override
    public Location start(Destination destination) throws IOException {
        var generated = send(request(BASE + "/drive/v3/files/generateIds?count=1").GET().build(), HttpResponse.BodyHandlers.ofByteArray());
        require(generated.statusCode(), 200);
        String key = json.readTree(generated.body()).path("ids").path(0).asText();
        if (key.isBlank()) throw new IOException("Drive returned no file ID.");
        String folder = destination.folderId() != null ? destination.folderId() : connection.taskFolder(destination);
        byte[] metadata = json.writeValueAsBytes(Map.of("id", key, "name", destination.name(), "parents", List.of(folder)));
        var result = send(request(BASE + "/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id")
                .header("Content-Type", "application/json; charset=UTF-8")
                .header("X-Upload-Content-Type", destination.mime()).header("X-Upload-Content-Length", String.valueOf(destination.size()))
                .POST(HttpRequest.BodyPublishers.ofByteArray(metadata)).build(), HttpResponse.BodyHandlers.discarding());
        require(result.statusCode(), 200, 201);
        String location = result.headers().firstValue("Location").orElseThrow(() -> new IOException("Drive returned no upload session."));
        return new Location(location, key);
    }

    @Override
    public Transfer status(Location location, long size) throws IOException {
        return transfer(location, size, "bytes */" + size, HttpRequest.BodyPublishers.noBody());
    }

    @Override
    public Transfer write(Location location, long recordedOffset, long offset, long size, byte[] data) throws IOException {
        return transfer(location, size, "bytes " + offset + "-" + (offset + data.length - 1) + "/" + size,
                HttpRequest.BodyPublishers.ofByteArray(data));
    }

    private Transfer transfer(Location location, long size, String range, HttpRequest.BodyPublisher body) throws IOException {
        var result = send(request(location.locator()).header("Content-Range", range).PUT(body).build(), HttpResponse.BodyHandlers.discarding());
        int status = result.statusCode();
        if (status == 308) {
            long received = result.headers().firstValue("Range")
                    .map(value -> Long.parseLong(value.substring(value.lastIndexOf('-') + 1)) + 1).orElse(0L);
            return new Transfer(received, false);
        }
        if (status == 200 || status == 201) return new Transfer(size, true);
        if (status == 404 || status == 410) {
            var file = send(request(BASE + "/drive/v3/files/" + location.key() + "?supportsAllDrives=true&fields=size")
                    .GET().build(), HttpResponse.BodyHandlers.ofByteArray());
            if (file.statusCode() == 200 && json.readTree(file.body()).path("size").asLong() == size) return new Transfer(size, true);
            if (file.statusCode() == 404) throw new ExpiredUpload();
        }
        throw new IOException("Drive rejected the upload chunk (HTTP " + status + ").");
    }

    @Override
    public InputStream open(String key, long offset, long limit) throws IOException {
        var response = send(request(BASE + "/drive/v3/files/" + key + "?alt=media&supportsAllDrives=true")
                .header("Range", "bytes=" + offset + "-" + (offset + limit - 1)).GET().build(), HttpResponse.BodyHandlers.ofInputStream());
        if (response.statusCode() != 206 && !(response.statusCode() == 200 && offset == 0)) {
            response.body().close();
            throw new IOException("Drive rejected the download (HTTP " + response.statusCode() + ").");
        }
        return response.body();
    }

    @Override
    public void delete(String key) throws IOException {
        var response = send(request(BASE + "/drive/v3/files/" + key + "?supportsAllDrives=true")
                .DELETE().build(), HttpResponse.BodyHandlers.discarding());
        require(response.statusCode(), 204, 404);
    }

    private HttpRequest.Builder request(String url) throws IOException {
        URI uri = URI.create(url);
        if (!"https".equals(uri.getScheme()) || !"www.googleapis.com".equals(uri.getHost()) || uri.getPort() != -1) {
            throw new IOException("Unexpected Drive API endpoint.");
        }
        return HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(45))
                .header("Authorization", "Bearer " + connection.accessToken());
    }

    private <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> handler) throws IOException {
        try {
            return http.send(request, handler);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IOException("Drive request interrupted.", error);
        }
    }

    private void require(int actual, int... expected) throws IOException {
        for (int status : expected) if (status == actual) return;
        throw new IOException("Unexpected Drive response (HTTP " + actual + ").");
    }

    static class ExpiredUpload extends IOException {}
}
