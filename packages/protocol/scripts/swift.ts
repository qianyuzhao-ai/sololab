/**
 * 把协议生成 Swift 代码，给 iOS 用。导出脚本（pnpm schema）和测试共用。
 *
 * 为什么直接读 Zod，不读导出的 JSON Schema：JSON Schema 里所有类型都是展开内联的，
 * 没有 $ref，同一个 ChatMessage 在好几处各出现一份，也没有名字。直接读 Zod 的话，
 * 导出的常量名（ChatMessage、TaskView……）就是 Swift 类型名，同一个对象只生成一次。
 *
 * 对应关系：
 * - z.object → struct（字段名照抄，不做下划线转换）
 * - z.enum → enum，多一个 unrecognized(String)：服务端加了新值不升协议版本，旧 App 不能崩
 * - z.discriminatedUnion → 带关联值的 enum，按判别字段分派，同样多一个 unrecognized
 * - z.unknown() → JSONValue；z.record(string, unknown) → [String: JSONValue]
 * - .optional() / .nullable() → Swift 可选值。nullable 的字段编码时写 null，optional 的省略
 * - 整数 → Int，其他数字 → Double；z.literal（判别字段以外的）→ 它的基础类型，构造时默认填这个值
 *
 * 没有名字的嵌套对象，用「外层类型名 + 字段名」起名，比如 UsageResponse 的 rows 元素叫 UsageResponseRows。
 */
import * as protocol from "../src/index.ts";
import { PROTOCOL_VERSION } from "../src/version.ts";

// biome-ignore lint/suspicious/noExplicitAny: 这里要读 Zod 的内部定义（_zod.def），没有公开类型
type Schema = any;

const HEADER = `// 由 packages/protocol 的 \`pnpm schema\` 自动生成，不要手改。
// 改协议改 packages/protocol/src 里的 Zod 定义，再跑 pnpm schema。
// swiftlint:disable all

import Foundation
`;

const SWIFT_KEYWORDS = new Set([
  "associatedtype",
  "class",
  "deinit",
  "enum",
  "extension",
  "func",
  "import",
  "init",
  "inout",
  "internal",
  "let",
  "operator",
  "private",
  "protocol",
  "public",
  "static",
  "struct",
  "subscript",
  "typealias",
  "var",
  "break",
  "case",
  "continue",
  "default",
  "defer",
  "do",
  "else",
  "fallthrough",
  "for",
  "guard",
  "if",
  "in",
  "repeat",
  "return",
  "switch",
  "where",
  "while",
  "as",
  "catch",
  "false",
  "is",
  "nil",
  "rethrows",
  "super",
  "self",
  "Self",
  "throw",
  "throws",
  "true",
  "try",
  "Type",
]);

function isSchema(v: unknown): v is { _zod: Schema } {
  return typeof v === "object" && v !== null && "_zod" in v;
}

function pascal(s: string): string {
  return s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join("");
}

function camel(s: string): string {
  // 全大写的（比如 USD、CNY）整个变小写，不然会变成 uSD
  if (/^[A-Z0-9_]+$/.test(s)) return camel(s.toLowerCase());
  const p = pascal(s);
  const out = p ? p[0]?.toLowerCase() + p.slice(1) : "value";
  return /^[0-9]/.test(out) ? `_${out}` : out;
}

/** 当成 Swift 标识符用时，碰上关键字加反引号。 */
function ident(name: string): string {
  return SWIFT_KEYWORDS.has(name) ? `\`${name}\`` : name;
}

function swiftString(s: string): string {
  return JSON.stringify(s);
}

/** 去掉 optional / nullable 外壳，记下有没有这两层。 */
function unwrap(s: Schema): { inner: Schema; optional: boolean; nullable: boolean } {
  let optional = false;
  let nullable = false;
  let cur = s;
  for (;;) {
    const t = cur._zod.def.type;
    if (t === "optional") optional = true;
    else if (t === "nullable") nullable = true;
    else break;
    cur = cur._zod.def.innerType;
  }
  return { inner: cur, optional, nullable };
}

function isInt(s: Schema): boolean {
  return (s._zod.def.checks ?? []).some(
    (c: Schema) => c._zod.def.format === "safeint" || c._zod.def.format === "int32",
  );
}

interface Field {
  json: string;
  swift: string;
  type: string;
  optional: boolean;
  nullable: boolean;
  /** z.unknown()：键不在时当 null。 */
  unknown: boolean;
  /** z.literal：构造时的默认值。 */
  literal?: string;
}

