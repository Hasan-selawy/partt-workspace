package com.partt.workspace.files;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class DriveSecrets {
    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    DriveSecrets(@Value("${partt.storage.encryption-key}") String encoded) {
        if (encoded.isBlank()) {
            key = null;
        } else {
            byte[] bytes = Base64.getDecoder().decode(encoded);
            if (bytes.length != 32) throw new IllegalArgumentException("DRIVE_ENCRYPTION_KEY must be a Base64-encoded 32-byte key.");
            key = new SecretKeySpec(bytes, "AES");
        }
    }

    boolean configured() { return key != null; }

    String seal(String plaintext, String context) {
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        byte[] encrypted = transform(Cipher.ENCRYPT_MODE, nonce, plaintext.getBytes(StandardCharsets.UTF_8), context);
        return Base64.getEncoder().encodeToString(ByteBuffer.allocate(nonce.length + encrypted.length).put(nonce).put(encrypted).array());
    }

    String open(String encrypted, String context) {
        byte[] bytes = Base64.getDecoder().decode(encrypted);
        return new String(transform(Cipher.DECRYPT_MODE, Arrays.copyOf(bytes, 12),
                Arrays.copyOfRange(bytes, 12, bytes.length), context), StandardCharsets.UTF_8);
    }

    private byte[] transform(int mode, byte[] nonce, byte[] input, String context) {
        if (key == null) throw new IllegalStateException("Drive encryption is unavailable.");
        try {
            var cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, key, new GCMParameterSpec(128, nonce));
            cipher.updateAAD(context.getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(input);
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("Drive credentials could not be processed.", error);
        }
    }
}
