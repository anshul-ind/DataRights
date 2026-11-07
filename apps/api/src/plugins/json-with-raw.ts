import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";

declare module "fastify" {
  interface FastifyRequest {
    /** Populated for `application/json` bodies when this plugin is registered. */
    rawJsonBody?: Buffer;
  }
}

/**
 * Parses JSON like the default parser but keeps the raw buffer for Stripe
 * webhook signature verification.
 */
export const jsonWithRawPlugin = fp(async (app: FastifyInstance) => {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req: FastifyRequest, body: Buffer, done) => {
      try {
        req.rawJsonBody = body;
        const text = body.toString("utf8");
        const json = text.length === 0 ? {} : JSON.parse(text);
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );
});
