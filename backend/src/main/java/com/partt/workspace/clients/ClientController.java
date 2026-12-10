package com.partt.workspace.clients;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/clients")
@PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
public class ClientController {
    private final JdbcClient db;
    private final com.partt.workspace.accounts.AccountService accounts;

    ClientController(JdbcClient db, com.partt.workspace.accounts.AccountService accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    record Client(long id, String name, String contact, String email, String notes, int color, boolean archived) {}
    record Input(@NotBlank @Size(max = 120) String name, @NotNull @Size(max = 120) String contact,
                 @NotNull @Email @Size(max = 254) String email, @NotNull @Size(max = 4000) String notes,
                 @Min(0) @Max(5) int color) {}

    @GetMapping
    @PreAuthorize("isAuthenticated()")
    List<Client> list(java.security.Principal actor) {
        if (!accounts.account(actor.getName()).seesAll()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Your account can only see the clients of its own tasks.");
        }
        return db.sql("SELECT id, name, contact, email, notes, color, archived FROM clients ORDER BY name, id")
                .query(Client.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Client create(@Valid @RequestBody Input input) {
        return fields(db.sql("""
                INSERT INTO clients (name, contact, email, notes, color)
                VALUES (:name, :contact, :email, :notes, :color)
                RETURNING id, name, contact, email, notes, color, archived
                """), input).query(Client.class).single();
    }

    @PutMapping("/{id}")
    Client update(@PathVariable long id, @Valid @RequestBody Input input) {
        return fields(db.sql("""
                UPDATE clients SET name = :name, contact = :contact, email = :email, notes = :notes, color = :color
                WHERE id = :id RETURNING id, name, contact, email, notes, color, archived
                """).param("id", id), input).query(Client.class).optional()
                .orElseThrow(ClientController::notFound);
    }

    record Archive(boolean archived) {}
    record ClientFile(long id, long taskId, String name, long sizeBytes, String mimeType) {}

    @GetMapping("/{id}/attachments")
    List<ClientFile> attachments(@PathVariable long id) {
        return db.sql("""
                SELECT a.id, a.task_id, a.name, a.size_bytes, a.mime_type
                FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE t.client_id = :id ORDER BY a.id DESC
                """).param("id", id).query(ClientFile.class).list();
    }

    @PatchMapping("/{id}/archive")
    Client archive(@PathVariable long id, @RequestBody Archive value) {
        return db.sql("""
                UPDATE clients SET archived = :archived WHERE id = :id
                RETURNING id, name, contact, email, notes, color, archived
                """).param("id", id).param("archived", value.archived())
                .query(Client.class).optional().orElseThrow(ClientController::notFound);
    }

    private JdbcClient.StatementSpec fields(JdbcClient.StatementSpec statement, Input input) {
        return statement.param("name", input.name().strip()).param("contact", input.contact().strip())
                .param("email", input.email().strip()).param("notes", input.notes()).param("color", input.color());
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Client not found.");
    }
}
