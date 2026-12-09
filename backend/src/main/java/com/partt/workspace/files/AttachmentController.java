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
                     @Positive long sizeBytes) {}

    @GetMapping("/attachments")
    List<Attachment> list(@PathVariable long taskId, Principal actor) {
        return files.list(taskId, accounts.account(actor.getName()));
    }

    @PostMapping("/uploads")
    @ResponseStatus(HttpStatus.CREATED)
    Upload start(@PathVariable long taskId, @RequestBody @Valid NewUpload input, Principal actor) {
        return files.start(taskId, accounts.account(actor.getName()), input.name(), input.mimeType(), input.sizeBytes());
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
        long size = file.sizeBytes();
        long start = 0;
        long end = size - 1;
        if (range != null) {
            try {
                var ranges = HttpRange.parseRanges(range);
                if (ranges.size() != 1) return invalidRange(size);
                start = ranges.getFirst().getRangeStart(size);
                end = ranges.getFirst().getRangeEnd(size);
                if (start < 0 || end < start) return invalidRange(size);
            } catch (IllegalArgumentException error) {
                return invalidRange(size);
            }
        }
        boolean inline = preview && FileTypes.preview(file.mimeType());
        long length = end - start + 1;
        var response = ResponseEntity.status(range == null ? HttpStatus.OK : HttpStatus.PARTIAL_CONTENT)
                .contentLength(length).contentType(inline ? MediaType.parseMediaType(file.mimeType()) : MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.noStore()).header(HttpHeaders.ACCEPT_RANGES, "bytes")
                .header(HttpHeaders.CONTENT_DISPOSITION, (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
                        .filename(file.name(), StandardCharsets.UTF_8).build().toString());
        if (range != null) response.header(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + size);
        if (inline) response.header("Content-Security-Policy", "sandbox");
        // Bound the local stream to the requested range before handing it to the HTTP converter.
        return response.body(new InputStreamResource(new LimitedInputStream(files.open(file, start, length), length)));
    }

    @DeleteMapping("/attachments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    void delete(@PathVariable long taskId, @PathVariable long id, Principal actor) {
        files.delete(taskId, id, accounts.account(actor.getName()));
    }

    private ResponseEntity<InputStreamResource> invalidRange(long size) {
        return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                .header(HttpHeaders.CONTENT_RANGE, "bytes */" + size).build();
    }
}
