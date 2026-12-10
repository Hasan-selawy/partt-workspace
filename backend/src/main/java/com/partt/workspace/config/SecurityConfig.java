package com.partt.workspace.config;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.accounts.AccountService.SessionUser;
import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.info.Info;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.DelegatingRequestMatcherHeaderWriter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;
import org.springframework.security.web.header.writers.StaticHeadersWriter;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.NegatedRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
@EnableMethodSecurity
@OpenAPIDefinition(info = @Info(title = "PARTT Workspace API", version = "1.0"))
public class SecurityConfig {
    // Keep in sync with frontend/nginx.conf.template.
    private static final String CONTENT_SECURITY_POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            + "frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, AccountService accounts, Clock clock) throws Exception {
        return http.authorizeHttpRequests(auth -> auth
                        // Let sendError statuses such as 429 reach the client instead of becoming 401 on /error.
                        .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/session", "/api/health").permitAll()
                        // The bundled single-service image serves the browser app from the same origin.
                        .requestMatchers(HttpMethod.GET, "/", "/index.html", "/assets/**", "/brand/**").permitAll()
                        .requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").hasRole("ADMIN")
                        .requestMatchers("/api/drive/**").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/employees").hasAnyRole("ADMIN", "MANAGER")
                        .requestMatchers("/api/employees", "/api/employees/**").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/clients").authenticated()
                        .requestMatchers("/api/clients", "/api/clients/**", "/api/tasks/import").hasAnyRole("ADMIN", "MANAGER")
                        .requestMatchers(HttpMethod.POST, "/api/tasks").hasAnyRole("ADMIN", "MANAGER")
                        .requestMatchers(HttpMethod.PUT, "/api/tasks/*").hasAnyRole("ADMIN", "MANAGER")
                        .requestMatchers(HttpMethod.DELETE, "/api/tasks/**").hasAnyRole("ADMIN", "MANAGER")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .formLogin(form -> form.loginProcessingUrl("/api/login").usernameParameter("email")
                        .successHandler((request, response, authentication) -> response.setStatus(204))
                        .failureHandler((request, response, error) -> response.sendError(401))
                        .permitAll())
                .logout(logout -> logout.logoutUrl("/api/logout").deleteCookies("JSESSIONID")
                        .logoutSuccessHandler((request, response, authentication) -> response.setStatus(204)))
                .requestCache(cache -> cache.disable())
                .headers(headers -> headers
                        .referrerPolicy(referrer -> referrer.policy(ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
                        .addHeaderWriter(new DelegatingRequestMatcherHeaderWriter(new NegatedRequestMatcher(new OrRequestMatcher(
                                PathPatternRequestMatcher.withDefaults().matcher("/swagger-ui/**"),
                                PathPatternRequestMatcher.withDefaults().matcher("/v3/api-docs/**"))),
                                new StaticHeadersWriter("Content-Security-Policy", CONTENT_SECURITY_POLICY))))
                .addFilterBefore(new LoginLimit(clock), UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(new SessionCheck(accounts), AuthorizationFilter.class)
                .exceptionHandling(errors -> errors.authenticationEntryPoint(
                        (request, response, error) -> response.sendError(401)))
                .build();
    }

    private static final class SessionCheck extends OncePerRequestFilter {
        private final AccountService accounts;
        SessionCheck(AccountService accounts) { this.accounts = accounts; }

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws ServletException, IOException {
            var authentication = SecurityContextHolder.getContext().getAuthentication();
            if (authentication != null && authentication.getPrincipal() instanceof SessionUser user && !accounts.sessionValid(user)) {
                SecurityContextHolder.clearContext();
                var session = request.getSession(false);
                if (session != null) session.invalidate();
                if (!request.getServletPath().equals("/api/session")) {
                    response.sendError(401);
                    return;
                }
            }
            chain.doFilter(request, response);
        }
    }

    static final class LoginLimit extends OncePerRequestFilter {
        private static final long WINDOW = Duration.ofMinutes(10).toMillis();
        private final Clock clock;
        private final Map<String, Attempts> attempts = new LinkedHashMap<>();
        private record Attempts(long until, int count) {}
        LoginLimit(Clock clock) { this.clock = clock; }

        synchronized boolean take(String key, int limit) {
            long now = clock.millis();
            if (attempts.size() >= 10_000) {
                attempts.entrySet().removeIf(entry -> entry.getValue().until() <= now);
                if (attempts.size() >= 10_000 && !attempts.containsKey(key)) return false;
            }
            var current = attempts.get(key);
            if (current == null || current.until() <= now) current = new Attempts(now + WINDOW, 0);
            if (current.count() >= limit) return false;
            attempts.put(key, new Attempts(current.until(), current.count() + 1));
            return true;
        }

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws ServletException, IOException {
            if ("POST".equals(request.getMethod()) && "/api/login".equals(request.getServletPath())) {
                String email = request.getParameter("email");
                if (email == null || email.length() > 254 || !take("ip:" + request.getRemoteAddr(), 200)
                        || !take("email:" + email.strip().toLowerCase(Locale.ROOT), 12)) {
                    response.setHeader("Retry-After", "600");
                    response.sendError(429);
                    return;
                }
                String password = request.getParameter("password");
                if (password == null || password.length() > 72
                        || password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
                    response.sendError(401);
                    return;
                }
            }
            chain.doFilter(request, response);
        }
    }
}
