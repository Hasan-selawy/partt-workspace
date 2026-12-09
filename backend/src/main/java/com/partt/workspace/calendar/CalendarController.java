package com.partt.workspace.calendar;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.accounts.AccountService.Account;
import com.partt.workspace.accounts.AccountService.Role;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/calendar")
public class CalendarController {
    private static final String SELECT = """
            SELECT e.id, e.title, e.kind, e.starts_at, e.ends_at, e.location, e.notes,
                   e.creator_id, a.name AS creator_name, e.version
            FROM calendar_events e JOIN accounts a ON a.id = e.creator_id
            """;
    public enum Kind { MEETING, EVENT, REMINDER, OTHER }
    record Event(long id, String title, Kind kind, LocalDateTime startsAt, LocalDateTime endsAt,
                 String location, String notes, long creatorId, String creatorName, long version) {}
    record Input(@NotBlank @Size(max = 160) String title, @NotNull Kind kind,
                 @NotNull LocalDateTime startsAt, @NotNull LocalDateTime endsAt,
                 @NotNull @Size(max = 250) String location, @NotNull @Size(max = 4000) String notes, Long version) {}

    private final JdbcClient db;
    private final AccountService accounts;

    CalendarController(JdbcClient db, AccountService accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    @GetMapping
    List<Event> month(@RequestParam LocalDate month) {
        LocalDate first = month.withDayOfMonth(1);
        return db.sql(SELECT + " WHERE e.starts_at < :end AND e.ends_at > :start ORDER BY e.starts_at, e.id")
                .param("start", first.atStartOfDay()).param("end", first.plusMonths(1).atStartOfDay())
                .query(Event.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Event create(@RequestBody @Valid Input input, Principal principal) {
        var account = accounts.account(principal.getName());
        long id = fields(db.sql("""
                INSERT INTO calendar_events (creator_id, title, kind, starts_at, ends_at, location, notes)
                VALUES (:actor, :title, :kind, :start, :end, :location, :notes) RETURNING id
                """).param("actor", account.id()), input).query(Long.class).single();
        return event(id, false);
    }

    @PutMapping("/{id}")
    @Transactional
    Event update(@PathVariable long id, @RequestBody @Valid Input input, Principal principal) {
        checkEditor(id, input.version(), accounts.account(principal.getName()));
        fields(db.sql("""
                UPDATE calendar_events SET title = :title, kind = :kind, starts_at = :start, ends_at = :end,
                       location = :location, notes = :notes, version = version + 1 WHERE id = :id
                """).param("id", id), input).update();
        return event(id, false);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void delete(@PathVariable long id, @RequestParam long version, Principal principal) {
        checkEditor(id, version, accounts.account(principal.getName()));
        db.sql("DELETE FROM calendar_events WHERE id = :id").param("id", id).update();
    }

    private Event event(long id, boolean lock) {
        return db.sql(SELECT + " WHERE e.id = :id" + (lock ? " FOR UPDATE OF e" : "")).param("id", id)
                .query(Event.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found."));
    }

    private void checkEditor(long id, Long version, Account account) {
        Event current = event(id, true);
        if (account.id() != current.creatorId() && account.role() != Role.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the organizer or an administrator can change this event.");
        }
        if (version == null || version != current.version()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This event changed. Reopen it to see the latest details.");
        }
    }

    private JdbcClient.StatementSpec fields(JdbcClient.StatementSpec query, Input input) {
        if (!input.endsAt().isAfter(input.startsAt())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The event must end after its start time.");
        }
        return query.param("title", input.title().strip()).param("kind", input.kind().name())
                .param("start", input.startsAt()).param("end", input.endsAt())
                .param("location", input.location().strip()).param("notes", input.notes().strip());
    }
}
