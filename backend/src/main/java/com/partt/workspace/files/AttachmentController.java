package com.partt.workspace.files;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.files.AttachmentService.Attachment;
import com.partt.workspace.files.AttachmentService.Upload;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/tasks/{taskId}")
class AttachmentController {
    private final AttachmentService files;
    private final AccountService accounts;

    AttachmentController(AttachmentService files, AccountService accounts) {
        this.files = files;
        this.accounts = accounts;
    }

    record NewUpload(@NotBlank @Size(max = 240) String name, @NotNull @Size(max = 120) String mimeType,
                     @Positive long sizeBytes, @Size(max = 200) String folderId) {}

    @GetMapping("/attachments")
    List<Attachment> list(@PathVariable long taskId, Principal actor) {
        return files.list(taskId, accounts.account(actor.getName()));
    }

    @PostMapping("/uploads")
    @ResponseStatus(HttpStatus.CREATED)
    Upload start(@PathVariable long taskId, @RequestBody @Valid NewUpload input, Principal actor) {
        return files.start(taskId, input.folderId(), accounts.account(actor.getName()), input.name(), input.mimeType(), input.sizeBytes());
    }

    @PostMapping("/uploads/{uploadId}/resume")
    Upload resume(@PathVariable long taskId, @PathVariable UUID uploadId, Principal actor) {
        return files.transfer(taskId, uploadId, accounts.account(actor.getName()), null, null);
    }

    @PutMapping(value = "/uploads/{uploadId}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    Upload chunk(@PathVariable long taskId, @PathVariable UUID uploadId, @RequestHeader("Content-Range") String range,
                 HttpServletRequest request, Principal actor) throws IOException {
        return files.transfer(taskId, uploadId, accounts.account(actor.getName()), range, request.getInputStream());
    }

    @GetMapping("/attachments/{id}")
    ResponseEntity<InputStreamResource> download(@PathVariable long taskId, @PathVariable long id, Principal actor,
            @RequestHeader(name = "Range", required = false) String range, @RequestParam(defaultValue = "false") boolean preview) {
        var file = files.file(taskId, id, accounts.account(actor.getName()));
        return FileResponses.stream(file.name(), file.mimeType(), file.sizeBytes(), range, preview,
                (offset, length) -> files.open(file, offset, length));
    }

    @DeleteMapping("/attachments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    void delete(@PathVariable long taskId, @PathVariable long id, Principal actor) {
        files.delete(taskId, id, accounts.account(actor.getName()));
    }
}
