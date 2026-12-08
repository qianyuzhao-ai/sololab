import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mt } from "./i18n/index.ts";

const exec = promisify(execFile);

export interface NotesAISecrets {
  read(account: string): Promise<string | undefined>;
  write(account: string, value: string): Promise<void>;
  delete?(account: string): Promise<void>;
}

/** 密钥通过 stdin 写入 security，避免出现在进程命令行参数中。 */
export class NotesAIKeychain implements NotesAISecrets {
  private readonly service: string;
  constructor(service: string) {
    this.service = service;
  }

  async read(account: string): Promise<string | undefined> {
    try {
      const result = await exec("/usr/bin/security", [
        "find-generic-password",
        "-s",
        this.service,
        "-a",
        account,
        "-w",
      ]);
      return result.stdout.trim();
    } catch (error) {
      if ((error as { code?: number }).code === 44) return undefined;
      throw new Error(mt("notesAi.keychainReadFailed"));
    }
  }

  async write(account: string, value: string): Promise<void> {
    const quote = (text: string) => {
      if (/[\r\n\0]/.test(text)) throw new Error(mt("notesAi.keychainNewline"));
      return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
    };
    const command = `add-generic-password -U -s ${quote(this.service)} -a ${quote(account)} -w ${quote(value)}\n`;
    await new Promise<void>((resolve, reject) => {
      const child = spawn("/usr/bin/security", ["-i"], { stdio: ["pipe", "ignore", "ignore"] });
      const fail = () => reject(new Error(mt("notesAi.keychainWriteFailed")));
      child.on("error", fail);
      child.stdin.on("error", fail);
      child.on("close", (code) => (code === 0 ? resolve() : fail()));
      child.stdin.end(command);
    });
    if ((await this.read(account)) !== value) throw new Error(mt("notesAi.keychainVerifyFailed"));
  }

  async delete(account: string): Promise<void> {
    try {
      await exec("/usr/bin/security", [
        "delete-generic-password",
        "-s",
        this.service,
        "-a",
        account,
      ]);
    } catch (error) {
      if ((error as { code?: number }).code === 44) return;
      throw new Error(mt("notesAi.keychainDeleteFailed"));
    }
  }
}
