/**
 * 信封加密：主密钥锁住每个用户的数据密钥（DEK），DEK 再锁住 API Key 这类机密。
 *
 * - 主密钥 MASTER_KEY：32 字节，base64，放在 Workers Secret。
 * - DEK：每个用户一把，32 字节随机数。用主密钥加密后存在他的 UserDO 里。
 * - 算法都是 AES-GCM（WebCrypto 自带）。每次加密用新的 12 字节随机 IV。
 *
 * 密文格式：`v1.<iv base64>.<密文 base64>`。带版本号，以后换算法也认得出旧数据。
 * 只用 WebCrypto，Worker 和 Node（测试）里都能跑。
 */

const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function importAesKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (raw.length !== KEY_BYTES) throw new Error(`密钥长度必须是 ${KEY_BYTES} 字节`);
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function seal(key: CryptoKey, plain: Uint8Array<ArrayBuffer>): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return `${VERSION}.${toBase64(iv)}.${toBase64(cipher)}`;
}

async function open(key: CryptoKey, sealed: string): Promise<Uint8Array<ArrayBuffer>> {
  const [version, iv, cipher] = sealed.split(".");
  if (version !== VERSION || !iv || !cipher) throw new Error("认不出的密文格式");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv) },
    key,
    fromBase64(cipher),
  );
  return new Uint8Array(plain);
}

/** 读入主密钥。格式不对直接报错，宁可启动失败也别用错的密钥加密。 */
export function importMasterKey(base64: string | undefined): Promise<CryptoKey> {
  if (!base64) throw new Error("没有配置 MASTER_KEY");
  return importAesKey(fromBase64(base64));
}

/** 给新用户生成一把 DEK，返回「用主密钥加密后的 DEK」，存起来用。 */
export async function createWrappedDek(master: CryptoKey): Promise<string> {
  const dek = new Uint8Array(KEY_BYTES);
  crypto.getRandomValues(dek);
  return seal(master, dek);
}

/** 把存着的 DEK 解开，拿去加解密这个用户的机密。 */
export async function unwrapDek(master: CryptoKey, wrapped: string): Promise<CryptoKey> {
  return importAesKey(await open(master, wrapped));
}

export async function encryptSecret(dek: CryptoKey, secret: string): Promise<string> {
  // 复制一份：TextEncoder 返回的类型太宽，WebCrypto 的类型定义不认。
  return seal(dek, new Uint8Array(new TextEncoder().encode(secret)));
}

export async function decryptSecret(dek: CryptoKey, sealed: string): Promise<string> {
  return new TextDecoder().decode(await open(dek, sealed));
}

/**
 * 界面上显示的 Key 提示：保留常见前缀和最后 4 位，比如 "sk-…abcd"。
 * 没有前缀的就只显示 "…abcd"。
 */
export function keyHint(apiKey: string): string {
  const key = apiKey.trim();
  const prefix = /^[a-z]{2,4}-/i.exec(key)?.[0] ?? "";
  return `${prefix}…${key.slice(-4)}`;
}
