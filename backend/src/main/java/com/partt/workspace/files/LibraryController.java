package com.partt.workspace.files;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.files.AttachmentService.Upload;
import com.partt.workspace.files.LibraryService.Listing;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** The workspace folder tree, shared by everyone signed in. */
@RestController
@RequestMapping("/api/library")
class LibraryController {
    private final LibraryService library;
    private final AttachmentService files;
    private final AccountService accounts;

    LibraryController(LibraryService library, AttachmentService files, AccountService accounts) {
        this.library = library;
        this.files = files;
        this.accounts = accounts;
    }

    record Structure(List<String> sections, String monthly, List<String> months, List<String> categories, Map<String, List<String>> shoots) {}
    record Path(@NotNull Long clientId, @NotNull @Size(min = 1, max = 6) List<@NotBlank @Size(max = 120) String> segments) {}
    record NewFolder(@NotBlank @Size(max = 200) String parentId, @NotBlank @Size(max = 120) String name) {}
    record Folder(String id) {}
    record NewUpload(@NotBlank @Size(max = 200) String folderId, @NotBlank @Size(max = 240) String name,
                     @NotNull @Size(max = 120) String mimeType, @Positive long sizeBytes) {}

    @GetMapping("/structure")
    Structure structure() {
        return new Structure(LibraryService.SECTIONS, LibraryService.MONTHLY, LibraryService.MONTHS, LibraryService.CATEGORIES,
                LibraryService.SHOOT_PARTS);
    }

    @GetMapping("/folders/{id}")
    Listing folder(@PathVariable String id) {
        return library.folder(id);
    }

    @GetMapping("/clients/{clientId}")
    Folder client(@PathVariable long clientId) {
        return new Folder(library.clientFolder(clientId));
    }

    @PostMapping("/paths")
    Folder path(@RequestBody @Valid Path input) {
        return new Folder(library.path(input.clientId(), input.segments()));
    }

    @PostMapping("/folders")
    @ResponseStatus(HttpStatus.CREATED)
    Folder create(@RequestBody @Valid NewFolder input) {
        return new Folder(library.createFolder(input.parentId(), input.name()));
    }

    @GetMapping("/files/{id}")
    ResponseEntity<InputStreamResource> download(@PathVariable String id, @RequestHeader(name = "Range", required = false) String range,
                                                 @RequestParam(defaultValue = "false") boolean preview) {
        var file = library.file(id);
        if (file.sizeBytes() == null || file.mimeType().startsWith("application/vnd.google-apps.")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Open this file in Google Drive.");
        }
        if (file.sizeBytes() == 0) return ResponseEntity.ok().contentLength(0).build();
        return FileResponses.stream(file.name(), file.mimeType(), file.sizeBytes(), range, preview,
                (offset, length) -> files.openFolderFile(file.id(), offset, length));
    }

    @DeleteMapping("/files/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    void trash(@PathVariable String id) {
        library.trash(id);
    }

    @PostMapping("/uploads")
    @ResponseStatus(HttpStatus.CREATED)
    Upload start(@RequestBody @Valid NewUpload input, Principal actor) {
        return files.start(null, input.folderId(), accounts.account(actor.getName()), input.name(), input.mimeType(), input.sizeBytes());
    }

    @PostMapping("/uploads/{uploadId}/resume")
    Upload resume(@PathVariable UUID uploadId, Principal actor) {
        return files.transfer(null, uploadId, accounts.account(actor.getName()), null, null);
    }

    @PutMapping(value = "/uploads/{uploadId}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    Upload chunk(@PathVariable UUID uploadId, @RequestHeader("Content-Range") String range, HttpServletRequest request,
                 Principal actor) throws IOException {
        return files.transfer(null, uploadId, accounts.account(actor.getName()), range, request.getInputStream());
    }
}
