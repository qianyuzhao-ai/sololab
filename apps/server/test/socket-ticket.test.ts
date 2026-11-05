import { describe, expect, it } from "vitest";
import { issueTicket, TICKET_TTL_MS, verifyTicket } from "../src/socket-ticket.ts";

const secret = "test-secret-for-ticket";

describe("WebSocket 票据", () => {
  it("签发后在有效期内能验过，拿到用户 id", async () => {
    const { ticket, expiresAt } = await issueTicket(secret, "user-1", 1000);
    expect(expiresAt).toBe(1000 + TICKET_TTL_MS);
    expect(await verifyTicket(secret, ticket, 1000 + TICKET_TTL_MS - 1)).toBe("user-1");
  });
  it("过期了就不认", async () => {
    const { ticket } = await issueTicket(secret, "user-1", 1000);
    expect(await verifyTicket(secret, ticket, 1000 + TICKET_TTL_MS)).toBeNull();
  });
  it("换了密钥、改了内容、乱写的都不认", async () => {
    const { ticket } = await issueTicket(secret, "user-1", 1000);
    expect(await verifyTicket("other-secret", ticket, 1000)).toBeNull();
    const [, sig] = ticket.split(".");
    const forged = btoa(JSON.stringify({ u: "user-2", e: 1e15 }))
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    expect(await verifyTicket(secret, `${forged}.${sig}`, 1000)).toBeNull();
    for (const bad of ["", "abc", "a.b.c", `${ticket}x`, "!!.??", "x".repeat(2000)]) {
      expect(await verifyTicket(secret, bad, 1000)).toBeNull();
    }
  });
});
