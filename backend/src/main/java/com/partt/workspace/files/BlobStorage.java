package com.partt.workspace.files;

import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

interface BlobStorage {
    record Destination(UUID uploadId, long taskId, Long clientId, String clientName, String name, String mime, long size) {}
    record Location(String locator, String key) {}
    record Transfer(long received, boolean complete) {}

    String name();
    Location start(Destination destination) throws IOException;
    Transfer status(Location location, long size) throws IOException;
    Transfer write(Location location, long recordedOffset, long offset, long size, byte[] data) throws IOException;
    InputStream open(String key, long offset, long limit) throws IOException;
    void delete(String key) throws IOException;
}
