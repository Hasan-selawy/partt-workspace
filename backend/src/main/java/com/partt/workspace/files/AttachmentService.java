package com.partt.workspace.files;

import com.partt.workspace.accounts.AccountService.Account;
import com.partt.workspace.tasks.TaskService;
import java.io.IOException;
import java.io.InputStream;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class AttachmentService {
    static final int CHUNK = 4 * 1024 * 1024;
    private static final Logger log = LoggerFactory.getLogger(AttachmentService.class);
    private static final Pattern RANGE = Pattern.compile("bytes (\\d{1,15})-(\\d{1,15})/(\\d{1,15})");
    private final JdbcClient db;
    private final TaskService tasks;
    private final TransactionTemplate transactions;
    private final Map<String, BlobStorage> providers;
    private final BlobStorage active;
    private final DriveSecrets secrets;
    private final LibraryService library;
    private final long maxSize;

    AttachmentService(JdbcClient db, TaskService tasks, TransactionTemplate transactions, DriveSecrets secrets, LibraryService library,
                      List<BlobStorage> providers, @Value("${partt.storage.provider}") String provider,
                      @Value("${partt.storage.max-file-bytes}") long maxSize) {
        this.db = db;
        this.tasks = tasks;
        this.transactions = transactions;
        this.secrets = secrets;
        this.library = library;
        this.providers = providers.stream().collect(Collectors.toMap(BlobStorage::name, Function.identity()));
        this.maxSize = maxSize;
        active = this.providers.get(provider);
        if (active == null) throw new IllegalArgumentException("STORAGE_PROVIDER must be mock or drive.");
    }

    private static final String ATTACHMENT = """
            SELECT f.id, f.task_id, f.name, f.size_bytes, f.mime_type, u.name AS uploaded_by, f.created_at
            FROM attachments f LEFT JOIN accounts u ON u.id = f.uploaded_by
            """;

    record Attachment(long id, Long taskId, String name, long sizeBytes, String mimeType, String uploadedBy,
                      OffsetDateTime createdAt) {}
    record Blob(String provider, String storageKey) {}
    record StoredFile(String name, String provider, String storageKey, long sizeBytes, String mimeType) {}
    record Upload(UUID id, long received, Attachment attachment) {}
    record Pending(UUID id, String name, long sizeBytes, String mimeType, String provider,
                   String encryptedLocation, String storageKey, long received, Long attachmentId, String folderId) {}

    List<Attachment> list(long taskId, Account account) {
        return transactions.execute(transaction -> {
            tasks.requireVisible(taskId, account, true);
            return db.sql(ATTACHMENT + " WHERE f.task_id = :task ORDER BY f.id")
                    .param("task", taskId).query(Attachment.class).list();
        });
    }

    List<Attachment> visible(Account account) {
        return db.sql(ATTACHMENT + """
                WHERE f.task_id IS NULL OR :manager
                   OR EXISTS (SELECT 1 FROM assignments a WHERE a.task_id = f.task_id AND a.account_id = :account)
                ORDER BY f.created_at DESC, f.id DESC
                """).param("manager", account.managesTasks()).param("account", account.id())
                .query(Attachment.class).list();
    }

    private Attachment attachment(long id) {
        return db.sql(ATTACHMENT + " WHERE f.id = :id").param("id", id).query(Attachment.class).single();
    }

    /**
     * Starts an upload into a workspace folder. A task upload without a folder goes to the client's current month;
     * an upload without a task needs a folder.
     */
    Upload start(Long taskId, String requestedFolder, Account account, String filename, String mimeType, long size) {
        var task = taskId == null ? null : tasks.get(taskId, account);
        if (size < 1 || size > maxSize) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Choose a nonempty file within the workspace upload limit.");
        }
        String name = FileTypes.name(filename);
        String mime = FileTypes.mime(name, mimeType);
        String folder = requestedFolder != null ? library.requireFolder(requestedFolder).id()
                : task == null ? null : task.clientId() != null ? library.currentMonth(task.clientId()) : null;
        if (task == null && folder == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a folder for the file.");
        UUID id = UUID.randomUUID();
        try {
            var location = active.start(new BlobStorage.Destination(id, taskId, task == null ? null : task.clientId(),
                    task == null ? null : task.clientName(), folder, name, mime, size));
            String locator = active.name().equals("drive") ? secrets.seal(location.locator(), id.toString()) : "";
            return transactions.execute(transaction -> {
                if (taskId != null) tasks.requireVisible(taskId, account, true);
                db.sql("""
                        INSERT INTO file_uploads (id, task_id, folder_id, account_id, name, mime_type, size_bytes, provider, encrypted_location, storage_key)
                        VALUES (:id, :task, :folder, :account, :name, :mime, :size, :provider, :locator, :key)
                        """).param("id", id).param("task", taskId).param("folder", folder).param("account", account.id()).param("name", name)
                        .param("mime", mime).param("size", size).param("provider", active.name())
                        .param("locator", locator).param("key", location.key()).update();
                return new Upload(id, 0, null);
            });
        } catch (IOException error) {
            throw storageFailure(error);
        }
    }

    Upload transfer(Long taskId, UUID id, Account account, String contentRange, InputStream stream) {
        if (taskId != null) tasks.requireVisible(taskId, account, false);
        return transactions.execute(transaction -> {
            if (taskId != null) tasks.requireVisible(taskId, account, true);
            var pending = db.sql("""
                    SELECT id, name, size_bytes, mime_type, provider, encrypted_location, storage_key, received, attachment_id, folder_id
                    FROM file_uploads WHERE id = :id AND COALESCE(task_id, 0) = :task AND account_id = :account FOR UPDATE
                    """).param("id", id).param("task", taskId == null ? 0L : taskId).param("account", account.id()).query(Pending.class)
                    .optional().orElseThrow(AttachmentService::notFound);
            if (pending.attachmentId() != null) {
                return new Upload(id, pending.sizeBytes(), attachment(pending.attachmentId()));
            }
            try {
                var provider = provider(pending.provider());
                String locator = pending.provider().equals("drive") ? secrets.open(pending.encryptedLocation(), id.toString()) : "";
                var location = new BlobStorage.Location(locator, pending.storageKey());
                var result = stream == null ? provider.status(location, pending.sizeBytes()) : write(provider, location, pending, contentRange, stream);
                if (result.received() < 0 || result.received() > pending.sizeBytes() || result.complete() != (result.received() == pending.sizeBytes())) {
                    throw new IOException("Invalid storage transfer state.");
                }
                Attachment attachment = null;
                if (result.complete()) {
                    attachment = attachment(db.sql("""
                            INSERT INTO attachments (task_id, folder_id, name, size_bytes, mime_type, provider, storage_key, uploaded_by)
                            VALUES (:task, :folder, :name, :size, :mime, :provider, :key, :account) RETURNING id
                            """).param("task", taskId).param("folder", pending.folderId()).param("name", pending.name())
                            .param("size", pending.sizeBytes()).param("mime", pending.mimeType()).param("provider", pending.provider())
                            .param("key", pending.storageKey()).param("account", account.id()).query(Long.class).single());
                    if (taskId != null) tasks.activity(taskId, account, "ATTACHMENT_ADDED", pending.name());
                }
                db.sql("UPDATE file_uploads SET received = :received, attachment_id = :attachment, touched_at = now() WHERE id = :id")
                        .param("received", result.received()).param("attachment", attachment == null ? null : attachment.id())
                        .param("id", id).update();
                return new Upload(id, result.received(), attachment);
            } catch (DriveStorage.ExpiredUpload expired) {
                throw new ResponseStatusException(HttpStatus.GONE, "The upload session expired. Select the file again to restart.");
            } catch (IOException error) {
                throw storageFailure(error);
            }
        });
    }

    private BlobStorage.Transfer write(BlobStorage provider, BlobStorage.Location location, Pending pending,
                                       String range, InputStream stream) throws IOException {
        var match = RANGE.matcher(range);
        if (!match.matches()) throw invalidChunk();
        long offset = Long.parseLong(match.group(1));
        long end = Long.parseLong(match.group(2));
        long total = Long.parseLong(match.group(3));
        long length = end - offset + 1;
        if (total != pending.sizeBytes() || end >= total || length < 1 || length > CHUNK
                || (end < total - 1 && length % (256 * 1024) != 0)) throw invalidChunk();
        if (offset != pending.received()) return provider.status(location, total);
        byte[] data = stream.readNBytes((int) length + 1);
        if (data.length != length) throw invalidChunk();
        if (offset == 0) FileTypes.verifyPreview(pending.mimeType(), data);
        try {
            return provider.write(location, pending.received(), offset, total, data);
        } catch (IOException error) {
            var recovered = provider.status(location, total);
            if (recovered.received() > offset) return recovered;
            throw error;
        }
    }

    StoredFile file(long taskId, long id, Account account) {
        return transactions.execute(transaction -> {
            tasks.requireVisible(taskId, account, true);
            return db.sql("""
                    SELECT name, provider, storage_key, size_bytes, mime_type FROM attachments WHERE id = :id AND task_id = :task
                    """).param("id", id).param("task", taskId).query(StoredFile.class).optional()
                    .orElseThrow(AttachmentService::notFound);
        });
    }

    InputStream open(StoredFile file, long offset, long length) {
        try {
            return provider(file.provider()).open(file.storageKey(), offset, length);
        } catch (IOException error) {
            throw storageFailure(error);
        }
    }

    /** Streams a file from the active provider's workspace folders, including files added there outside PARTT. */
    InputStream openFolderFile(String key, long offset, long length) {
        try {
            return active.open(key, offset, length);
        } catch (IOException error) {
            throw storageFailure(error);
        }
    }

    void delete(long taskId, long id, Account account) {
        transactions.executeWithoutResult(transaction -> {
            tasks.requireVisible(taskId, account, true);
            var file = db.sql("""
                    DELETE FROM attachments WHERE id = :id AND task_id = :task RETURNING name, provider, storage_key, size_bytes, mime_type
                    """).param("id", id).param("task", taskId).query(StoredFile.class).optional()
                    .orElseThrow(AttachmentService::notFound);
            db.sql("INSERT INTO storage_deletions (provider, storage_key) VALUES (:provider, :key) ON CONFLICT DO NOTHING")
                    .param("provider", file.provider()).param("key", file.storageKey()).update();
            tasks.activity(taskId, account, "ATTACHMENT_DELETED", file.name());
        });
    }

    @Scheduled(fixedDelay = 30_000)
    void cleanup() {
        db.sql("""
                WITH expired AS (
                    DELETE FROM file_uploads WHERE touched_at < now() - interval '6 days'
                    RETURNING provider, storage_key, attachment_id
                )
                INSERT INTO storage_deletions (provider, storage_key)
                SELECT provider, storage_key FROM expired WHERE attachment_id IS NULL ON CONFLICT DO NOTHING
                """).update();
        for (var blob : db.sql("""
                SELECT provider, storage_key FROM storage_deletions
                WHERE provider IN (:providers) ORDER BY last_attempt NULLS FIRST, provider, storage_key LIMIT 25
                """).param("providers", providers.keySet()).query(Blob.class).list()) {
            try {
                provider(blob.provider()).delete(blob.storageKey());
                db.sql("DELETE FROM storage_deletions WHERE provider = :provider AND storage_key = :key")
                        .param("provider", blob.provider()).param("key", blob.storageKey()).update();
            } catch (IOException | RuntimeException error) {
                db.sql("UPDATE storage_deletions SET last_attempt = now() WHERE provider = :provider AND storage_key = :key")
                        .param("provider", blob.provider()).param("key", blob.storageKey()).update();
                log.warn("Could not delete attachment from {} storage. Cleanup will retry.", blob.provider());
            }
        }
    }

    private BlobStorage provider(String name) {
        var provider = providers.get(name);
        if (provider == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "This attachment's storage provider is disabled.");
        return provider;
    }

    private static ResponseStatusException storageFailure(IOException error) {
        log.warn("File storage failed with {}.", error.getClass().getSimpleName());
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "File storage is temporarily unavailable. Select the same file to retry an upload.");
    }

    private static ResponseStatusException invalidChunk() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid upload chunk.");
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Attachment or upload session not found.");
    }
}
