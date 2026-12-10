package com.partt.workspace.files;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.net.URI;
import java.security.Principal;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/drive")
@PreAuthorize("hasRole('ADMIN')")
class DriveController {
    private static final Logger log = LoggerFactory.getLogger(DriveController.class);
    private static final String STATE_KEY = DriveController.class.getName() + ".state";
    private final DriveConnection connection;
    private final String provider;

    DriveController(DriveConnection connection, @Value("${partt.storage.provider}") String provider) {
        this.connection = connection;
        this.provider = provider;
    }

    record Status(String provider, boolean configured, boolean connected, String rootFolderId) {}
    record Target(@NotNull @Pattern(regexp = "[a-zA-Z0-9_-]{0,150}") String parent,
                  @NotNull @Pattern(regexp = "[a-zA-Z0-9_-]{0,150}") String sharedDrive) {}

    @GetMapping
    Status status() {
        return connection.current().map(active -> new Status(provider, connection.configured(), true, active.rootFolderId()))
                .orElseGet(() -> new Status(provider, connection.configured(), false, null));
    }

    record Root(@NotNull @jakarta.validation.constraints.Size(max = 500) String folder) {}

    /** Uses an existing folder, given as a Drive link or ID, as the workspace folder. */
    @PutMapping("/root")
    Status root(@Valid @RequestBody Root input) {
        if (!provider.equals("drive")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select Drive storage on the server.");
        var link = java.util.regex.Pattern.compile("(?:folders/|[?&]id=)([A-Za-z0-9_-]{10,200})").matcher(input.folder());
        String id = link.find() ? link.group(1) : input.folder().strip();
        if (!id.matches("[A-Za-z0-9_-]{10,200}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Paste a Google Drive folder link.");
        connection.useRoot(id);
        return status();
    }

    @PostMapping("/authorize")
    Map<String, String> authorize(@Valid @RequestBody Target target, HttpSession session, Principal actor) {
        if (!provider.equals("drive")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select Drive storage on the server.");
        var authorization = connection.authorize(target.parent(), target.sharedDrive(), actor.getName());
        session.setAttribute(STATE_KEY, authorization.state());
        return Map.of("url", authorization.url());
    }

    @GetMapping("/callback")
    ResponseEntity<Void> callback(@RequestParam(required = false) String state, @RequestParam(required = false) String code,
                                  HttpSession session, Principal actor) {
        var saved = (DriveConnection.State) session.getAttribute(STATE_KEY);
        session.removeAttribute(STATE_KEY);
        try {
            if (code == null) throw new IllegalArgumentException("Missing authorization code.");
            connection.connect(saved, state, code, actor.getName());
            return ResponseEntity.status(HttpStatus.SEE_OTHER).location(URI.create("/#drive")).build();
        } catch (RuntimeException error) {
            // Remote API responses may contain sensitive credential or session details, so keep them out of the page.
            log.warn("Google Drive authorization failed: {}", reason(error));
            return ResponseEntity.status(HttpStatus.SEE_OTHER).location(URI.create("/?driveError=1#drive")).build();
        }
    }

    // Google's OAuth and Drive error bodies carry an error code and message, never tokens.
    private static String reason(RuntimeException error) {
        if (error instanceof RestClientResponseException response) {
            String body = response.getResponseBodyAsString().replaceAll("\\s+", " ");
            return response.getStatusCode().value() + " " + body.substring(0, Math.min(body.length(), 600));
        }
        return error.getClass().getSimpleName() + ": " + error.getMessage();
    }
}
