package com.partt.workspace.tasks;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.config.BusinessTime;
import java.security.Principal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/dashboard")
class DashboardController {
    private final JdbcClient db;
    private final AccountService accounts;
    private final Clock clock;

    DashboardController(JdbcClient db, AccountService accounts, Clock clock) {
        this.db = db;
        this.accounts = accounts;
        this.clock = clock;
    }

    record Counts(long total, long open, long completed, long overdue, long today, long tomorrow,
                  long upcoming, long urgent, long noDeadline, long unassigned) {}
    record Progress(long id, String name, long total, long completed) {}
    record Dashboard(LocalDate businessDate, Counts counts, List<Progress> workload, List<Progress> clients) {}

    @GetMapping
    Dashboard metrics(Principal actor) {
        var account = accounts.account(actor.getName());
        var today = BusinessTime.today(clock);
        Counts counts = db.sql("""
                SELECT count(*) AS total,
                       count(*) FILTER (WHERE status <> 'DONE') AS open,
                       count(*) FILTER (WHERE status = 'DONE') AS completed,
                       count(*) FILTER (WHERE status <> 'DONE' AND deadline < :today) AS overdue,
                       count(*) FILTER (WHERE status <> 'DONE' AND deadline = :today) AS today,
                       count(*) FILTER (WHERE status <> 'DONE' AND deadline = :tomorrow) AS tomorrow,
                       count(*) FILTER (WHERE status <> 'DONE' AND deadline BETWEEN :today AND :end) AS upcoming,
                       count(*) FILTER (WHERE status <> 'DONE' AND priority = 'URGENT') AS urgent,
                       count(*) FILTER (WHERE status <> 'DONE' AND deadline IS NULL) AS no_deadline,
                       count(*) FILTER (WHERE status <> 'DONE' AND NOT EXISTS
                           (SELECT 1 FROM assignments a WHERE a.task_id = t.id)) AS unassigned
                FROM tasks t WHERE :manager OR EXISTS
                    (SELECT 1 FROM assignments a WHERE a.task_id = t.id AND a.account_id = :actor)
                """).param("today", today).param("tomorrow", today.plusDays(1)).param("end", today.plusDays(7))
                .param("manager", account.managesTasks()).param("actor", account.id()).query(Counts.class).single();
        if (!account.managesTasks()) return new Dashboard(today, counts, List.of(), List.of());
        List<Progress> team = db.sql("""
                SELECT u.id, u.name, count(t.id) AS total, count(t.id) FILTER (WHERE t.status = 'DONE') AS completed
                FROM accounts u LEFT JOIN assignments a ON a.account_id = u.id LEFT JOIN tasks t ON t.id = a.task_id
                WHERE u.active AND u.role IN ('EMPLOYEE', 'MANAGER') GROUP BY u.id ORDER BY u.name
                """).query(Progress.class).list();
        List<Progress> clients = db.sql("""
                SELECT c.id, c.name, count(t.id) AS total, count(t.id) FILTER (WHERE t.status = 'DONE') AS completed
                FROM clients c LEFT JOIN tasks t ON t.client_id = c.id GROUP BY c.id ORDER BY c.name
                """).query(Progress.class).list();
        return new Dashboard(today, counts, team, clients);
    }
}