class Generator {
  /** Zod 对象 → Swift 类型名。导出的先登记，没名字的边走边起。 */
  private readonly names = new Map<Schema, string>();
  private readonly used = new Set<string>();
  private readonly emitted = new Set<Schema>();
  private readonly blocks = new Map<string, string>();

  constructor() {
    for (const [name, value] of Object.entries(protocol as Record<string, unknown>)) {
      if (!isSchema(value)) continue;
      const t = value._zod.def.type;
      if (t !== "object" && t !== "enum" && t !== "union") continue;
      if (this.names.has(value)) continue;
      this.names.set(value, name);
      this.used.add(name);
    }
  }

  run(): string {
    for (const [schema, name] of [...this.names].sort((a, b) => a[1].localeCompare(b[1]))) {
      this.emit(schema, name);
    }
    const body = [...this.blocks].sort((a, b) => a[0].localeCompare(b[0])).map(([, b]) => b);
    const version = `/// 当前协议版本号，跟 packages/protocol/src/version.ts 一致。\npublic let protocolVersion = ${PROTOCOL_VERSION}\n`;
    return `${HEADER}\n${version}\n${body.join("\n")}${SUPPORT}`;
  }

  /** 给没名字的对象 / 枚举 / 联合起名。 */
  private nameFor(schema: Schema, hint: string): string {
    const existing = this.names.get(schema);
    if (existing) return existing;
    let name = hint;
    for (let i = 2; this.used.has(name); i++) name = `${hint}${i}`;
    this.names.set(schema, name);
    this.used.add(name);
    return name;
  }

  /** 字段的 Swift 类型（不含可选的问号）。 */
  private typeOf(schema: Schema, hint: string): string {
    const d = schema._zod.def;
    switch (d.type) {
      case "string":
        return "String";
      case "boolean":
        return "Bool";
      case "number":
        return isInt(schema) ? "Int" : "Double";
      case "unknown":
        return "JSONValue";
      case "literal": {
        const v = d.values[0];
        return typeof v === "boolean" ? "Bool" : typeof v === "number" ? "Double" : "String";
      }
      case "array": {
        const { inner } = unwrap(d.element);
        if (unwrap(d.element).nullable) return `[${this.typeOf(inner, hint)}?]`;
        return `[${this.typeOf(inner, hint)}]`;
      }
      case "record":
        return `[String: ${this.typeOf(unwrap(d.valueType).inner, hint)}]`;
      case "object":
      case "enum":
      case "union": {
        const name = this.nameFor(schema, hint);
        this.emit(schema, name);
        return name;
      }
      default:
        throw new Error(`生成 Swift 时遇到不支持的 Zod 类型：${d.type}（${hint}）`);
    }
  }

  private emit(schema: Schema, name: string): void {
    if (this.emitted.has(schema)) return;
    this.emitted.add(schema);
    const t = schema._zod.def.type;
    if (t === "object") this.blocks.set(name, this.struct(schema, name));
    else if (t === "enum") this.blocks.set(name, this.enumeration(schema, name));
    else if (t === "union") this.blocks.set(name, this.union(schema, name));
  }

  private fields(schema: Schema, owner: string, skip?: string): Field[] {
    const out: Field[] = [];
    for (const [json, raw] of Object.entries(schema._zod.def.shape as Record<string, Schema>)) {
      if (json === skip) continue;
      const { inner, optional, nullable } = unwrap(raw);
      const d = inner._zod.def;
      const field: Field = {
        json,
        swift: camel(json) === json ? json : camel(json),
        type: this.typeOf(inner, `${owner}${pascal(json)}`),
        optional,
        nullable,
        unknown: d.type === "unknown",
      };
      if (d.type === "literal") {
        const v = d.values[0];
        field.literal = typeof v === "string" ? swiftString(v) : String(v);
      }
      out.push(field);
    }
    return out;
  }

