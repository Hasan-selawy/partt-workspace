package com.partt.workspace.files;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.net.URI;
import java.security.Principal;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/drive")
@PreAuthorize("hasRole('ADMIN')")
class DriveController {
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
            // Remote API responses may contain sensitive credential or session details.
            return ResponseEntity.status(HttpStatus.SEE_OTHER).location(URI.create("/?driveError=1#drive")).build();
        }
    }
}
