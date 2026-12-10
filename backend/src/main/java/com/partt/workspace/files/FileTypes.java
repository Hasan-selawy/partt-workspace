package com.partt.workspace.files;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class FileTypes {
    private static final String BINARY = "application/octet-stream";
    private static final Map<String, String> TYPES = Map.ofEntries(
            Map.entry("png", "image/png"), Map.entry("jpg", "image/jpeg"), Map.entry("jpeg", "image/jpeg"),
            Map.entry("gif", "image/gif"), Map.entry("webp", "image/webp"), Map.entry("svg", "image/svg+xml"),
            Map.entry("tif", "image/tiff"), Map.entry("tiff", "image/tiff"), Map.entry("heic", "image/heic"),
            Map.entry("pdf", "application/pdf"), Map.entry("mp4", "video/mp4"), Map.entry("webm", "video/webm"),
            Map.entry("mov", "video/quicktime"), Map.entry("mp3", "audio/mpeg"), Map.entry("wav", "audio/wav"),
            Map.entry("zip", "application/zip"), Map.entry("7z", "application/x-7z-compressed"), Map.entry("rar", "application/vnd.rar"),
            Map.entry("psd", "image/vnd.adobe.photoshop"), Map.entry("psb", BINARY), Map.entry("ai", "application/postscript"),
            Map.entry("eps", "application/postscript"), Map.entry("indd", BINARY), Map.entry("fig", BINARY),
            Map.entry("sketch", BINARY), Map.entry("afdesign", BINARY), Map.entry("aep", BINARY),
            Map.entry("cr2", BINARY), Map.entry("cr3", BINARY), Map.entry("nef", BINARY), Map.entry("arw", BINARY),
            Map.entry("dng", BINARY), Map.entry("raf", BINARY), Map.entry("orf", BINARY), Map.entry("rw2", BINARY),
            Map.entry("braw", BINARY), Map.entry("r3d", BINARY), Map.entry("mxf", BINARY), Map.entry("mkv", BINARY),
            Map.entry("avi", BINARY), Map.entry("prproj", BINARY), Map.entry("drp", BINARY), Map.entry("xmp", BINARY),
            Map.entry("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            Map.entry("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            Map.entry("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
            Map.entry("csv", "text/csv"), Map.entry("txt", "text/plain"), Map.entry("json", "application/json"));
    private static final Set<String> PREVIEW = Set.of("image/png", "image/jpeg", "image/gif", "image/webp",
            "application/pdf", "video/mp4", "video/webm");

    private FileTypes() {}

    static String name(String original) {
        String path = original.replace('\\', '/');
        String name = path.substring(path.lastIndexOf('/') + 1).replaceAll("\\p{Cntrl}", "").strip();
        if (name.isEmpty() || name.length() > 200) throw invalid("Choose a filename with up to 200 characters.");
        return name;
    }

    static String mime(String name, String supplied) {
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = name.contains(".") ? TYPES.get(extension) : null;
        if (type == null) throw invalid("This file extension is unavailable. Choose a supported media, design, archive, or document file.");
        String reported = supplied.toLowerCase(Locale.ROOT);
        if (!type.equals(BINARY) && !reported.isBlank() && !reported.equals(BINARY) && !reported.equals(type)
                && !(extension.equals("ai") && reported.equals("application/pdf"))
                && !(extension.equals("zip") && reported.equals("application/x-zip-compressed"))
                && !(extension.equals("psd") && reported.equals("application/x-photoshop"))
                && !(extension.equals("csv") && reported.equals("application/vnd.ms-excel"))) {
            throw invalid("The file format does not match its extension.");
        }
        return type;
    }

    static boolean preview(String mime) { return PREVIEW.contains(mime); }

    static void verifyPreview(String mime, byte[] bytes) {
        if (!preview(mime)) return;
        String prefix = new String(bytes, 0, Math.min(bytes.length, 16), StandardCharsets.ISO_8859_1);
        boolean valid = switch (mime) {
            case "image/png" -> prefix.startsWith("\u0089PNG\r\n\u001a\n");
            case "image/jpeg" -> prefix.startsWith("\u00ff\u00d8\u00ff");
            case "image/gif" -> prefix.startsWith("GIF87a") || prefix.startsWith("GIF89a");
            case "image/webp" -> prefix.startsWith("RIFF") && prefix.length() >= 12 && prefix.substring(8).startsWith("WEBP");
            case "application/pdf" -> prefix.startsWith("%PDF-");
            case "video/mp4" -> prefix.length() >= 8 && prefix.substring(4).startsWith("ftyp");
            case "video/webm" -> prefix.startsWith("\u001aE\u00df\u00a3");
            default -> false;
        };
        if (!valid) throw invalid("The file contents do not match its format.");
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, message);
    }
}
