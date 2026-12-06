import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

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
      throw new Error("无法读取笔记 AI 钥匙串，请检查系统授权");
    }
  }

  async write(account: string, value: string): Promise<void> {
    const quote = (text: string) => {
      if (/[\r\n\0]/.test(text)) throw new Error("密钥和连接信息不能包含换行");
      return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
    };
    const command = `add-generic-password -U -s ${quote(this.service)} -a ${quote(account)} -w ${quote(value)}\n`;
    await new Promise<void>((resolve, reject) => {
      const child = spawn("/usr/bin/security", ["-i"], { stdio: ["pipe", "ignore", "ignore"] });
      const fail = () => reject(new Error("无法保存笔记 AI 密钥"));
      child.on("error", fail);
      child.stdin.on("error", fail);
      child.on("close", (code) => (code === 0 ? resolve() : fail()));
      child.stdin.end(command);
    });
    if ((await this.read(account)) !== value) throw new Error("笔记 AI 密钥没有保存成功");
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
      throw new Error("无法清除 AI 密钥，请检查系统授权");
    }
  }
}
