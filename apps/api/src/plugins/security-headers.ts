import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

const HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export const securityHeadersPlugin = fp(async (app: FastifyInstance) => {
  app.addHook("onSend", async (_req, reply, payload) => {
    for (const [key, value] of Object.entries(HEADERS)) {
      if (!reply.getHeader(key)) reply.header(key, value);
    }
    return payload;
  });
});
