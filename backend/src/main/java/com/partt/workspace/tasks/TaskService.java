package com.partt.workspace.tasks;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.partt.workspace.accounts.AccountService.Account;
import jakarta.validation.constraints.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TaskService {
    private static final String VISIBLE = """
            (:admin OR EXISTS (SELECT 1 FROM assignments mine
                               WHERE mine.task_id = t.id AND mine.account_id = :account))
            """;
    private static final String TASK_FIELDS = """
            SELECT t.*, creator.name AS creator_name, c.name AS client_name, c.color AS client_color,
                   COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'color', a.color)
                                             ORDER BY a.name, a.id)
                             FROM assignments x JOIN accounts a ON x.account_id = a.id WHERE x.task_id = t.id), '[]')
                   AS assignees
            FROM tasks t JOIN accounts creator ON creator.id = t.created_by LEFT JOIN clients c ON t.client_id = c.id
            WHERE
            """;
    private final JdbcClient db;
    private final ObjectMapper json;

    public TaskService(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    public enum Priority { URGENT, HIGH, NORMAL, LOW }
    public enum Status { TODO, IN_PROGRESS, TO_DISCUSS, WAITING, DONE }

    public record Person(long id, String name, int color) {}
    public record Task(long id, String title, String description, String notes, Long clientId, String clientName, Integer clientColor,
                       LocalDate deadline, Priority priority, Status status, List<Person> assignees,
                       long createdBy, String creatorName, OffsetDateTime createdAt, OffsetDateTime updatedAt,
                       OffsetDateTime completedAt) {}
    public record Activity(long id, String event, String detail, String actor, OffsetDateTime occurredAt) {}
    public record Input(@NotBlank @Size(max = 160) String title, @NotNull @Size(max = 8000) String description, @NotNull @Size(max = 4000) String notes,
                        @Positive Long clientId, LocalDate deadline, @NotNull Priority priority,
                        @NotNull Status status, @NotNull Set<@NotNull @Positive Long> assigneeIds) {}

    public List<Task> list(Account account) {
        return visible(db.sql(TASK_FIELDS + VISIBLE + " ORDER BY t.id DESC"), account)
                .query(this::mapTask).list();
    }

    public Task get(long id, Account account) {
        return visible(db.sql(TASK_FIELDS + VISIBLE + " AND t.id = :id"), account)
                .param("id", id).query(this::mapTask).optional().orElseThrow(TaskService::notFound);
    }

    /** The account may read the task: it manages tasks, sees everything, or is assigned. */
    public void requireVisible(long id, Account account, boolean lock) {
        check(id, account, lock, account.seesAll());
    }

    /** The account may change the task: it manages tasks or is assigned. Seeing everything is not enough. */
    public void requireAssigned(long id, Account account, boolean lock) {
        requireVisible(id, account, lock);
        if (!account.managesTasks() && !assigned(id, account)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only people assigned to this task can change it.");
        }
    }

    private boolean assigned(long id, Account account) {
        return db.sql("SELECT 1 FROM assignments WHERE task_id = :id AND account_id = :account")
                .param("id", id).param("account", account.id()).query(Integer.class).optional().isPresent();
    }

    private void check(long id, Account account, boolean lock, boolean all) {
        // Lock the task before checking assignments so a concurrent reassignment is observed.
        if (lock && db.sql("SELECT id FROM tasks WHERE id = :id FOR UPDATE")
                .param("id", id).query(Long.class).optional().isEmpty()) {
            throw notFound();
        }
        if (db.sql("SELECT t.id FROM tasks t WHERE t.id = :id AND " + VISIBLE).param("admin", all).param("account", account.id())
                .param("id", id).query(Long.class).optional().isEmpty()) {
            throw notFound();
        }
    }

    @Transactional
    public Task create(Input input, Account account) {
        validateReferences(input);
        long id = fields(db.sql("""
                INSERT INTO tasks (title, description, notes, client_id, deadline, priority, status, created_by, completed_at)
                VALUES (:title, :description, :notes, :client, :deadline, :priority, :status, :actor,
                        CASE WHEN :status = 'DONE' THEN now() END)
                RETURNING id
                """).param("actor", account.id()), input).query(Long.class).single();
        assign(id, input.assigneeIds());
        activity(id, account, "CREATED", input.title());
        return get(id, account);
    }

    @Transactional
    public Task update(long id, Input input, Account account) {
        requireAssigned(id, account, true);
        Task before = get(id, account);
        validateReferences(input, before);
        fields(db.sql("""
                UPDATE tasks SET title = :title, description = :description, notes = :notes, client_id = :client, deadline = :deadline,
                                 priority = :priority, status = :status, updated_at = now(),
                                 completed_at = CASE WHEN :status = 'DONE' THEN COALESCE(completed_at, now()) END
                WHERE id = :id
                """).param("id", id), input).update();
        db.sql("DELETE FROM assignments WHERE task_id = :id").param("id", id).update();
        assign(id, input.assigneeIds());
        Task updated = get(id, account);
        activity(id, account, "UPDATED", input.title());
        if (!before.assignees().equals(updated.assignees())) {
            activity(id, account, "REASSIGNED", String.join(", ", updated.assignees().stream().map(Person::name).toList()));
        }
        if (!java.util.Objects.equals(before.deadline(), updated.deadline())) {
            activity(id, account, "DEADLINE_CHANGED", String.valueOf(before.deadline()) + " → " + updated.deadline());
        }
        if (before.status() != updated.status()) activity(id, account, "STATUS_CHANGED", updated.status().name());
        return updated;
    }

    public record Changes(Status status, boolean changeDeadline, LocalDate deadline, Priority priority,
                          @Size(max = 4000) String notes) {}

    @Transactional
    public Task changeAssignedTask(long id, Changes changes, Account account) {
        requireVisible(id, account, true);
        // Serialize delegated writes with revocation and deactivation of the acting account.
        var actor = db.sql("SELECT " + com.partt.workspace.accounts.AccountService.FIELDS + " FROM accounts WHERE id = :id AND active FOR SHARE")
                .param("id", account.id()).query(Account.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        requireVisible(id, actor, false);
        boolean deadline = changes.changeDeadline() || changes.deadline() != null;
        boolean notesOnly = changes.status() == null && !deadline && changes.priority() == null && changes.notes() != null;
        // Someone who sees every task may edit notes on any of them with the notes right; everything else needs an assignment.
        if (!(notesOnly && actor.viewAll() && actor.editNotes())) requireAssigned(id, actor, false);
        if (!actor.managesTasks() && ((deadline && !actor.editDeadlines())
                || (changes.priority() != null && !actor.editPriorities()) || (changes.notes() != null && !actor.editNotes()))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account does not have permission to change that task field.");
        }
        Task before = get(id, actor);
        if (deadline && !java.util.Objects.equals(before.deadline(), changes.deadline())) {
            db.sql("UPDATE tasks SET deadline = :value, updated_at = now() WHERE id = :id")
                    .param("value", changes.deadline()).param("id", id).update();
            activity(id, actor, "DEADLINE_CHANGED", before.deadline() + " → " + changes.deadline());
        }
        if (changes.priority() != null && changes.priority() != before.priority()) {
            db.sql("UPDATE tasks SET priority = :value, updated_at = now() WHERE id = :id")
                    .param("value", changes.priority().name()).param("id", id).update();
            activity(id, actor, "PRIORITY_CHANGED", changes.priority().name());
        }
        if (changes.notes() != null && !changes.notes().equals(before.notes())) {
            db.sql("UPDATE tasks SET notes = :value, updated_at = now() WHERE id = :id")
                    .param("value", changes.notes()).param("id", id).update();
            activity(id, actor, "NOTES_CHANGED", "");
        }
        return changes.status() == null ? get(id, actor) : updateStatus(id, changes.status(), actor);
    }

    @Transactional
    public Task updateStatus(long id, Status status, Account account) {
        requireAssigned(id, account, true);
        if (get(id, account).status() == status) return get(id, account);
        db.sql("""
                UPDATE tasks SET status = :status, updated_at = now(),
                    completed_at = CASE WHEN :status = 'DONE' THEN COALESCE(completed_at, now()) END WHERE id = :id
                """)
                .param("status", status.name()).param("id", id).update();
        activity(id, account, "STATUS_CHANGED", status.name());
        return get(id, account);
    }

    @Transactional
    public void delete(long id, Account account) {
        requireAssigned(id, account, true);
        // Files filed into a client folder belong to the client's records, so they stay and lose only the task link.
        db.sql("UPDATE attachments SET task_id = NULL WHERE task_id = :id AND folder_id IS NOT NULL").param("id", id).update();
        db.sql("""
                INSERT INTO storage_deletions (provider, storage_key)
                SELECT provider, storage_key FROM attachments WHERE task_id = :id
                UNION SELECT provider, storage_key FROM file_uploads WHERE task_id = :id AND attachment_id IS NULL
                ON CONFLICT DO NOTHING
                """).param("id", id).update();
        activity(id, account, "DELETED", get(id, account).title());
        db.sql("DELETE FROM tasks WHERE id = :id").param("id", id).update();
    }

    public List<Activity> history(long id, Account account) {
        requireVisible(id, account, false);
        return db.sql("""
                SELECT h.id, h.event, h.detail, a.name AS actor, h.occurred_at
                FROM task_activity h JOIN accounts a ON a.id = h.actor_id JOIN tasks t ON t.id = h.task_id
                WHERE h.task_id = :id AND
                """ + VISIBLE + " ORDER BY h.id DESC").param("id", id)
                .param("admin", account.seesAll()).param("account", account.id()).query(Activity.class).list();
    }

    public void activity(long id, Account account, String event, String detail) {
        db.sql("""
                INSERT INTO task_activity (task_id, subject_id, actor_id, event, detail)
                VALUES (:id, :id, :actor, :event, :detail)
                """).param("id", id).param("actor", account.id()).param("event", event).param("detail", detail).update();
    }

    private void validateReferences(Input input) {
        validateReferences(input, null);
    }

    private void validateReferences(Input input, Task before) {
        if (input.clientId() != null && (before == null || !input.clientId().equals(before.clientId()))
                && db.sql("SELECT id FROM clients WHERE id = :id AND NOT archived FOR SHARE")
                    .param("id", input.clientId()).query(Long.class).optional().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select an active client.");
        }
        var newAssignees = new java.util.HashSet<>(input.assigneeIds());
        if (before != null) before.assignees().forEach(person -> newAssignees.remove(person.id()));
        if (!newAssignees.isEmpty() && db.sql("""
                SELECT id FROM accounts WHERE id IN (:ids) AND role IN ('EMPLOYEE', 'MANAGER') AND active FOR SHARE
                """).param("ids", newAssignees).query(Long.class).list().size() != newAssignees.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select active employees or managers as new assignees.");
        }
    }

    private void assign(long taskId, Set<Long> ids) {
        for (long accountId : ids) {
            db.sql("INSERT INTO assignments (task_id, account_id) VALUES (:task, :account)")
                    .param("task", taskId).param("account", accountId).update();
        }
    }

    private JdbcClient.StatementSpec fields(JdbcClient.StatementSpec statement, Input input) {
        return statement.param("title", input.title().strip()).param("description", input.description()).param("notes", input.notes())
                .param("client", input.clientId()).param("deadline", input.deadline())
                .param("priority", input.priority().name()).param("status", input.status().name());
    }

    private JdbcClient.StatementSpec visible(JdbcClient.StatementSpec statement, Account account) {
        return statement.param("admin", account.seesAll()).param("account", account.id());
    }

    private Task mapTask(ResultSet row, int index) throws SQLException {
        try {
            return new Task(row.getLong("id"), row.getString("title"), row.getString("description"), row.getString("notes"),
                    row.getObject("client_id", Long.class), row.getString("client_name"),
                    row.getObject("client_color", Integer.class), row.getObject("deadline", LocalDate.class),
                    Priority.valueOf(row.getString("priority")), Status.valueOf(row.getString("status")),
                    json.readValue(row.getString("assignees"), new TypeReference<List<Person>>() {}),
                    row.getLong("created_by"), row.getString("creator_name"), row.getObject("created_at", OffsetDateTime.class),
                    row.getObject("updated_at", OffsetDateTime.class), row.getObject("completed_at", OffsetDateTime.class));
        } catch (JsonProcessingException error) {
            throw new SQLException("Could not read task assignees", error);
        }
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Task not found.");
    }
}
