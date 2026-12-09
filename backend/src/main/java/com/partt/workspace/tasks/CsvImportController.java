package com.partt.workspace.tasks;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.accounts.AccountService.Account;
import com.partt.workspace.accounts.AccountService.Role;
import com.partt.workspace.tasks.TaskService.Input;
import com.partt.workspace.tasks.TaskService.Priority;
import com.partt.workspace.tasks.TaskService.Status;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PushbackReader;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.*;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVRecord;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/tasks/import")
@PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
class CsvImportController {
    private static final CSVFormat FORMAT = CSVFormat.DEFAULT.builder().setHeader().setSkipHeaderRecord(true)
            .setIgnoreHeaderCase(true).setTrim(true).setIgnoreEmptyLines(true).get();
    private static final Set<String> COLUMNS = Set.of("deadline", "project", "task", "owner", "status", "notes", "days left");
    private static final Set<String> TEAM_ALIASES = Set.of("team", "entire team", "all", "all team", "all employees", "everyone");
    private static final Set<String> UNASSIGNED = Set.of("", "unassigned", "none", "—", "-");
    private static final DateTimeFormatter US_DATE = DateTimeFormatter.ofPattern("M/d/uuuu").withResolverStyle(ResolverStyle.STRICT);

    private final JdbcClient db;
    private final AccountService accounts;
    private final TaskService tasks;

    CsvImportController(JdbcClient db, AccountService accounts, TaskService tasks) {
        this.db = db;
        this.accounts = accounts;
        this.tasks = tasks;
    }

    record ClientName(long id, String name) {}
    record Row(long row, String client, String title, String owners, LocalDate deadline, String problem) {}
    record Report(List<Row> rows, int imported) {}
    record Parsed(String title, String project, String owners, LocalDate deadline, Status status, String notes) {}
    record Duplicate(String title, Long client, LocalDate deadline) {}

