package com.partt.workspace.files;

import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class LocalStorage implements BlobStorage {
    private final Path directory;

    LocalStorage(@Value("${partt.storage.directory}") Path directory) {
        this.directory = directory.toAbsolutePath().normalize();
    }

    @Override
    public String name() { return "mock"; }

    @Override
    public Location start(Destination destination) throws IOException {
        Files.createDirectories(directory);
        return new Location("", destination.uploadId().toString());
    }

    @Override
    public Transfer status(Location location, long size) throws IOException {
        if (Files.exists(path(location.key()))) return new Transfer(size, true);
        Path partial = partial(location.key());
        long received = Files.exists(partial) ? Files.size(partial) : 0;
        if (received == size) Files.move(partial, path(location.key()), StandardCopyOption.ATOMIC_MOVE);
        return new Transfer(received, received == size);
    }

    @Override
    public Transfer write(Location location, long recordedOffset, long offset, long size, byte[] data) throws IOException {
        Transfer state = status(location, size);
        if (state.received() != offset || state.complete()) return state;
        try (var file = new RandomAccessFile(partial(location.key()).toFile(), "rw")) {
            file.seek(offset);
            try {
                file.write(data);
            } catch (IOException error) {
                file.setLength(offset);
                throw error;
            }
        }
        long received = offset + data.length;
        if (received == size) {
            Files.move(partial(location.key()), path(location.key()), StandardCopyOption.ATOMIC_MOVE);
        }
        return new Transfer(received, received == size);
    }

    @Override
    public InputStream open(String key, long offset, long limit) throws IOException {
        var stream = Files.newInputStream(path(key));
        try {
            stream.skipNBytes(offset);
            return stream;
        } catch (IOException error) {
            stream.close();
            throw error;
        }
    }

    @Override
    public void delete(String key) throws IOException {
        Files.deleteIfExists(path(key));
        Files.deleteIfExists(partial(key));
    }

    private Path path(String key) { return directory.resolve(UUID.fromString(key).toString()); }
    private Path partial(String key) { return path(key).resolveSibling(key + ".part"); }
}
