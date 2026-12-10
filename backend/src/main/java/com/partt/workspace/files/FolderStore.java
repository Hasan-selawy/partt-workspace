package com.partt.workspace.files;

import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;

/** The folder tree behind the Files page: live Google Drive in production, database rows with the mock provider. */
interface FolderStore {
    record Entry(String id, String name, boolean folder, String mimeType, Long sizeBytes, OffsetDateTime modifiedAt,
                 String modifiedBy, String link) {}
    record Item(String id, String name, boolean folder, String mimeType, Long sizeBytes, List<String> parents, String link) {}

    String root();
    List<Entry> list(String folderId) throws IOException;
    String createFolder(String parentId, String name) throws IOException;
    /** Returns null when the item does not exist or is in the trash. */
    Item item(String id) throws IOException;
    void trash(String id) throws IOException;
}
