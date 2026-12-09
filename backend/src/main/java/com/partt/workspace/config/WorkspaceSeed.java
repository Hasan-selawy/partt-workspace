package com.partt.workspace.config;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.accounts.AccountService.Role;
import com.partt.workspace.tasks.TaskService;
import com.partt.workspace.tasks.TaskService.Input;
import com.partt.workspace.tasks.TaskService.Priority;
import com.partt.workspace.tasks.TaskService.Status;
import java.time.LocalDate;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class WorkspaceSeed implements ApplicationRunner {
    private final JdbcClient db;
    private final AccountService accounts;
    private final TaskService tasks;
    private final boolean demo;
    private final String adminEmail;
    private final String adminPassword;
    private final java.time.Clock clock;

    WorkspaceSeed(JdbcClient db, AccountService accounts, TaskService tasks, java.time.Clock clock,
                  @Value("${partt.demo}") boolean demo, @Value("${partt.admin-email}") String adminEmail,
                  @Value("${partt.admin-password}") String adminPassword) {
        this.db = db;
        this.clock = clock;
        this.accounts = accounts;
        this.tasks = tasks;
        this.demo = demo;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        db.sql("SELECT pg_advisory_xact_lock(48231004)").query((row, index) -> true).single();
        if (db.sql("SELECT EXISTS (SELECT 1 FROM accounts)").query(Boolean.class).single()) {
            return;
        }
        if (!demo) {
            if (!adminEmail.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+") || adminPassword.isBlank()) {
                throw new IllegalStateException("Set PARTT_ADMIN_EMAIL and PARTT_ADMIN_PASSWORD for the initial administrator.");
            }
            accounts.create("Workspace Admin", adminEmail, adminPassword, Role.ADMIN, 0);
            return;
        }

        var admin = accounts.create("Alex Morgan", "admin@partt.test", "partt-demo-workspace", Role.ADMIN, 0);
        accounts.create("Sam Haddad", "manager@partt.test", "partt-demo-workspace", Role.MANAGER, 4);
        long olivia = accounts.create("Olivia Chen", "olivia@partt.test", "partt-demo-workspace", Role.EMPLOYEE, 1).id();
        long marcus = accounts.create("Marcus Reed", "marcus@partt.test", "partt-demo-workspace", Role.EMPLOYEE, 2).id();
        long sara = accounts.create("Sara Malik", "sara@partt.test", "partt-demo-workspace", Role.EMPLOYEE, 3).id();
        long jules = accounts.create("Jules Rivera", "jules@partt.test", "partt-demo-workspace", Role.EMPLOYEE, 4).id();
        long daniel = accounts.create("Daniel Kim", "daniel@partt.test", "partt-demo-workspace", Role.EMPLOYEE, 5).id();

        long studio = client("Studio North", "Avery Quinn", "avery@studionorth.example", 0);
        long bloom = client("Bloom & Co.", "Pat Lee", "pat@bloom.example", 3);
        long apex = client("Apex Digital", "Taylor Singh", "taylor@apex.example", 2);
        long field = client("Fieldwork", "Jordan Ellis", "jordan@fieldwork.example", 4);
        long kin = client("Kinfolk Labs", "Jamie Park", "jamie@kinfolk.example", 1);
        LocalDate today = BusinessTime.today(clock);
        tasks.create(new Input("Publish November performance recap", "", "The monthly report is ready in the client folder.",
                bloom, today.minusDays(5), Priority.LOW, Status.DONE, Set.of(olivia, sara)), admin);
        tasks.create(new Input("Share homepage wireframes", "", "Include the responsive layout and navigation options.",
                studio, today.plusDays(6), Priority.NORMAL, Status.TODO, Set.of(olivia, jules)), admin);
        tasks.create(new Input("Prepare onboarding checklist", "", "Include access and the kickoff call.",
                kin, today.plusDays(4), Priority.LOW, Status.TODO, Set.of(daniel)), admin);
        tasks.create(new Input("QA the launch landing page", "", "Check mobile breakpoints and submission confirmation.",
                field, today.plusDays(3), Priority.HIGH, Status.IN_PROGRESS, Set.of(marcus, sara)), admin);
        tasks.create(new Input("Draft January content calendar", "", "Share channel ideas and the first two weeks of posts.",
                apex, today.plusDays(2), Priority.NORMAL, Status.TODO, Set.of(jules)), admin);
        tasks.create(new Input("Send revised campaign proposal", "", "Update the timeline and confirm the revised estimate.",
                bloom, today.plusDays(1), Priority.HIGH, Status.TO_DISCUSS, Set.of(sara)), admin);
        tasks.create(new Input("Outline spring campaign concepts", "", "Collect directions for the next creative review.",
                kin, null, Priority.NORMAL, Status.TODO, Set.of()), admin);
        tasks.create(new Input("Approve social templates", "", "Waiting for feedback on the final social set.",
                bloom, today, Priority.URGENT, Status.WAITING, Set.of(olivia, daniel)), admin);
        tasks.create(new Input("Finalize brand guidelines", "", "Review typography and color guidelines before client handoff.",
                studio, today.minusDays(2), Priority.URGENT, Status.IN_PROGRESS, Set.of(olivia, marcus)), admin);
    }

    private long client(String name, String contact, String email, int color) {
        return db.sql("""
                INSERT INTO clients (name, contact, email, color) VALUES (:name, :contact, :email, :color)
                RETURNING id
                """).param("name", name).param("contact", contact).param("email", email).param("color", color)
                .query(Long.class).single();
    }
}
