package com.partt.workspace.files;

import java.nio.file.Path;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.*;

class FileStorageTest {
    @TempDir Path files;

    @Test
    void encryptsTokensWithRandomNoncesAndBindsTheirPurpose() {
        var secrets = new DriveSecrets(Base64.getEncoder().encodeToString(new byte[32]));
        String encrypted = secrets.seal("test-refresh-token", "token");
        assertThat(encrypted).isNotEqualTo(secrets.seal("test-refresh-token", "token")).doesNotContain("test-refresh-token");
        assertThat(secrets.open(encrypted, "token")).isEqualTo("test-refresh-token");
        assertThatThrownBy(() -> secrets.open(encrypted, "upload")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void mockProviderPersistsPartialOffsetsAndFinishesOnlyOnce() throws Exception {
        var provider = new LocalStorage(files);
        var destination = new BlobStorage.Destination(UUID.randomUUID(), 1L, null, null, null, "example.txt", "text/plain", 6);
        var locator = provider.start(destination);
        assertThat(provider.write(locator, 0, 0, 6, new byte[]{1, 2, 3})).isEqualTo(new BlobStorage.Transfer(3, false));
        assertThat(provider.status(locator, 6).received()).isEqualTo(3);
        assertThat(provider.write(locator, 0, 0, 6, new byte[]{1, 2, 3}).received()).isEqualTo(3);
        assertThat(provider.write(locator, 3, 3, 6, new byte[]{4, 5, 6}).complete()).isTrue();
        try (var stream = new LimitedInputStream(provider.open(locator.key(), 3, 2), 2)) {
            assertThat(stream.readAllBytes()).containsExactly(4, 5);
        }
        provider.delete(locator.key());
        assertThat(provider.status(locator, 6).received()).isZero();
    }

    @Test
    void blocksActivePreviewImpersonationAndUnsupportedFiles() {
        assertThat(FileTypes.mime("design.psd", "")).isEqualTo("image/vnd.adobe.photoshop");
        assertThat(FileTypes.preview("image/svg+xml")).isFalse();
        assertThatThrownBy(() -> FileTypes.mime("installer.exe", "")).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> FileTypes.verifyPreview("image/png", "<html>".getBytes()))
                .isInstanceOf(ResponseStatusException.class);
    }
}
