package com.partt.workspace.files;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Folder rows in PostgreSQL stand in for Drive; files are the mock-provider attachments filed into those folders. */
@Component
@ConditionalOnProperty(name = "partt.storage.provider", havingValue = "mock", matchIfMissing = true)
class MockFolders implements FolderStore {
    static final String ROOT = "root";
    private final JdbcClient db;

    MockFolders(JdbcClient db) { this.db = db; }

    private record Folder(String id, String name, String parentId, OffsetDateTime createdAt) {}
    private record File(String storageKey, String name, String mimeType, long sizeBytes, String folder,
                        OffsetDateTime createdAt, String uploadedBy) {}

    @Override
    public String root() { return ROOT; }

    @Override
    public List<Entry> list(String folderId) {
        var entries = new ArrayList<Entry>();
        for (var folder : db.sql("SELECT id, name, parent_id, created_at FROM library_folders WHERE parent_id = :parent ORDER BY name")
                .param("parent", folderId).query(Folder.class).list()) {
            entries.add(new Entry(folder.id(), folder.name(), true, DriveFolders.FOLDER, null, folder.createdAt(), null, null));
        }
        for (var file : files("f.folder_id = :folder ORDER BY f.name", folderId)) {
            entries.add(new Entry(file.storageKey(), file.name(), false, file.mimeType(), file.sizeBytes(), file.createdAt(), file.uploadedBy(), null));
        }
        return entries;
    }

    @Override
    public String createFolder(String parentId, String name) {
        String id = UUID.randomUUID().toString();
        db.sql("INSERT INTO library_folders (id, parent_id, name) VALUES (:id, :parent, :name)")
                .param("id", id).param("parent", parentId).param("name", name).update();
        return id;
    }

    @Override
    public Item item(String id) {
        if (ROOT.equals(id)) return new Item(ROOT, "PARTT Workspace", true, DriveFolders.FOLDER, null, List.of(), null);
        var folder = db.sql("SELECT id, name, parent_id, created_at FROM library_folders WHERE id = :id").param("id", id)
                .query(Folder.class).optional();
        if (folder.isPresent()) {
            return new Item(id, folder.get().name(), true, DriveFolders.FOLDER, null, List.of(folder.get().parentId()), null);
        }
        return files("f.storage_key = :folder", id).stream().findFirst()
                .map(file -> new Item(id, file.name(), false, file.mimeType(), file.sizeBytes(), List.of(file.folder()), null))
                .orElse(null);
    }

    @Override
    public void trash(String id) {
        db.sql("""
                WITH removed AS (DELETE FROM attachments WHERE provider = 'mock' AND storage_key = :id RETURNING provider, storage_key)
                INSERT INTO storage_deletions (provider, storage_key) SELECT provider, storage_key FROM removed ON CONFLICT DO NOTHING
                """).param("id", id).update();
    }

    private List<File> files(String where, String value) {
        return db.sql("""
                SELECT f.storage_key, f.name, f.mime_type, f.size_bytes, f.folder_id AS folder, f.created_at,
                       u.name AS uploaded_by
                FROM attachments f LEFT JOIN accounts u ON u.id = f.uploaded_by
                WHERE f.provider = 'mock' AND\s""" + where).param("folder", value).query(File.class).list();
    }
}
