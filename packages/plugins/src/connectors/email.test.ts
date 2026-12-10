import { describe, expect, it } from "vitest";
import { EMAIL_PROVIDER_PRESETS, extractEmailSnippet } from "./email.js";

describe("email connector QQ preset & MIME snippet decoding", () => {
  it("exposes personal QQ Mail IMAP/SMTP SSL preset", () => {
    expect(EMAIL_PROVIDER_PRESETS.qq).toEqual({
      imapHost: "imap.qq.com",
      imapPort: 993,
      smtpHost: "smtp.qq.com",
      smtpPort: 465,
    });
  });

  it("decodes UTF-8 Base64 Chinese subject, sender and body", async () => {
    const subjectB64 = Buffer.from("项目周报汇总", "utf8").toString("base64");
    const nameB64 = Buffer.from("张三", "utf8").toString("base64");
    const bodyB64 = Buffer.from("本周进度正常，请查收附件。", "utf8").toString("base64");
    const raw = Buffer.from(
      [
        `From: =?UTF-8?B?${nameB64}?= <123456@qq.com>`,
        `Subject: =?UTF-8?B?${subjectB64}?=`,
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="utf-8"',
        "Content-Transfer-Encoding: base64",
        "",
        bodyB64,
      ].join("\r\n"),
      "utf8",
    );

    const result = await extractEmailSnippet(raw);
    expect(result.subject).toBe("项目周报汇总");
    expect(result.author).toBe("张三 <123456@qq.com>");
    expect(result.body).toBe("本周进度正常，请查收附件。");
  });

  it("decodes GB18030 / GBK encoded Chinese email body and HTML-only fallback", async () => {
    // "你好QQ邮箱" in GBK: c4 e3 ba c3 51 51 d3 ca cf e4
    const gbkBytes = Buffer.from("c4e3bac35151d3cacfe4", "hex");
    const raw = Buffer.concat([
      Buffer.from(
        [
          "From: sender@qq.com",
          "Subject: Test GBK",
          "MIME-Version: 1.0",
          'Content-Type: text/html; charset="gbk"',
          "Content-Transfer-Encoding: 8bit",
          "",
          "<html><head><style>body{color:red;}</style></head><body><p>",
        ].join("\r\n"),
        "ascii",
      ),
      gbkBytes,
      Buffer.from("</p></body></html>", "ascii"),
    ]);

    const result = await extractEmailSnippet(raw);
    expect(result.body).toContain("你好QQ邮箱");
    expect(result.body).not.toContain("color:red");
  });
});
