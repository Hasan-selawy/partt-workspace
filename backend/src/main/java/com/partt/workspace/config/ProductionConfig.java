package com.partt.workspace.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@Configuration
@Profile("production")
class ProductionConfig {
    ProductionConfig(@Value("${partt.demo}") boolean demo,
                     @Value("${partt.storage.provider}") String provider,
                     @Value("${server.servlet.session.cookie.secure}") boolean secure,
                     @Value("${spring.datasource.password}") String databasePassword) {
        if (demo || !provider.equals("drive") || !secure || databasePassword.length() < 16
                || databasePassword.equals("partt-local")) {
            throw new IllegalStateException("Production requires demo disabled, Drive storage, HTTPS cookies, and a strong database password.");
        }
    }
}
