package com.partt.workspace.files;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;

final class LimitedInputStream extends FilterInputStream {
    private long remaining;

    LimitedInputStream(InputStream stream, long length) {
        super(stream);
        remaining = length;
    }

    @Override
    public int read() throws IOException {
        if (remaining == 0) return -1;
        int data = in.read();
        if (data != -1) remaining--;
        return data;
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        if (length == 0) return 0;
        if (remaining == 0) return -1;
        int read = in.read(buffer, offset, (int) Math.min(remaining, length));
        if (read > 0) remaining -= read;
        return read;
    }
}
