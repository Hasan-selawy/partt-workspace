package com.partt.workspace.files;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;

final class FileResponses {
    interface Opener { InputStream open(long offset, long length); }

    private FileResponses() {}

    /** Streams one file with a single optional byte range. Previews are inline and sandboxed; everything else downloads. */
    static ResponseEntity<InputStreamResource> stream(String name, String mimeType, long size, String range, boolean preview, Opener opener) {
        long start = 0;
        long end = size - 1;
        if (range != null) {
            try {
                var ranges = HttpRange.parseRanges(range);
                if (ranges.size() != 1) return invalidRange(size);
                start = ranges.getFirst().getRangeStart(size);
                end = ranges.getFirst().getRangeEnd(size);
                if (start < 0 || end < start) return invalidRange(size);
            } catch (IllegalArgumentException error) {
                return invalidRange(size);
            }
        }
        boolean inline = preview && FileTypes.preview(mimeType);
        long length = end - start + 1;
        var response = ResponseEntity.status(range == null ? HttpStatus.OK : HttpStatus.PARTIAL_CONTENT)
                .contentLength(length).contentType(inline ? MediaType.parseMediaType(mimeType) : MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.noStore()).header(HttpHeaders.ACCEPT_RANGES, "bytes")
                .header(HttpHeaders.CONTENT_DISPOSITION, (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
                        .filename(name, StandardCharsets.UTF_8).build().toString());
        if (range != null) response.header(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + size);
        if (inline) response.header("Content-Security-Policy", "sandbox");
        // Bound the stream to the requested range before handing it to the HTTP converter.
        return response.body(new InputStreamResource(new LimitedInputStream(opener.open(start, length), length)));
    }

    private static ResponseEntity<InputStreamResource> invalidRange(long size) {
        return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                .header(HttpHeaders.CONTENT_RANGE, "bytes */" + size).build();
    }
}
