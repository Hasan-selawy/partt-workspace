# Single-service image for hosts such as Render: Spring Boot serves the API and the built browser app.
# Docker Compose keeps using backend/Dockerfile and frontend/Dockerfile.
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM maven:3.9.11-eclipse-temurin-21 AS api
WORKDIR /src
COPY backend/pom.xml .
RUN mvn -B -q dependency:go-offline
COPY backend/src ./src
COPY --from=web /web/dist ./src/main/resources/static
RUN mvn -B -q -DskipTests package

FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
RUN mkdir -p /var/lib/partt/files && chown -R 10001:10001 /var/lib/partt
COPY --from=api /src/target/workspace-1.0.0.jar /tmp/workspace.jar
# Sized for a 512 MB instance with a fraction of a CPU: a capped heap, the low-overhead collector, and faster startup.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=60 -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xss512k" \
    STORAGE_DIRECTORY=/var/lib/partt/files
# A class data sharing archive from a training run shortens cold starts. The training run stops before
# anything connects to the database. JAVA_TOOL_OPTIONS must match at runtime for the archive to load.
RUN java -Djarmode=tools -jar /tmp/workspace.jar extract --destination /app/workspace && rm /tmp/workspace.jar \
    && java -XX:ArchiveClassesAtExit=/app/workspace/workspace.jsa -Dspring.context.exit=onRefresh \
       -Dspring.flyway.enabled=false -jar /app/workspace/workspace.jar \
    && chown -R 10001:10001 /var/lib/partt
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-XX:SharedArchiveFile=/app/workspace/workspace.jsa", "-jar", "/app/workspace/workspace.jar"]
