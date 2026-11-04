import { describe, expect, it } from "vitest";
import {
  createWrappedDek,
  decryptSecret,
  encryptSecret,
  importMasterKey,
  keyHint,
  unwrapDek,
} from "../src/crypto/envelope.ts";

const masterB64 = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const otherB64 = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
const SECRET = ["s", "k-test-0123456789abcd"].join("");

describe("信封加密", () => {
  it("用主密钥锁 DEK，DEK 锁机密，解得回来", async () => {
    const master = await importMasterKey(masterB64);
    const wrapped = await createWrappedDek(master);
    const dek = await unwrapDek(master, wrapped);
    const sealed = await encryptSecret(dek, SECRET);

    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("0123456789");
    expect(await decryptSecret(dek, sealed)).toBe(SECRET);
  });

  it("同一个机密加密两次，密文不一样（每次新 IV）", async () => {
    const master = await importMasterKey(masterB64);
    const dek = await unwrapDek(master, await createWrappedDek(master));
    expect(await encryptSecret(dek, SECRET)).not.toBe(await encryptSecret(dek, SECRET));
  });

  it("换了主密钥就解不开 DEK", async () => {
    const wrapped = await createWrappedDek(await importMasterKey(masterB64));
    await expect(unwrapDek(await importMasterKey(otherB64), wrapped)).rejects.toThrow();
  });

  it("密文被改过就解不开（AES-GCM 自带完整性校验）", async () => {
    const master = await importMasterKey(masterB64);
    const dek = await unwrapDek(master, await createWrappedDek(master));
    const sealed = await encryptSecret(dek, SECRET);
    const [v, iv, c] = sealed.split(".");
    const tampered = `${v}.${iv}.${c?.startsWith("A") ? `B${c.slice(1)}` : `A${c?.slice(1)}`}`;
    await expect(decryptSecret(dek, tampered)).rejects.toThrow();
  });

  it("主密钥没配或长度不对，直接报错", async () => {
    await expect(async () => importMasterKey(undefined)).rejects.toThrow("MASTER_KEY");
    await expect(importMasterKey(btoa("short"))).rejects.toThrow("32");
  });
});

describe("Key 提示", () => {
  it("保留常见前缀和最后 4 位", () => {
    expect(keyHint(SECRET)).toBe("sk-…abcd");
    expect(keyHint("  re_live_9f8e7d6c ")).toBe("…7d6c");
    expect(keyHint("AIzaSyD-whatever-1234")).toBe("…1234");
  });
});
