package com.partt.workspace.accounts;

import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccountService implements UserDetailsService {
    public static final String FIELDS = "id, name, email, role, color, active, edit_deadlines, edit_priorities, edit_notes, view_all";
    private final JdbcClient db;
    private final PasswordEncoder passwords;

    public AccountService(JdbcClient db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
    }

    public enum Role { ADMIN, MANAGER, EMPLOYEE }
    public record Account(long id, String name, String email, Role role, int color, boolean active, boolean editDeadlines, boolean editPriorities,
                          boolean editNotes, boolean viewAll) {
        public boolean managesTasks() { return role != Role.EMPLOYEE; }
        /** Reads every task and client. Changing a task still needs an assignment or a management role. */
        public boolean seesAll() { return managesTasks() || viewAll; }
    }
    public record NewEmployee(@NotBlank @Size(max = 100) String name,
                              @NotBlank @Email @Size(max = 254) String email,
                              @NotBlank @Size(min = 12, max = 72) String password, @NotNull Role role, boolean editDeadlines, boolean editPriorities, boolean editNotes,
                              boolean viewAll) {}
    public record EditEmployee(@NotBlank @Size(max = 100) String name,
                               @NotBlank @Email @Size(max = 254) String email, @NotNull Role role, @NotNull Boolean active, Boolean editDeadlines, Boolean editPriorities, Boolean editNotes,
                               Boolean viewAll) {}
    private record Credentials(String email, String passwordHash, Role role, boolean active, int sessionVersion) {}

    public static final class SessionUser extends User {
        private final int version;
        SessionUser(Credentials row) {
            super(row.email(), row.passwordHash(), row.active(), true, true, true,
                    AuthorityUtils.createAuthorityList("ROLE_" + row.role()));
            version = row.sessionVersion();
        }
    }

    @Override
    public SessionUser loadUserByUsername(String email) {
        return new SessionUser(credentials(normalize(email)));
    }

    public boolean sessionValid(SessionUser user) {
        return db.sql("SELECT session_version FROM accounts WHERE email = :email AND active")
                .param("email", user.getUsername()).query(Integer.class).optional()
                .filter(version -> version == user.version).isPresent();
    }

    public Account account(String email) {
        return db.sql("SELECT " + FIELDS + " FROM accounts WHERE email = :email")
                .param("email", email).query(Account.class).single();
    }

    public List<Account> team(boolean management) {
        return db.sql("SELECT " + FIELDS + " FROM accounts WHERE :admin OR (active AND role IN ('EMPLOYEE', 'MANAGER')) ORDER BY name, id")
                .param("admin", management).query(Account.class).list();
    }

    public Account createEmployee(NewEmployee employee) {
        return insert(employee.name(), employee.email(), employee.password(), employee.role(), employee.editDeadlines(),
                employee.editPriorities(), employee.editNotes(), employee.viewAll(),
                Math.floorMod(employee.email().hashCode(), 6));
    }

    public Account create(String name, String email, String password, Role role, int color) {
        return insert(name, email, password, role, false, false, false, false, color);
    }

    private Account insert(String name, String email, String password, Role role, boolean deadlines,
                           boolean priorities, boolean notes, boolean viewAll, int color) {
        return db.sql("""
                INSERT INTO accounts (name, email, password_hash, role, color, edit_deadlines, edit_priorities, edit_notes, view_all)
                VALUES (:name, :email, :password, :role, :color, :deadlines, :priorities, :notes, :viewAll)
                RETURNING
                """ + FIELDS).param("name", name.strip()).param("email", normalize(email))
                .param("password", encode(password)).param("role", role.name()).param("color", color)
                .param("deadlines", role == Role.EMPLOYEE && deadlines).param("priorities", role == Role.EMPLOYEE && priorities)
                .param("notes", role == Role.EMPLOYEE && notes).param("viewAll", role == Role.EMPLOYEE && viewAll)
                .query(Account.class).single();
    }

    @Transactional
    public Account update(long id, EditEmployee input, String actorEmail) {
        db.sql("SELECT pg_advisory_xact_lock(48231008)").query((row, index) -> true).single();
        var actor = account(actorEmail);
        if (!actor.active() || actor.role() != Role.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access is required.");
        }
        if (actor.id() == id && (!input.active() || input.role() != Role.ADMIN)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Keep your own administrator role active.");
        }
        return db.sql("""
                UPDATE accounts SET name = :name, email = :email, role = :role, active = :active,
                    edit_deadlines = (:role = 'EMPLOYEE' AND coalesce(:deadlines, edit_deadlines)),
                    edit_priorities = (:role = 'EMPLOYEE' AND coalesce(:priorities, edit_priorities)),
                    edit_notes = (:role = 'EMPLOYEE' AND coalesce(:notes, edit_notes)),
                    view_all = (:role = 'EMPLOYEE' AND coalesce(:viewAll, view_all)),
                    session_version = session_version + CASE WHEN email <> :email OR role <> :role OR active <> :active THEN 1 ELSE 0 END
                WHERE id = :id RETURNING
                """ + FIELDS).param("id", id).param("name", input.name().strip()).param("email", normalize(input.email()))
                .param("role", input.role().name()).param("active", input.active())
                .param("deadlines", input.editDeadlines()).param("priorities", input.editPriorities()).param("notes", input.editNotes())
                .param("viewAll", input.viewAll())
                .query(Account.class).optional().orElseThrow(AccountService::notFound);
    }

    @Transactional
    public void changePassword(String email, String current, String replacement) {
        var row = db.sql("""
                SELECT email, password_hash, role, active, session_version FROM accounts WHERE email = :email FOR UPDATE
                """).param("email", email).query(Credentials.class).single();
        if (current.getBytes(StandardCharsets.UTF_8).length > 72 || !passwords.matches(current, row.passwordHash())) {
            throw new BadCredentialsException("The current password is incorrect.");
        }
        reset(account(email).id(), replacement);
    }

    public void reset(long id, String password) {
        if (db.sql("""
                UPDATE accounts SET password_hash = :password, session_version = session_version + 1 WHERE id = :id
                """).param("password", encode(password)).param("id", id).update() == 0) {
            throw notFound();
        }
    }

    private Credentials credentials(String email) {
        return db.sql("SELECT email, password_hash, role, active, session_version FROM accounts WHERE email = :email")
                .param("email", email).query(Credentials.class).optional()
                .orElseThrow(() -> new UsernameNotFoundException("Account not found"));
    }

    private String encode(String password) {
        if (password.length() < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a password from 12 characters to 72 UTF-8 bytes.");
        }
        return passwords.encode(password);
    }

    private String normalize(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found.");
    }
}
