package com.partt.workspace.config;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class LoginLimitTest {
    @Test
    void rateLimitAppliesToEachBucketIndependently() {
        var limit = new SecurityConfig.LoginLimit(Clock.fixed(Instant.EPOCH, ZoneOffset.UTC));
        assertThat(limit.take("email:test@example.test", 2)).isTrue();
        assertThat(limit.take("email:test@example.test", 2)).isTrue();
        assertThat(limit.take("email:test@example.test", 2)).isFalse();
        assertThat(limit.take("email:other@example.test", 2)).isTrue();
    }
}
