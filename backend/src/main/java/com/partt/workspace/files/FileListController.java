package com.partt.workspace.files;

import com.partt.workspace.accounts.AccountService;
import com.partt.workspace.files.AttachmentService.Attachment;
import java.security.Principal;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class FileListController {
    private final AttachmentService files;
    private final AccountService accounts;

    FileListController(AttachmentService files, AccountService accounts) {
        this.files = files;
        this.accounts = accounts;
    }

    @GetMapping("/api/attachments")
    List<Attachment> list(Principal actor) {
        return files.visible(accounts.account(actor.getName()));
    }
}
