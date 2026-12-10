package com.partt.workspace;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "partt.demo=true")
@AutoConfigureMockMvc
class WorkspaceIntegrationTest {
    private static final String SCHEMA = "test_" + UUID.randomUUID().toString().replace("-", "");
    private static final Path STORAGE = tempDirectory();
    private static final String PASSWORD = "partt-demo-workspace";
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired JdbcClient db;

    @TestConfiguration
    static class Time {
        @Bean
        @Primary
        Clock testClock() {
            return Clock.fixed(Instant.parse("2026-01-15T21:15:00Z"), ZoneOffset.UTC);
        }
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        String url = System.getenv().getOrDefault("TEST_DATABASE_URL", "jdbc:postgresql://localhost:5432/partt");
        properties.add("spring.datasource.url", () -> url + (url.contains("?") ? "&" : "?") + "currentSchema=" + SCHEMA);
        properties.add("spring.flyway.schemas", () -> SCHEMA);
        properties.add("spring.datasource.username", () -> System.getenv().getOrDefault("TEST_DATABASE_USER", "partt"));
        properties.add("spring.datasource.password", () -> System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "partt-local"));
        properties.add("partt.storage.directory", STORAGE::toString);
        properties.add("partt.storage.provider", () -> "mock");
    }

    @Test
    void managersCanManageSharedTasksAndEmployeesOnlySeeTheirOwn() throws Exception {
        var manager = login("manager@partt.test", PASSWORD);
        var olivia = login("olivia@partt.test", PASSWORD);
        var marcus = login("marcus@partt.test", PASSWORD);
        var jules = login("jules@partt.test", PASSWORD);
        long task = createTask(manager, "Shared permission test", null, "URGENT", "TODO", accountId(olivia.email), accountId(marcus.email));
        try {
            http.perform(get("/api/tasks/" + task).session(olivia.session)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.assignees", hasSize(2))).andExpect(jsonPath("$.creatorName").value("Sam Haddad"));
            http.perform(get("/api/tasks/" + task).session(jules.session)).andExpect(status().isNotFound());
            http.perform(get("/api/tasks/" + task + "/attachments").session(jules.session)).andExpect(status().isNotFound());
            http.perform(request(delete("/api/tasks/" + task), olivia)).andExpect(status().isForbidden());
            http.perform(request(post("/api/employees"), manager).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isForbidden());
            http.perform(request(patch("/api/tasks/" + task + "/status"), marcus).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"status\":\"DONE\"}")).andExpect(status().isOk()).andExpect(jsonPath("$.completedAt").isString());
            http.perform(get("/api/tasks/" + task).session(olivia.session)).andExpect(jsonPath("$.status").value("DONE"));
            http.perform(get("/api/tasks/" + task + "/activity").session(olivia.session)).andExpect(jsonPath("$[0].event").value("STATUS_CHANGED"));
        } finally {
            http.perform(request(delete("/api/tasks/" + task), manager)).andExpect(status().isNoContent());
        }
    }

    @Test
    void dashboardUsesAmmanDateAndExcludesCompletedOverdueTasks() throws Exception {
        var admin = login("admin@partt.test", PASSWORD);
        JsonNode before = body(http.perform(get("/api/dashboard").session(admin.session)).andReturn());
        LocalDate now = LocalDate.parse("2026-01-16");
        long overdue = createTask(admin, "Overdue metric", now.minusDays(1), "URGENT", "TODO");
        long today = createTask(admin, "Today metric", now, "NORMAL", "IN_PROGRESS");
        long tomorrow = createTask(admin, "Tomorrow metric", now.plusDays(1), "NORMAL", "WAITING");
        long complete = createTask(admin, "Complete overdue metric", now.minusDays(8), "URGENT", "DONE");
        long noDeadline = createTask(admin, "No deadline metric", null, "NORMAL", "TODO");
        try {
            JsonNode value = body(http.perform(get("/api/dashboard").session(admin.session)).andReturn());
            assertThat(value.path("businessDate").asText()).isEqualTo("2026-01-16");
            for (String key : new String[]{"overdue", "today", "tomorrow", "urgent", "completed", "noDeadline"}) {
                assertThat(value.path("counts").path(key).asLong()).as(key)
                        .isEqualTo(before.path("counts").path(key).asLong() + 1);
            }
            assertThat(value.path("counts").path("upcoming").asLong()).isEqualTo(before.path("counts").path("upcoming").asLong() + 2);
            assertThat(value.path("counts").path("unassigned").asLong()).isEqualTo(before.path("counts").path("unassigned").asLong() + 4);
        } finally {
            for (long id : new long[]{overdue, today, tomorrow, complete, noDeadline}) {
                http.perform(request(delete("/api/tasks/" + id), admin)).andExpect(status().isNoContent());
            }
        }
    }

    @Test
    void attachmentsResumeAndEnforceTaskAccessForEveryOperation() throws Exception {
        var admin = login("admin@partt.test", PASSWORD);
        var olivia = login("olivia@partt.test", PASSWORD);
        var outsider = login("daniel@partt.test", PASSWORD);
        long task = createTask(admin, "Attachment authorization", null, "NORMAL", "TODO", accountId(olivia.email));
        String path = "/api/tasks/" + task;
        byte[] content = "A test asset for the workspace.".getBytes(StandardCharsets.UTF_8);
        try {
            var start = http.perform(request(post(path + "/uploads"), olivia).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"brief.txt\",\"mimeType\":\"text/plain\",\"sizeBytes\":" + content.length + "}"))
                    .andExpect(status().isCreated()).andReturn();
            String upload = body(start).path("id").asText();
            http.perform(request(post(path + "/uploads/" + upload + "/resume"), olivia))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.received").value(0));
            http.perform(request(post(path + "/uploads/" + upload + "/resume"), outsider)).andExpect(status().isNotFound());
            var finish = http.perform(request(put(path + "/uploads/" + upload), olivia).contentType(MediaType.APPLICATION_OCTET_STREAM)
                    .header("Content-Range", "bytes 0-" + (content.length - 1) + "/" + content.length).content(content))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.received").value(content.length)).andReturn();
            long file = body(finish).path("attachment").path("id").asLong();
            http.perform(request(post(path + "/uploads/" + upload + "/resume"), olivia))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.attachment.id").value(file));
            http.perform(get("/api/attachments").session(olivia.session)).andExpect(status().isOk())
                    .andExpect(jsonPath("$[?(@.id == " + file + ")].uploadedBy").value("Olivia Chen"))
                    .andExpect(jsonPath("$[?(@.id == " + file + ")].taskId").value((int) task));
            http.perform(get("/api/attachments").session(outsider.session))
                    .andExpect(jsonPath("$[?(@.id == " + file + ")]").isEmpty());
            http.perform(get(path + "/attachments/" + file).session(outsider.session)).andExpect(status().isNotFound());
            http.perform(get(path + "/attachments/" + file).session(admin.session)).andExpect(status().isOk()).andExpect(content().bytes(content));
            http.perform(get(path + "/attachments/" + file).header("Range", "bytes=2-4").session(olivia.session))
                    .andExpect(status().isPartialContent()).andExpect(content().bytes("tes".getBytes(StandardCharsets.UTF_8)));
            http.perform(request(delete(path + "/attachments/" + file), olivia)).andExpect(status().isForbidden());
            http.perform(request(delete(path + "/attachments/" + file), admin)).andExpect(status().isNoContent());
            http.perform(get(path + "/attachments/" + file).session(admin.session)).andExpect(status().isNotFound());
        } finally {
            http.perform(request(delete(path), admin)).andExpect(status().isNoContent());
        }
    }

    @Test
    void workspaceFoldersFollowTheAgencyStructureAndAreSharedWithTheTeam() throws Exception {
        var admin = login("admin@partt.test", PASSWORD);
        var olivia = login("olivia@partt.test", PASSWORD);
        var daniel = login("daniel@partt.test", PASSWORD);
        String existing = folderId(http.perform(request(post("/api/library/folders"), admin).contentType(MediaType.APPLICATION_JSON)
                .content("{\"parentId\":\"root\",\"name\":\"08 - Corniche\"}")).andExpect(status().isCreated()).andReturn());
        long cornich = createClient(admin, "Cornich");
        long fresh = createClient(admin, "Fresh Brand");

        String client = folderId(http.perform(get("/api/library/clients/" + cornich).session(olivia.session)).andExpect(status().isOk()).andReturn());
        assertThat(client).isEqualTo(existing);
        http.perform(get("/api/library/folders/" + client).session(olivia.session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.path[*].name", contains("PARTT Workspace", "08 - Corniche")))
                .andExpect(jsonPath("$.entries[*].name", contains("01 - Brand Identity", "02 - Client Information & Briefs",
                        "03 - Website & E-commerce", "04 - Permanent Assets", "05 - Monthly Work")));
        http.perform(get("/api/library/clients/" + fresh).session(admin.session)).andExpect(status().isOk());
        http.perform(get("/api/library/folders/root").session(daniel.session))
                .andExpect(jsonPath("$.entries[*].name", hasItem("09 - Fresh Brand")));

        String shoot = folderId(http.perform(request(post("/api/library/paths"), olivia).contentType(MediaType.APPLICATION_JSON)
                .content("{\"clientId\":" + cornich + ",\"segments\":[\"05 - Monthly Work\",\"2026\",\"12 - December\",\"04 - Photography\",\"2026-12-10 - Product Shoot\"]}"))
                .andExpect(status().isOk()).andReturn());
        http.perform(get("/api/library/folders/" + shoot).session(olivia.session))
                .andExpect(jsonPath("$.path[*].name", contains("PARTT Workspace", "08 - Corniche", "05 - Monthly Work", "2026",
                        "12 - December", "04 - Photography", "2026-12-10 - Product Shoot")))
                .andExpect(jsonPath("$.entries[*].name", contains("Edited", "RAW")));
        http.perform(request(post("/api/library/paths"), olivia).contentType(MediaType.APPLICATION_JSON)
                .content("{\"clientId\":" + cornich + ",\"segments\":[\"05 - Monthly Work\",\"2026\",\"December\"]}")).andExpect(status().isBadRequest());

        byte[] content = "Shoot notes for the client.".getBytes(StandardCharsets.UTF_8);
        var start = http.perform(request(post("/api/library/uploads"), olivia).contentType(MediaType.APPLICATION_JSON)
                .content("{\"folderId\":\"" + shoot + "\",\"name\":\"notes.txt\",\"mimeType\":\"text/plain\",\"sizeBytes\":" + content.length + "}"))
                .andExpect(status().isCreated()).andReturn();
        String upload = body(start).path("id").asText();
        http.perform(request(post("/api/library/uploads/" + upload + "/resume"), daniel)).andExpect(status().isNotFound());
        var finish = http.perform(request(put("/api/library/uploads/" + upload), olivia).contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header("Content-Range", "bytes 0-" + (content.length - 1) + "/" + content.length).content(content))
                .andExpect(status().isOk()).andExpect(jsonPath("$.attachment.taskId").doesNotExist()).andReturn();
        assertThat(body(finish).path("attachment").path("id").asLong()).isPositive();
        var listing = body(http.perform(get("/api/library/folders/" + shoot).session(daniel.session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.entries[?(@.name == 'notes.txt')].modifiedBy").value("Olivia Chen")).andReturn());
        String file = null;
        for (var entry : listing.path("entries")) if (entry.path("name").asText().equals("notes.txt")) file = entry.path("id").asText();
        http.perform(get("/api/library/files/" + file).session(daniel.session)).andExpect(status().isOk()).andExpect(content().bytes(content));
        http.perform(get("/api/library/files/" + file).header("Range", "bytes=0-4").session(daniel.session))
                .andExpect(status().isPartialContent()).andExpect(content().bytes("Shoot".getBytes(StandardCharsets.UTF_8)));
        http.perform(get("/api/library/files/" + shoot).session(daniel.session)).andExpect(status().isNotFound());
        http.perform(get("/api/library/folders/not-a-folder").session(daniel.session)).andExpect(status().isNotFound());

        String design = folderId(http.perform(request(post("/api/library/paths"), admin).contentType(MediaType.APPLICATION_JSON)
                .content("{\"clientId\":" + cornich + ",\"segments\":[\"05 - Monthly Work\",\"2026\",\"12 - December\",\"03 - Graphic Design\"]}"))
                .andReturn());
        var task = json.createObjectNode().put("title", "Corniche posts").put("description", "").put("notes", "").put("clientId", cornich)
                .put("priority", "NORMAL").put("status", "TODO");
        task.putArray("assigneeIds").add(accountId(olivia.email));
        long taskId = body(http.perform(request(post("/api/tasks"), admin).contentType(MediaType.APPLICATION_JSON).content(task.toString()))
                .andExpect(status().isCreated()).andReturn()).path("id").asLong();
        var taskUpload = body(http.perform(request(post("/api/tasks/" + taskId + "/uploads"), olivia).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"post.txt\",\"mimeType\":\"text/plain\",\"sizeBytes\":4,\"folderId\":\"" + design + "\"}"))
                .andExpect(status().isCreated()).andReturn()).path("id").asText();
        http.perform(request(put("/api/tasks/" + taskId + "/uploads/" + taskUpload), olivia).contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header("Content-Range", "bytes 0-3/4").content("post".getBytes(StandardCharsets.UTF_8))).andExpect(status().isOk());
        http.perform(get("/api/library/folders/" + design).session(daniel.session))
                .andExpect(jsonPath("$.entries[?(@.name == 'post.txt')].taskTitle").value("Corniche posts"));
        http.perform(request(delete("/api/tasks/" + taskId), admin)).andExpect(status().isNoContent());
        var kept = body(http.perform(get("/api/library/folders/" + design).session(daniel.session)).andReturn()).path("entries");
        assertThat(kept).anySatisfy(entry -> {
            assertThat(entry.path("name").asText()).isEqualTo("post.txt");
            assertThat(entry.path("taskId").isNull() || entry.path("taskId").isMissingNode()).isTrue();
        });

        http.perform(request(delete("/api/library/files/" + file), olivia)).andExpect(status().isForbidden());
        http.perform(request(delete("/api/library/files/" + file), admin)).andExpect(status().isNoContent());
        http.perform(get("/api/library/folders/" + shoot).session(daniel.session))
                .andExpect(jsonPath("$.entries[?(@.name == 'notes.txt')]").isEmpty());
    }

    @Test
    void accountDeactivationAndPasswordChangesRevokeSessions() throws Exception {
        var admin = login("admin@partt.test", PASSWORD);
        String email = "auth.test@partt.test";
        var created = http.perform(request(post("/api/employees"), admin).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"Auth Test","email":"auth.test@partt.test","role":"EMPLOYEE","password":"temporary-test-password"}
                        """)).andExpect(status().isCreated()).andReturn();
        long id = body(created).path("id").asLong();
        var employee = login(email, "temporary-test-password");
        http.perform(post("/api/profile/password").session(employee.session).contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andExpect(status().isForbidden());
        http.perform(request(post("/api/profile/password"), employee).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"currentPassword":"temporary-test-password","password":"new-test-password"}
                        """)).andExpect(status().isNoContent());
        var newSession = login(email, "new-test-password");
        http.perform(request(put("/api/employees/" + id), admin).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"Auth Test","email":"auth.test@partt.test","role":"EMPLOYEE","active":false}
                        """)).andExpect(status().isOk());
        http.perform(get("/api/tasks").session(newSession.session)).andExpect(status().isUnauthorized());
    }

    @Test
    void csvPreviewValidatesDuplicatesAndEntireTeam() throws Exception {
        var manager = login("manager@partt.test", PASSWORD);
        var csv = new MockMultipartFile("file", "tasks.csv", "text/csv", """
                Deadline,Project,Task,Owner,Status,Notes,Days left
                2026-01-21,Studio North,CSV asset,Olivia Chen + Marcus Reed,Waiting,Check mockup,2
                2026-01-21,Studio North,CSV asset,Olivia Chen,Done,Duplicate,2
                ,Studio North,CSV team task,Entire team,To Do,N/A,
                ,Missing Client,CSV invalid,Unknown,To Do,,
                """.getBytes(StandardCharsets.UTF_8));
        http.perform(request(multipart("/api/tasks/import").file(csv), manager)).andExpect(status().isOk())
                .andExpect(jsonPath("$.imported").value(0)).andExpect(jsonPath("$.rows[1].problem").isString())
                .andExpect(jsonPath("$.rows[3].problem").isString());
        http.perform(request(multipart("/api/tasks/import").file(csv).param("commit", "true"), manager))
                .andExpect(status().isOk()).andExpect(jsonPath("$.imported").value(2));
        assertThat(db.sql("""
                SELECT count(*) FROM assignments a JOIN tasks t ON t.id = a.task_id WHERE t.title = 'CSV team task'
                """).query(Integer.class).single()).isEqualTo(6);
        http.perform(request(multipart("/api/tasks/import").file(csv).param("commit", "true"), manager))
                .andExpect(status().isOk()).andExpect(jsonPath("$.imported").value(0));
    }

    @Test
    void archivingClientRetainsTaskHistory() throws Exception {
        var manager = login("manager@partt.test", PASSWORD);
        var created = http.perform(request(post("/api/clients"), manager).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Archive test\",\"contact\":\"\",\"email\":\"\",\"notes\":\"\",\"color\":0}"))
                .andExpect(status().isCreated()).andReturn();
        long client = body(created).path("id").asLong();
        var task = http.perform(request(post("/api/tasks"), manager).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Archived deliverable\",\"description\":\"\",\"notes\":\"\",\"clientId\":"
                        + client + ",\"priority\":\"NORMAL\",\"status\":\"TODO\",\"assigneeIds\":[]}"))
                .andExpect(status().isCreated()).andReturn();
        http.perform(request(patch("/api/clients/" + client + "/archive"), manager).contentType(MediaType.APPLICATION_JSON)
                .content("{\"archived\":true}")).andExpect(status().isOk()).andExpect(jsonPath("$.archived").value(true));
        http.perform(get("/api/tasks/" + body(task).path("id").asLong()).session(manager.session))
                .andExpect(status().isOk()).andExpect(jsonPath("$.clientId").value(client));
    }

    @Test
    void viewAllShowsEveryTaskReadOnlyAndManagersCanBeAssigned() throws Exception {
        var admin = login("admin@partt.test", PASSWORD);
        var marcus = login("marcus@partt.test", PASSWORD);
        long person = accountId(marcus.email);
        long manager = accountId("manager@partt.test");
        long task = createTask(admin, "Someone else's task", null, "NORMAL", "TODO", manager);
        String account = "/api/employees/" + person;
        var settings = json.createObjectNode().put("name", "Marcus Reed").put("email", marcus.email).put("role", "EMPLOYEE").put("active", true);
        try {
            http.perform(get("/api/tasks/" + task).session(marcus.session)).andExpect(status().isNotFound());
            http.perform(get("/api/clients").session(marcus.session)).andExpect(status().isForbidden());
            http.perform(get("/api/employees").session(login("manager@partt.test", PASSWORD).session))
                    .andExpect(jsonPath("$[?(@.email == 'manager@partt.test')]").isNotEmpty());

            settings.put("viewAll", true);
            http.perform(request(put(account), admin).contentType(MediaType.APPLICATION_JSON).content(settings.toString()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.viewAll").value(true));
            http.perform(get("/api/tasks/" + task).session(marcus.session)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.assignees[0].id").value((int) manager));
            http.perform(get("/api/clients").session(marcus.session)).andExpect(status().isOk());
            http.perform(get("/api/tasks/" + task + "/activity").session(marcus.session)).andExpect(status().isOk());
            http.perform(request(patch("/api/tasks/" + task + "/status"), marcus).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"status\":\"DONE\"}")).andExpect(status().isForbidden());
            http.perform(request(patch("/api/tasks/" + task + "/details"), marcus).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"notes\":\"Looks good\"}")).andExpect(status().isForbidden());
            http.perform(request(post("/api/tasks/" + task + "/uploads"), marcus).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"x.txt\",\"mimeType\":\"text/plain\",\"sizeBytes\":1}")).andExpect(status().isForbidden());

            settings.put("editNotes", true).put("editDeadlines", true);
            http.perform(request(put(account), admin).contentType(MediaType.APPLICATION_JSON).content(settings.toString())).andExpect(status().isOk());
            http.perform(request(patch("/api/tasks/" + task + "/details"), marcus).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"notes\":\"Looks good\"}")).andExpect(status().isOk()).andExpect(jsonPath("$.notes").value("Looks good"));
            http.perform(request(patch("/api/tasks/" + task + "/details"), marcus).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"changeDeadline\":true,\"deadline\":\"2026-05-12\"}")).andExpect(status().isForbidden());
        } finally {
            settings.put("viewAll", false).put("editNotes", false).put("editDeadlines", false);
            http.perform(request(put(account), admin).contentType(MediaType.APPLICATION_JSON).content(settings.toString())).andExpect(status().isOk());
            http.perform(request(delete("/api/tasks/" + task), admin)).andExpect(status().isNoContent());
        }
    }

    @Test
    void delegatedFieldsRequireAdminGrantAndCurrentAssignment() throws Exception {
        var admin = login("admin@partt.test", PASSWORD);
        var employee = login("olivia@partt.test", PASSWORD);
        long person = accountId(employee.email);
        var settings = json.createObjectNode().put("name", "Olivia Chen").put("email", employee.email)
                .put("role", "EMPLOYEE").put("active", true).put("editDeadlines", true);
        String account = "/api/employees/" + person;
        long task = createTask(admin, "Delegated editing", null, "NORMAL", "TODO", person);
        long privateTask = createTask(admin, "Outside assignment", null, "LOW", "TODO");
        String details = "/api/tasks/" + task + "/details";
        var change = json.createObjectNode().put("changeDeadline", true).put("deadline", "2026-05-12");
        try {
            http.perform(request(put(account), employee).contentType(MediaType.APPLICATION_JSON).content(settings.toString()))
                    .andExpect(status().isForbidden());
            http.perform(request(put(account), admin).contentType(MediaType.APPLICATION_JSON).content(settings.toString()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.editDeadlines").value(true));
            http.perform(request(patch(details), employee).contentType(MediaType.APPLICATION_JSON).content(change.toString()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.deadline").value("2026-05-12"));
            http.perform(request(patch("/api/tasks/" + privateTask + "/details"), employee)
                    .contentType(MediaType.APPLICATION_JSON).content(change.toString())).andExpect(status().isNotFound());
            change.put("priority", "HIGH").putNull("deadline");
            http.perform(request(patch(details), employee).contentType(MediaType.APPLICATION_JSON).content(change.toString()))
                    .andExpect(status().isForbidden());
            http.perform(get("/api/tasks/" + task).session(employee.session)).andExpect(jsonPath("$.deadline").value("2026-05-12"));
            http.perform(get("/api/tasks/" + task + "/activity").session(employee.session))
                    .andExpect(jsonPath("$[0].event").value("DEADLINE_CHANGED"));
            settings.put("editDeadlines", false).put("editPriorities", true).put("editNotes", true);
            http.perform(request(put(account), admin).contentType(MediaType.APPLICATION_JSON).content(settings.toString()))
                    .andExpect(status().isOk());
            http.perform(request(patch(details), employee).contentType(MediaType.APPLICATION_JSON).content(change.toString()))
                    .andExpect(status().isForbidden());
            change.remove("changeDeadline");
            change.remove("deadline");
            change.put("notes", "Ready for review");
            http.perform(request(patch(details), employee).contentType(MediaType.APPLICATION_JSON).content(change.toString()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.priority").value("HIGH"))
                    .andExpect(jsonPath("$.notes").value("Ready for review"));
        } finally {
            settings.put("editDeadlines", false).put("editPriorities", false).put("editNotes", false);
            http.perform(request(put(account), admin).contentType(MediaType.APPLICATION_JSON).content(settings.toString()))
                    .andExpect(status().isOk());
            for (long id : new long[]{task, privateTask}) {
                http.perform(request(delete("/api/tasks/" + id), admin)).andExpect(status().isNoContent());
            }
        }
    }

    @Test
    void sharedCalendarSpansMonthBoundariesAndProtectsEventChanges() throws Exception {
        var owner = login("olivia@partt.test", PASSWORD);
        var teammate = login("marcus@partt.test", PASSWORD);
        var admin = login("admin@partt.test", PASSWORD);
        var input = json.createObjectNode().put("title", "Late creative review").put("kind", "MEETING")
                .put("startsAt", "2026-01-31T23:30").put("endsAt", "2026-02-01T00:45")
                .put("location", "Studio").put("notes", "");
        http.perform(get("/api/calendar").param("month", "2026-01-01")).andExpect(status().isUnauthorized());
        http.perform(request(post("/api/calendar"), owner).contentType(MediaType.APPLICATION_JSON)
                .content(input.deepCopy().put("endsAt", "2026-01-31T23:30").toString())).andExpect(status().isBadRequest());
        var event = body(http.perform(request(post("/api/calendar"), owner).contentType(MediaType.APPLICATION_JSON)
                .content(input.toString())).andExpect(status().isCreated()).andReturn());
        for (String month : new String[]{"2026-01-01", "2026-02-01"}) {
            http.perform(get("/api/calendar").session(teammate.session).param("month", month))
                    .andExpect(jsonPath("$[0].id").value(event.path("id").asLong()))
                    .andExpect(jsonPath("$[0].creatorName").value("Olivia Chen"));
        }
        String path = "/api/calendar/" + event.path("id").asLong();
        long version = event.path("version").asLong();
        input.put("version", version).put("endsAt", "2026-02-01T00:00");
        http.perform(request(put(path), teammate).contentType(MediaType.APPLICATION_JSON).content(input.toString()))
                .andExpect(status().isForbidden());
        http.perform(request(delete(path), teammate).param("version", Long.toString(version))).andExpect(status().isForbidden());
        http.perform(request(put(path), owner).contentType(MediaType.APPLICATION_JSON).content(input.toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(version + 1));
        http.perform(get("/api/calendar").session(teammate.session).param("month", "2026-02-01"))
                .andExpect(jsonPath("$", hasSize(0)));
        http.perform(request(put(path), owner).contentType(MediaType.APPLICATION_JSON).content(input.toString()))
                .andExpect(status().isConflict());
        http.perform(request(delete(path), admin).param("version", Long.toString(version))).andExpect(status().isConflict());
        http.perform(request(delete(path), admin).param("version", Long.toString(version + 1))).andExpect(status().isNoContent());
        http.perform(get("/api/calendar").session(owner.session).param("month", "2026-01-01"))
                .andExpect(jsonPath("$", hasSize(0)));
    }

    private long createTask(Auth auth, String title, LocalDate deadline, String priority, String status, long... people) throws Exception {
        var input = json.createObjectNode().put("title", title).put("description", "").put("notes", "")
                .put("deadline", deadline == null ? null : deadline.toString()).put("priority", priority).put("status", status);
        var assigned = input.putArray("assigneeIds");
        for (long person : people) assigned.add(person);
        return body(http.perform(request(post("/api/tasks"), auth).contentType(MediaType.APPLICATION_JSON).content(input.toString()))
                .andExpect(status().isCreated()).andReturn()).path("id").asLong();
    }

    private long createClient(Auth auth, String name) throws Exception {
        var input = json.createObjectNode().put("name", name).put("contact", "").put("email", "").put("notes", "").put("color", 1);
        return body(http.perform(request(post("/api/clients"), auth).contentType(MediaType.APPLICATION_JSON).content(input.toString()))
                .andExpect(status().is2xxSuccessful()).andReturn()).path("id").asLong();
    }

    private String folderId(MvcResult result) throws IOException {
        return body(result).path("id").asText();
    }

    private long accountId(String email) {
        return db.sql("SELECT id FROM accounts WHERE email = :email").param("email", email).query(Long.class).single();
    }

    private Auth login(String email, String password) throws Exception {
        var start = http.perform(get("/api/session")).andExpect(status().isOk()).andReturn();
        var session = (MockHttpSession) start.getRequest().getSession(false);
        var auth = http.perform(post("/api/login").session(session).servletPath("/api/login")
                .header("X-CSRF-TOKEN", body(start).path("csrf").asText()).param("email", email).param("password", password))
                .andExpect(status().isNoContent()).andReturn();
        var authenticated = (MockHttpSession) auth.getRequest().getSession(false);
        var info = http.perform(get("/api/session").session(authenticated)).andExpect(status().isOk()).andReturn();
        return new Auth(email, authenticated, body(info).path("csrf").asText());
    }

    private MockHttpServletRequestBuilder request(MockHttpServletRequestBuilder builder, Auth auth) {
        return builder.session(auth.session).header("X-CSRF-TOKEN", auth.csrf);
    }

    private JsonNode body(MvcResult result) throws IOException {
        return json.readTree(result.getResponse().getContentAsString());
    }

    private static Path tempDirectory() {
        try { return Files.createTempDirectory("partt-test-files"); }
        catch (IOException error) { throw new IllegalStateException(error); }
    }

    private record Auth(String email, MockHttpSession session, String csrf) {}
}
