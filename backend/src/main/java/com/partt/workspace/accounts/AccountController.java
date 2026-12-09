package com.partt.workspace.accounts;

import com.partt.workspace.accounts.AccountService.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class AccountController {
    private final AccountService accounts;
    private final boolean demo;

    AccountController(AccountService accounts, @Value("${partt.demo}") boolean demo) {
        this.accounts = accounts;
        this.demo = demo;
    }

    record Session(Account user, String csrf, boolean demo) {}
    record PasswordChange(@NotBlank @Size(max = 72) String currentPassword,
                          @NotBlank @Size(min = 12, max = 72) String password) {}
    record Reset(@NotBlank @Size(min = 12, max = 72) String password) {}

    @GetMapping("/session")
    Session session(Principal principal, CsrfToken token) {
        return new Session(principal == null ? null : accounts.account(principal.getName()), token.getToken(), demo);
    }

    @GetMapping("/employees")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    List<Account> employees(Principal actor) {
        return accounts.team(accounts.account(actor.getName()).role() == Role.ADMIN);
    }

    @PostMapping("/employees")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN')")
    Account create(@Valid @RequestBody NewEmployee employee) {
        return accounts.createEmployee(employee);
    }

    @PutMapping("/employees/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    Account edit(@PathVariable long id, @Valid @RequestBody EditEmployee employee, Principal actor) {
        return accounts.update(id, employee, actor.getName());
    }

    @PostMapping("/employees/{id}/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('ADMIN')")
    void reset(@PathVariable long id, @Valid @RequestBody Reset input) {
        accounts.reset(id, input.password());
    }

    @PostMapping("/profile/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void password(@Valid @RequestBody PasswordChange input, Principal actor, HttpServletRequest request) throws Exception {
        try {
            accounts.changePassword(actor.getName(), input.currentPassword(), input.password());
        } catch (BadCredentialsException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, error.getMessage());
        }
        request.logout();
    }
}
