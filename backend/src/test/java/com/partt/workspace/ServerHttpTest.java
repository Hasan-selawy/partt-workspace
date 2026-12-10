package com.partt.workspace;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.CookieManager;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.assertj.core.api.Assertions.assertThat;

// Runs on a real server because MockMvc skips the error dispatch that sendError triggers and the welcome-page forward.
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "partt.demo=true")
class ServerHttpTest {
    private static final String SCHEMA = "test_" + UUID.randomUUID().toString().replace("-", "");
    @LocalServerPort int port;
    @Autowired ObjectMapper json;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        String url = System.getenv().getOrDefault("TEST_DATABASE_URL", "jdbc:postgresql://localhost:5432/partt");
        properties.add("spring.datasource.url", () -> url + (url.contains("?") ? "&" : "?") + "currentSchema=" + SCHEMA);
        properties.add("spring.flyway.schemas", () -> SCHEMA);
        properties.add("spring.datasource.username", () -> System.getenv().getOrDefault("TEST_DATABASE_USER", "partt"));
        properties.add("spring.datasource.password", () -> System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "partt-local"));
        properties.add("partt.storage.provider", () -> "mock");
    }

    @Test
    void throttledSignInReturnsTooManyRequests() throws Exception {
        var client = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
        var session = client.send(HttpRequest.newBuilder(uri("/api/session")).build(), HttpResponse.BodyHandlers.ofString());
        String csrf = json.readTree(session.body()).path("csrf").asText();
        String form = "email=" + URLEncoder.encode("throttled@partt.test", StandardCharsets.UTF_8) + "&password=wrong-password";
        var login = HttpRequest.newBuilder(uri("/api/login")).header("X-CSRF-TOKEN", csrf)
                .header("Content-Type", "application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString(form)).build();
        for (int attempt = 0; attempt < 12; attempt++) {
            assertThat(client.send(login, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(401);
        }
        var throttled = client.send(login, HttpResponse.BodyHandlers.discarding());
        assertThat(throttled.statusCode()).isEqualTo(429);
        assertThat(throttled.headers().firstValue("Retry-After")).hasValue("600");
    }

    @Test
    void servesTheBrowserAppWithoutSignInAndWithSecurityHeaders() throws Exception {
        var client = HttpClient.newHttpClient();
        var page = client.send(HttpRequest.newBuilder(uri("/")).build(), HttpResponse.BodyHandlers.ofString());
        assertThat(page.statusCode()).isEqualTo(200);
        assertThat(page.body()).contains("PARTT Workspace test page");
        assertThat(page.headers().firstValue("Content-Security-Policy")).hasValueSatisfying(csp -> assertThat(csp).contains("frame-ancestors 'none'"));
        assertThat(page.headers().firstValue("Referrer-Policy")).hasValue("strict-origin-when-cross-origin");
        assertThat(page.headers().firstValue("Cache-Control")).hasValueSatisfying(cache -> assertThat(cache).contains("no-cache"));

        var asset = client.send(HttpRequest.newBuilder(uri("/assets/app-test.js")).build(), HttpResponse.BodyHandlers.discarding());
        assertThat(asset.statusCode()).isEqualTo(200);
        assertThat(asset.headers().firstValue("Cache-Control")).hasValueSatisfying(cache -> assertThat(cache).contains("max-age=31536000", "immutable"));

        assertThat(client.send(HttpRequest.newBuilder(uri("/api/tasks")).build(), HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(401);
        assertThat(client.send(HttpRequest.newBuilder(uri("/actuator")).build(), HttpResponse.BodyHandlers.discarding()).statusCode()).isIn(401, 403);
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }
}
