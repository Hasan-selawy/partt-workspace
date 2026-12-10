package com.partt.workspace.files;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DriveStorageTest {
    private final HttpClient http = mock(HttpClient.class);
    private final DriveConnection connection = mock(DriveConnection.class);
    private final DriveStorage storage = new DriveStorage(connection, new ObjectMapper(), http);
    private final BlobStorage.Location location = new BlobStorage.Location(
            "https://www.googleapis.com/upload/drive/v3/files?upload_id=test-session", "test-file");

    @BeforeEach
    void credentials() {
        when(connection.accessToken()).thenReturn("fake-access-token");
    }

    @Test
    void initiatesPrivateSharedDriveUploadsWithGeneratedIds() throws Exception {
        var destination = new BlobStorage.Destination(UUID.randomUUID(), 9L, 2L, "Studio", null, "design.psd", "image/vnd.adobe.photoshop", 6);
        when(connection.taskFolder(destination)).thenReturn("test-folder");
        var generated = response(200, "{\"ids\":[\"test-file\"]}", Map.of());
        var started = response(200, null, Map.of("Location", List.of(location.locator())));
        when(http.send(any(), any())).thenReturn(generated).thenReturn(started);
        assertThat(storage.start(destination)).isEqualTo(location);
        var requests = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http, times(2)).send(requests.capture(), any());
        var start = requests.getAllValues().getLast();
        assertThat(start.uri().getQuery()).contains("uploadType=resumable", "supportsAllDrives=true");
        assertThat(start.headers().firstValue("X-Upload-Content-Type")).contains("image/vnd.adobe.photoshop");
        assertThat(start.headers().firstValue("Authorization")).contains("Bearer fake-access-token");
    }

    @Test
    void resolvesResumeOffsetAndRecoversWhenFinalResponseWasLost() throws Exception {
        var pending = response(308, null, Map.of("Range", List.of("bytes=0-5")));
        var expired = response(404, null, Map.of());
        var completed = response(200, "{\"size\":\"10\"}", Map.of());
        when(http.send(any(), any())).thenReturn(pending).thenReturn(expired).thenReturn(completed);
        assertThat(storage.status(location, 10)).isEqualTo(new BlobStorage.Transfer(6, false));
        assertThat(storage.status(location, 10)).isEqualTo(new BlobStorage.Transfer(10, true));
        var requests = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http, times(3)).send(requests.capture(), any());
        assertThat(requests.getAllValues().getFirst().headers().firstValue("Content-Range")).contains("bytes */10");
    }

    @Test
    void refusesToSendDriveAuthorizationToUnexpectedHosts() {
        var unsafe = new BlobStorage.Location("https://example.com/upload", "test-file");
        assertThatThrownBy(() -> storage.status(unsafe, 10)).isInstanceOf(java.io.IOException.class);
        verifyNoInteractions(http);
    }

    @SuppressWarnings("unchecked")
    private HttpResponse<Object> response(int status, String body, Map<String, List<String>> headers) {
        var response = (HttpResponse<Object>) mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(status);
        when(response.body()).thenReturn(body == null ? null : body.getBytes(StandardCharsets.UTF_8));
        when(response.headers()).thenReturn(HttpHeaders.of(headers, (key, value) -> true));
        return response;
    }
}
