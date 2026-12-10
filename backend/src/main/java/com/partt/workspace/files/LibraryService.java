package com.partt.workspace.files;

import com.partt.workspace.config.BusinessTime;
import java.io.IOException;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Files the workspace into the agency's Drive structure: numbered client folders, sections, months, categories, and shoots. */
@Service
class LibraryService {
    static final List<String> SECTIONS = List.of("01 - Brand Identity", "02 - Client Information & Briefs",
            "03 - Website & E-commerce", "04 - Permanent Assets", "05 - Monthly Work");
    static final String MONTHLY = "05 - Monthly Work";
    static final List<String> MONTHS = List.of("01 - January", "02 - February", "03 - March", "04 - April", "05 - May",
            "06 - June", "07 - July", "08 - August", "09 - September", "10 - October", "11 - November", "12 - December");
    static final List<String> CATEGORIES = List.of("01 - Strategy & Planning", "02 - Content & Copywriting", "03 - Graphic Design",
            "04 - Photography", "05 - Videography", "06 - Paid Ads", "07 - Approved Deliverables", "08 - Monthly Reports");
    static final Map<String, List<String>> SHOOT_PARTS = Map.of(
            "04 - Photography", List.of("RAW", "Edited"),
            "05 - Videography", List.of("RAW Footage", "Project Files", "Edited Videos"));
    private static final Pattern YEAR = Pattern.compile("20\\d{2}");
    private static final Pattern SHOOT = Pattern.compile("\\d{4}-\\d{2}-\\d{2} - [^/\\\\\\p{Cntrl}]{1,80}");
    private static final Pattern NUMBERED = Pattern.compile("(\\d{1,3})\\s*-\\s*(.+)");
    private static final long CACHE_MILLIS = 5 * 60_000;
    private static final Logger log = LoggerFactory.getLogger(LibraryService.class);

    private final FolderStore store;
    private final JdbcClient db;
    private final TransactionTemplate transactions;
    private final Clock clock;
    private final String provider;
    private final Map<String, Cached> items = new ConcurrentHashMap<>();

    record Crumb(String id, String name) {}
    record Entry(String id, String name, boolean folder, String mimeType, Long sizeBytes, OffsetDateTime modifiedAt,
                 String modifiedBy, String link, Long taskId, String taskTitle) {}
    record Listing(String id, String name, String link, List<Crumb> path, List<Entry> entries) {}
    private record Cached(FolderStore.Item item, long expires) {}
    private record Filed(String storageKey, Long taskId, String taskTitle, String uploadedBy) {}
    private record Client(String name) {}

    LibraryService(FolderStore store, JdbcClient db, TransactionTemplate transactions, Clock clock,
                   @Value("${partt.storage.provider}") String provider) {
        this.store = store;
        this.db = db;
        this.transactions = transactions;
        this.clock = clock;
        this.provider = provider;
    }

    Listing folder(String id) {
        String root = store.root();
        String target = "root".equals(id) ? root : id;
        var path = within(target, root);
        var folder = path.getLast();
        if (!folder.folder()) throw notFound();
        var entries = io(() -> store.list(target));
        var filed = new HashMap<String, Filed>();
        var keys = entries.stream().filter(entry -> !entry.folder()).map(FolderStore.Entry::id).toList();
        if (!keys.isEmpty()) {
            db.sql("""
                    SELECT a.storage_key, a.task_id, t.title AS task_title, u.name AS uploaded_by
                    FROM attachments a LEFT JOIN tasks t ON t.id = a.task_id LEFT JOIN accounts u ON u.id = a.uploaded_by
                    WHERE a.provider = :provider AND a.storage_key IN (:keys)
                    """).param("provider", provider).param("keys", keys).query(Filed.class).list()
                    .forEach(row -> filed.put(row.storageKey(), row));
        }
        var result = entries.stream().map(entry -> {
            var known = filed.get(entry.id());
            return new Entry(entry.id(), entry.name(), entry.folder(), entry.mimeType(), entry.sizeBytes(), entry.modifiedAt(),
                    known != null && known.uploadedBy() != null ? known.uploadedBy() : entry.modifiedBy(), entry.link(),
                    known == null ? null : known.taskId(), known == null ? null : known.taskTitle());
        }).toList();
        var crumbs = path.stream().map(item -> new Crumb(item.id().equals(root) ? "root" : item.id(),
                item.id().equals(root) ? "PARTT Workspace" : item.name())).toList();
        return new Listing(crumbs.getLast().id(), crumbs.getLast().name(), folder.link(), crumbs, result);
    }

