package com.partt.workspace.tasks;

import com.partt.workspace.config.BusinessTime;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.*;

class CsvParsingTest {
    @Test
    void parsesStrictDatesAndLegacyStatuses() {
        assertThat(CsvImportController.deadline("2/29/2024")).isEqualTo(LocalDate.of(2024, 2, 29));
        assertThat(CsvImportController.deadline("—")).isNull();
        assertThatThrownBy(() -> CsvImportController.deadline("2/29/2025")).isInstanceOf(IllegalArgumentException.class);
        assertThat(CsvImportController.status("In review")).isEqualTo(TaskService.Status.TO_DISCUSS);
    }

    @Test
    void dayChangesAtAmmanMidnight() {
        assertThat(BusinessTime.today(Clock.fixed(Instant.parse("2026-06-01T20:59:59Z"), ZoneOffset.UTC)))
                .isEqualTo(LocalDate.of(2026, 6, 1));
        assertThat(BusinessTime.today(Clock.fixed(Instant.parse("2026-06-01T21:00:00Z"), ZoneOffset.UTC)))
                .isEqualTo(LocalDate.of(2026, 6, 2));
    }
}