    @PostMapping
    @Transactional
    Report upload(@RequestParam MultipartFile file, @RequestParam(defaultValue = "false") boolean commit, Principal principal) {
        if (file.isEmpty() || file.getSize() > 2 * 1024 * 1024) {
            throw badRequest("Select a nonempty CSV file no larger than 2 MB.");
        }
        if (commit) db.sql("SELECT pg_advisory_xact_lock(48231007)").query((row, index) -> true).single();
        var actor = accounts.account(principal.getName());
        var employees = accounts.team(false);
        Map<String, Long> clientIds = new HashMap<>();
        db.sql("SELECT id, name FROM clients WHERE NOT archived").query(ClientName.class).list()
                .forEach(client -> clientIds.put(normalize(client.name()), client.id()));
        List<Row> result = new ArrayList<>();
        Set<Duplicate> seen = new HashSet<>();
        int imported = 0;
        try (var csv = new PushbackReader(new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            int marker = csv.read();
            if (marker != -1 && marker != '\ufeff') csv.unread(marker);
            try (var records = FORMAT.parse(csv)) {
                Set<String> columns = new HashSet<>(records.getHeaderNames().stream().map(CsvImportController::normalize).toList());
                if (!columns.containsAll(COLUMNS)) throw badRequest("CSV needs Deadline, Project, Task, Owner, Status, Notes, and Days left columns.");
                if (columns.size() != records.getHeaderNames().size()) throw badRequest("Column names must be unique.");
                for (var record : records) {
                    if (result.size() >= 1000) throw badRequest("Import up to 1,000 rows per CSV.");
                    long number = record.getRecordNumber() + 1;
                    LocalDate deadline = null;
                    try {
                        var parsed = parse(record);
                        deadline = parsed.deadline();
                        Long client = clientIds.get(normalize(parsed.project()));
                        if (client == null && !parsed.project().isBlank()) throw new IllegalArgumentException("Project does not match an active client.");
                        var owners = assignees(parsed.owners(), employees);
                        var key = new Duplicate(normalize(parsed.title()), client, deadline);
                        if (!seen.add(key) || duplicate(key)) throw new IllegalArgumentException("Duplicate title, client, and deadline.");
                        if (commit) {
                            tasks.create(new Input(parsed.title(), "", parsed.notes(), client, deadline, Priority.NORMAL, parsed.status(), owners), actor);
                            imported++;
                        }
                        result.add(new Row(number, parsed.project(), parsed.title(), parsed.owners(), deadline, null));
                    } catch (IllegalArgumentException error) {
                        result.add(new Row(number, field(record, "Project"), field(record, "Task"), field(record, "Owner"), deadline, error.getMessage()));
                    }
                }
            }
        } catch (IOException | java.io.UncheckedIOException | IllegalArgumentException error) {
            throw badRequest("The file could not be read as a valid UTF-8 CSV.");
        }
        return new Report(result, imported);
    }

    private static Parsed parse(CSVRecord record) {
        if (!record.isConsistent()) throw new IllegalArgumentException("The number of fields does not match the header.");
        String title = record.get("Task");
        if (title.isBlank() || title.length() > 160) throw new IllegalArgumentException("Enter a task title with 1–160 characters.");
        String notes = record.get("Notes");
        if (notes.length() > 4000) throw new IllegalArgumentException("Notes may contain up to 4,000 characters.");
        return new Parsed(title, record.get("Project"), record.get("Owner"), deadline(record.get("Deadline")),
                status(record.get("Status")), notes);
    }

    private static String field(CSVRecord record, String column) {
        return record.isSet(column) ? record.get(column) : "";
    }

    static LocalDate deadline(String value) {
        if (UNASSIGNED.contains(normalize(value))) return null;
        try {
            return value.contains("/") ? LocalDate.parse(value, US_DATE) : LocalDate.parse(value);
        } catch (DateTimeParseException error) {
            throw new IllegalArgumentException("Use YYYY-MM-DD or M/D/YYYY for Deadline.");
        }
    }

    static Status status(String value) {
        return switch (normalize(value).replace('_', ' ')) {
            case "", "to do", "todo", "not started", "pending" -> Status.TODO;
            case "in progress", "doing" -> Status.IN_PROGRESS;
            case "to discuss", "in review", "discussion" -> Status.TO_DISCUSS;
            case "waiting", "on hold", "blocked" -> Status.WAITING;
            case "done", "completed", "complete" -> Status.DONE;
            default -> throw new IllegalArgumentException("Status is not recognized.");
        };
    }

    static Set<Long> assignees(String owners, List<Account> employees) {
        if (UNASSIGNED.contains(normalize(owners))) return Set.of();
        Set<Long> ids = new LinkedHashSet<>();
        for (String owner : owners.split("\\+", -1)) {
            String name = normalize(owner);
            if (TEAM_ALIASES.contains(name)) {
                employees.stream().filter(person -> person.active() && person.role() == Role.EMPLOYEE).map(Account::id).forEach(ids::add);
                continue;
            }
            var matches = employees.stream()
                    .filter(person -> person.active() && person.role() == Role.EMPLOYEE)
                    .filter(person -> normalize(person.name()).equals(name) || normalize(person.email()).equals(name)).toList();
            if (matches.size() != 1) throw new IllegalArgumentException("Each owner must match one active employee by name or email.");
            ids.add(matches.getFirst().id());
        }
        return ids;
    }

    private boolean duplicate(Duplicate row) {
        return db.sql("""
                SELECT EXISTS (SELECT 1 FROM tasks WHERE lower(title) = :title
                               AND client_id IS NOT DISTINCT FROM CAST(:client AS bigint)
                               AND deadline IS NOT DISTINCT FROM CAST(:deadline AS date))
                """).param("title", row.title()).param("client", row.client()).param("deadline", row.deadline()).query(Boolean.class).single();
    }

    private static String normalize(String value) { return value.strip().toLowerCase(Locale.ROOT); }

    private static ResponseStatusException badRequest(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
