export interface MemoryIndex {
  upsert(id: string, text: string): Promise<void>;
  query(text: string, limit: number): Promise<string[]>;
  remove(ids: string[]): Promise<void>;
}

export const EMBEDDING_MODEL = "@cf/baai/bge-m3";

export function vectorIndex(ai: Ai, index: VectorizeIndex, agentName: string): MemoryIndex {
  let namespace: Promise<string> | undefined;
  function partition() {
    namespace ??= crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(agentName))
      .then((hash) =>
        Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join(""),
      );
    return namespace;
  }
  async function embed(text: string): Promise<number[]> {
    const result = await ai.run(EMBEDDING_MODEL, { text: [text] });
    const vector = "data" in result ? result.data?.[0] : undefined;
    if (vector?.length !== 1024 || !vector.every(Number.isFinite)) {
      throw new Error("嵌入向量格式不正确");
    }
    return vector;
  }
  return {
    async upsert(id, text) {
      const [values, ns] = await Promise.all([embed(text), partition()]);
      await index.upsert([{ id, values, namespace: ns, metadata: { memoryId: id } }]);
    },
    async query(text, limit) {
      const [values, ns] = await Promise.all([embed(text), partition()]);
      const result = await index.query(values, { namespace: ns, topK: limit });
      return result.matches.map((match) => match.id);
    },
    async remove(ids) {
      for (let i = 0; i < ids.length; i += 100) {
        await index.deleteByIds(ids.slice(i, i + 100));
      }
    },
  };
}