    /** The client's numbered folder, matched by name the first time and created with the next number when missing. */
    String clientFolder(long clientId) {
        var client = db.sql("SELECT name FROM clients WHERE id = :id").param("id", clientId).query(Client.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Client not found."));
        String root = store.root();
        String key = "lib:" + root + ":client:" + clientId;
        return locked(() -> {
            var cached = db.sql("SELECT folder_id FROM drive_folders WHERE folder_key = :key").param("key", key).query(String.class).optional();
            if (cached.isPresent()) {
                var item = item(cached.get());
                if (item != null && item.folder() && item.parents().contains(root)) {
                    ensureChildren(cached.get(), SECTIONS);
                    return cached.get();
                }
                db.sql("DELETE FROM drive_folders WHERE folder_key = :key").param("key", key).update();
            }
            var folders = io(() -> store.list(root)).stream().filter(FolderStore.Entry::folder).toList();
            String wanted = normalize(client.name());
            String id = folders.stream().filter(folder -> matches(normalize(stripNumber(folder.name())), wanted))
                    .map(FolderStore.Entry::id).findFirst().orElse(null);
            if (id == null) {
                int next = folders.stream().map(folder -> NUMBERED.matcher(folder.name().strip()))
                        .filter(java.util.regex.Matcher::matches).mapToInt(match -> Integer.parseInt(match.group(1))).max().orElse(0) + 1;
                String name = String.format(Locale.ROOT, "%02d - %s", next, client.name().strip());
                id = io(() -> store.createFolder(root, name));
            }
            ensureChildren(id, SECTIONS);
            db.sql("INSERT INTO drive_folders (folder_key, folder_id) VALUES (:key, :id) ON CONFLICT (folder_key) DO UPDATE SET folder_id = EXCLUDED.folder_id")
                    .param("key", key).param("id", id).update();
            return id;
        });
    }

    /** Resolves a structured destination below the client folder, creating any missing level. */
    String path(long clientId, List<String> segments) {
        validate(segments);
        String client = clientFolder(clientId);
        return locked(() -> {
            String parent = client;
            for (int depth = 0; depth < segments.size(); depth++) {
                String name = segments.get(depth);
                parent = child(parent, name);
                if (depth == 2) ensureChildren(parent, CATEGORIES);
                if (depth == 4) ensureChildren(parent, SHOOT_PARTS.get(segments.get(3)));
            }
            return parent;
        });
    }

    String currentMonth(long clientId) {
        var today = BusinessTime.today(clock);
        return path(clientId, List.of(MONTHLY, String.valueOf(today.getYear()), MONTHS.get(today.getMonthValue() - 1)));
    }

    /** Creates a folder inside any workspace folder. A dated shoot inside Photography or Videography gets its standard subfolders. */
    String createFolder(String parentId, String name) {
        String clean = name == null ? "" : name.replaceAll("\\p{Cntrl}", "").strip();
        if (clean.isEmpty() || clean.length() > 120 || clean.contains("/") || clean.contains("\\")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a folder name with up to 120 characters and no slashes.");
        }
        var parent = requireFolder(parentId);
        return locked(() -> {
            String id = child(parent.id(), clean);
            var parts = SHOOT_PARTS.get(parent.name());
            if (parts != null && SHOOT.matcher(clean).matches()) ensureChildren(id, parts);
            return id;
        });
    }

    FolderStore.Item requireFolder(String id) {
        String root = store.root();
        var item = within("root".equals(id) ? root : id, root).getLast();
        if (!item.folder()) throw notFound();
        return item;
    }

    FolderStore.Item file(String id) {
        var item = within(id, store.root()).getLast();
        if (item.folder()) throw notFound();
        return item;
    }

    void trash(String id) {
        var item = file(id);
        io(() -> { store.trash(item.id()); return null; });
        items.remove(item.id());
        db.sql("DELETE FROM attachments WHERE provider = :provider AND storage_key = :key")
                .param("provider", provider).param("key", item.id()).update();
    }

    private void validate(List<String> segments) {
        boolean valid = !segments.isEmpty() && segments.size() <= 6 && SECTIONS.contains(segments.get(0));
        if (valid && segments.size() > 1) {
            valid = segments.get(0).equals(MONTHLY) && YEAR.matcher(segments.get(1)).matches()
                    && (segments.size() < 3 || MONTHS.contains(segments.get(2)))
                    && (segments.size() < 4 || CATEGORIES.contains(segments.get(3)))
                    && (segments.size() < 5 || (SHOOT_PARTS.containsKey(segments.get(3)) && SHOOT.matcher(segments.get(4)).matches()))
                    && (segments.size() < 6 || SHOOT_PARTS.get(segments.get(3)).contains(segments.get(5)));
        }
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a folder from the workspace structure.");
    }

    private String child(String parent, String name) {
        return io(() -> store.list(parent)).stream().filter(entry -> entry.folder() && entry.name().strip().equalsIgnoreCase(name))
                .map(FolderStore.Entry::id).findFirst().orElseGet(() -> io(() -> store.createFolder(parent, name)));
    }

    private void ensureChildren(String parent, List<String> names) {
        var existing = io(() -> store.list(parent)).stream().filter(FolderStore.Entry::folder)
                .map(entry -> entry.name().strip().toLowerCase(Locale.ROOT)).toList();
        for (String name : names) {
            if (!existing.contains(name.toLowerCase(Locale.ROOT))) io(() -> store.createFolder(parent, name));
        }
    }

    /** The chain from the root down to the item, or 404 when the item is outside the workspace folder. */
    private List<FolderStore.Item> within(String id, String root) {
        var chain = new ArrayList<FolderStore.Item>();
        String current = id;
        for (int depth = 0; depth < 20 && current != null; depth++) {
            var item = item(current);
            if (item == null) break;
            chain.add(item);
            if (item.id().equals(root)) {
                Collections.reverse(chain);
                return chain;
            }
            current = item.parents().isEmpty() ? null : item.parents().getFirst();
        }
        throw notFound();
    }

    private FolderStore.Item item(String id) {
        var cached = items.get(id);
        if (cached != null && cached.expires() > clock.millis()) return cached.item();
        var item = io(() -> store.item(id));
        if (items.size() > 5000) items.clear();
        if (item != null && item.folder()) items.put(id, new Cached(item, clock.millis() + CACHE_MILLIS));
        return item;
    }

    private <T> T locked(java.util.function.Supplier<T> work) {
        return transactions.execute(transaction -> {
            db.sql("SELECT pg_advisory_xact_lock(48231008)").query((row, index) -> true).single();
            return work.get();
        });
    }

    private interface Call<T> { T run() throws IOException; }

    private static <T> T io(Call<T> call) {
        try {
            return call.run();
        } catch (IOException error) {
            log.warn("Workspace folder request failed with {}.", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Google Drive is temporarily unavailable. Try again in a moment.");
        }
    }

    static String stripNumber(String name) {
        var match = NUMBERED.matcher(name.strip());
        return match.matches() ? match.group(2) : name;
    }

    static String normalize(String name) {
        return name.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    /** Exact matches, plus near spellings such as "Cornich" and "Corniche". */
    static boolean matches(String folder, String client) {
        if (folder.isEmpty() || client.isEmpty()) return false;
        if (folder.equals(client)) return true;
        return Math.min(folder.length(), client.length()) >= 4 && Math.abs(folder.length() - client.length()) <= 2
                && (folder.startsWith(client) || client.startsWith(folder));
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Folder or file not found in the workspace.");
    }
}