  /**
   * tag：联合类型的成员才有。判别字段（比如 type: "tool"）不存成属性，编码时自己写上常量。
   * 这样不管是放在联合类型里，还是单独当字段用（比如 ServerChatTool.part 直接是 ToolPart），编出来都带 type。
   */
  private struct(schema: Schema, name: string, tag?: { key: string; value: string }): string {
    const fields = this.fields(schema, name, tag?.key);
    const writeTag = tag
      ? [
          "        var tag = encoder.container(keyedBy: DiscriminatorKey.self)",
          `        try tag.encode(${tag.value}, forKey: DiscriminatorKey(${swiftString(tag.key)}))`,
        ]
      : [];
    const isOptional = (f: Field) => f.optional || f.nullable || f.unknown;
    const decl = (f: Field) =>
      `    public var ${ident(f.swift)}: ${f.type}${isOptional(f) && !f.unknown ? "?" : ""}`;
    const param = (f: Field) => {
      const type = `${f.type}${isOptional(f) && !f.unknown ? "?" : ""}`;
      const def = f.literal
        ? ` = ${f.literal}`
        : f.unknown
          ? " = .null"
          : isOptional(f)
            ? " = nil"
            : "";
      return `${ident(f.swift)}: ${type}${def}`;
    };
    const lines: string[] = [];
    lines.push(`public struct ${name}: Codable, Hashable, Sendable {`);
    for (const f of fields) lines.push(decl(f));
    lines.push("");
    lines.push(`    public init(${fields.map(param).join(", ")}) {`);
    for (const f of fields) lines.push(`        self.${f.swift} = ${ident(f.swift)}`);
    lines.push("    }");
    lines.push("");
    if (fields.length === 0) {
      lines.push("    public init(from decoder: any Decoder) throws {}");
      if (writeTag.length > 0) {
        lines.push("");
        lines.push("    public func encode(to encoder: any Encoder) throws {");
        lines.push(...writeTag);
        lines.push("    }");
      } else {
        lines.push("    public func encode(to encoder: any Encoder) throws {}");
      }
    } else {
      lines.push("    private enum CodingKeys: String, CodingKey {");
      for (const f of fields) {
        lines.push(
          f.swift === f.json
            ? `        case ${ident(f.swift)}`
            : `        case ${ident(f.swift)} = ${swiftString(f.json)}`,
        );
      }
      lines.push("    }");
      lines.push("");
      lines.push("    public init(from decoder: any Decoder) throws {");
      lines.push("        let c = try decoder.container(keyedBy: CodingKeys.self)");
      for (const f of fields) {
        const key = `.${ident(f.swift)}`;
        if (f.unknown) {
          lines.push(
            `        self.${f.swift} = try c.decodeIfPresent(JSONValue.self, forKey: ${key}) ?? .null`,
          );
        } else if (isOptional(f)) {
          lines.push(
            `        self.${f.swift} = try c.decodeIfPresent(${f.type}.self, forKey: ${key})`,
          );
        } else {
          lines.push(`        self.${f.swift} = try c.decode(${f.type}.self, forKey: ${key})`);
        }
      }
      lines.push("    }");
      lines.push("");
      lines.push("    public func encode(to encoder: any Encoder) throws {");
      lines.push(...writeTag);
      lines.push("        var c = encoder.container(keyedBy: CodingKeys.self)");
      for (const f of fields) {
        const key = `.${ident(f.swift)}`;
        if (f.nullable && !f.optional) {
          // nullable 的字段必须出现，没有值就写 null
          lines.push(`        try c.encode(self.${f.swift}, forKey: ${key})`);
        } else if (isOptional(f) && !f.unknown) {
          lines.push(`        try c.encodeIfPresent(self.${f.swift}, forKey: ${key})`);
        } else {
          lines.push(`        try c.encode(self.${f.swift}, forKey: ${key})`);
        }
      }
      lines.push("    }");
    }
    lines.push("}");
    return `${lines.join("\n")}\n`;
  }

  private enumeration(schema: Schema, name: string): string {
    const values = Object.values(schema._zod.def.entries as Record<string, string>);
    const cases = values.map((v) => ({ raw: v, swift: camel(v) }));
    const lines: string[] = [];
    lines.push("/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。");
    lines.push(
      `public enum ${name}: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {`,
    );
    for (const c of cases) lines.push(`    case ${ident(c.swift)}`);
    lines.push("    case unrecognized(String)");
    lines.push("");
    lines.push(
      `    public static let allCases: [${name}] = [${cases.map((c) => `.${ident(c.swift)}`).join(", ")}]`,
    );
    lines.push("");
    lines.push("    public init(rawValue: String) {");
    lines.push("        switch rawValue {");
    for (const c of cases)
      lines.push(`        case ${swiftString(c.raw)}: self = .${ident(c.swift)}`);
    lines.push("        default: self = .unrecognized(rawValue)");
    lines.push("        }");
    lines.push("    }");
    lines.push("");
    lines.push("    public var rawValue: String {");
    lines.push("        switch self {");
    for (const c of cases) lines.push(`        case .${ident(c.swift)}: ${swiftString(c.raw)}`);
    lines.push("        case .unrecognized(let raw): raw");
    lines.push("        }");
    lines.push("    }");
    lines.push("");
    lines.push("    public init(from decoder: any Decoder) throws {");
    lines.push(
      "        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))",
    );
    lines.push("    }");
    lines.push("");
    lines.push("    public func encode(to encoder: any Encoder) throws {");
    lines.push("        var c = encoder.singleValueContainer()");
    lines.push("        try c.encode(rawValue)");
    lines.push("    }");
    lines.push("}");
    return `${lines.join("\n")}\n`;
  }

