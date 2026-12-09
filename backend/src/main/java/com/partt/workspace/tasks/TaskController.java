package com.partt.workspace.tasks;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.tasks.TaskService.Input;
import com.partt.workspace.tasks.TaskService.Status;
import com.partt.workspace.tasks.TaskService.Task;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.security.Principal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/tasks")
public class TaskController {
    private final TaskService tasks;
    private final AccountService accounts;

    TaskController(TaskService tasks, AccountService accounts) {
        this.tasks = tasks;
        this.accounts = accounts;
    }

    record StatusChange(@NotNull Status status) {}

    @GetMapping
    List<Task> list(Principal actor) {
        return tasks.list(accounts.account(actor.getName()));
    }

    @GetMapping("/{id}")
    Task get(@PathVariable long id, Principal actor) {
        return tasks.get(id, accounts.account(actor.getName()));
    }


    @GetMapping("/{id}/activity")
    List<TaskService.Activity> history(@PathVariable long id, Principal actor) {
        return tasks.history(id, accounts.account(actor.getName()));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    Task create(@Valid @RequestBody Input input, Principal actor) {
        return tasks.create(input, accounts.account(actor.getName()));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    Task update(@PathVariable long id, @Valid @RequestBody Input input, Principal actor) {
        return tasks.update(id, input, accounts.account(actor.getName()));
    }

    @PatchMapping("/{id}/details")
    Task changeAssignedTask(@PathVariable long id, @Valid @RequestBody TaskService.Changes input, Principal actor) {
        return tasks.changeAssignedTask(id, input, accounts.account(actor.getName()));
    }

    @PatchMapping("/{id}/status")
    Task updateStatus(@PathVariable long id, @Valid @RequestBody StatusChange input, Principal actor) {
        return tasks.updateStatus(id, input.status(), accounts.account(actor.getName()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    void delete(@PathVariable long id, Principal actor) {
        tasks.delete(id, accounts.account(actor.getName()));
    }
}