  private union(schema: Schema, name: string): string {
    const d = schema._zod.def;
    const key: string = d.discriminator;
    if (!key) throw new Error(`${name} 不是 discriminatedUnion，生成不了 Swift`);
    const options = (d.options as Schema[]).map((o) => {
      const lit = o._zod.def.shape[key]._zod.def.values[0] as string | boolean;
      const caseName =
        typeof lit === "boolean" ? `${camel(key)}${lit ? "True" : "False"}` : camel(lit);
      const typeName = this.names.get(o) ?? this.nameFor(o, `${name}${pascal(String(caseName))}`);
      this.emitted.add(o);
      const value = typeof lit === "boolean" ? String(lit) : swiftString(lit);
      this.blocks.set(typeName, this.struct(o, typeName, { key, value }));
      return { lit, caseName, typeName };
    });
    const boolKey = typeof options[0]?.lit === "boolean";
    const lines: string[] = [];
    lines.push(`/// 按 \`${key}\` 字段区分。不认识的类型会落到 unrecognized，不会解码失败。`);
    lines.push(`public enum ${name}: Codable, Hashable, Sendable {`);
    for (const o of options) lines.push(`    case ${ident(o.caseName)}(${o.typeName})`);
    lines.push(boolKey ? "    case unrecognized" : "    case unrecognized(type: String)");
    lines.push("");
    lines.push("    public init(from decoder: any Decoder) throws {");
    lines.push("        let c = try decoder.container(keyedBy: DiscriminatorKey.self)");
    if (boolKey) {
      lines.push(
        `        switch try c.decodeIfPresent(Bool.self, forKey: DiscriminatorKey(${swiftString(key)})) {`,
      );
      for (const o of options)
        lines.push(
          `        case ${o.lit}: self = .${ident(o.caseName)}(try ${o.typeName}(from: decoder))`,
        );
      lines.push("        default: self = .unrecognized");
    } else {
      lines.push(
        `        let type = try c.decode(String.self, forKey: DiscriminatorKey(${swiftString(key)}))`,
      );
      lines.push("        switch type {");
      for (const o of options)
        lines.push(
          `        case ${swiftString(String(o.lit))}: self = .${ident(o.caseName)}(try ${o.typeName}(from: decoder))`,
        );
      lines.push("        default: self = .unrecognized(type: type)");
    }
    lines.push("        }");
    lines.push("    }");
    lines.push("");
    lines.push("    public func encode(to encoder: any Encoder) throws {");
    lines.push("        switch self {");
    for (const o of options) {
      // 成员自己会写判别字段
      lines.push(`        case .${ident(o.caseName)}(let value): try value.encode(to: encoder)`);
    }
    if (boolKey) {
      lines.push("        case .unrecognized:");
      lines.push(
        `            throw EncodingError.invalidValue(self, .init(codingPath: encoder.codingPath, debugDescription: "unrecognized 不能编码"))`,
      );
    } else {
      lines.push("        case .unrecognized(let type):");
      lines.push("            var c = encoder.container(keyedBy: DiscriminatorKey.self)");
      lines.push(`            try c.encode(type, forKey: DiscriminatorKey(${swiftString(key)}))`);
    }
    lines.push("        }");
    lines.push("    }");
    lines.push("}");
    return `${lines.join("\n")}\n`;
  }
}

const SUPPORT = `
/// 联合类型用来读写判别字段（比如 type）的键。
struct DiscriminatorKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init(_ string: String) { stringValue = string }
    init?(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}
`;

/** 生成完整的 Swift 文件内容。 */
export function buildSwift(): string {
  return new Generator().run();
}

/** Swift 代码输出到 iOS 工程的哪个文件。 */
export const SWIFT_OUT = new URL(
  "../../../apps/ios/SoloLabKit/Sources/SoloLabProtocol/Generated/Protocol.swift",
  import.meta.url,
);
