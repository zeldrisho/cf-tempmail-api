const jsonContent = (schema: unknown) => ({
  "application/json": { schema },
});

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "cf-tempmail-api",
    version: "1.0.0",
    description: "Headless disposable email API on Cloudflare Workers, D1, and Email Routing.",
  },
  servers: [{ url: "/" }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description:
          "Required for /api/* when API_KEY is configured. If API_KEY is unset, /api/* fails closed with 503 unless ALLOW_PUBLIC_API is enabled.",
      },
    },
    schemas: {
      Message: {
        type: "object",
        required: ["id", "recipient", "sender", "subject", "created_at"],
        properties: {
          id: { type: "string" },
          recipient: { type: "string" },
          sender: { type: "string" },
          subject: { type: "string" },
          text_body: { type: ["string", "null"] },
          html_body: { type: ["string", "null"] },
          created_at: { type: "integer", description: "Unix timestamp in milliseconds" },
        },
      },
      Health: {
        type: "object",
        required: ["status", "service", "timestamp"],
        properties: {
          status: { type: "string" },
          service: { type: "string" },
          timestamp: { type: "integer" },
        },
      },
      GeneratedAddress: {
        type: "object",
        required: ["address", "local", "domain"],
        properties: {
          address: { type: "string" },
          local: { type: "string" },
          domain: { type: "string" },
        },
      },
      MessageList: {
        type: "object",
        required: ["address", "count", "messages"],
        properties: {
          address: { type: "string" },
          count: { type: "integer" },
          messages: { type: "array", items: { $ref: "#/components/schemas/Message" } },
        },
      },
      DeletedMessage: {
        type: "object",
        required: ["id", "deleted"],
        properties: {
          id: { type: "string" },
          deleted: { type: "integer" },
        },
      },
      DeletedInbox: {
        type: "object",
        required: ["address", "deleted"],
        properties: {
          address: { type: "string" },
          deleted: { type: "integer" },
        },
      },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: { type: "string" },
          code: { type: "string" },
        },
      },
    },
  },
  // Model bearer auth as optional: generated clients work with both open and
  // key-protected deployments. See securitySchemes.bearerAuth for the
  // deployment-dependent requirement and fail-closed behavior.
  security: [{}, { bearerAuth: [] }],
  paths: {
    "/health": {
      get: {
        summary: "Public health check",
        security: [],
        responses: {
          "200": {
            description: "Service is healthy",
            content: jsonContent({ $ref: "#/components/schemas/Health" }),
          },
        },
      },
    },
    "/openapi.json": {
      get: {
        summary: "Public OpenAPI document",
        security: [],
        responses: {
          "200": {
            description: "OpenAPI 3.1 document",
            content: jsonContent({ type: "object", additionalProperties: true }),
          },
        },
      },
    },
    "/api/generate": {
      get: {
        summary: "Generate a random disposable email address",
        parameters: [
          {
            name: "domain",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "Domain to use. Falls back to DEFAULT_DOMAIN.",
          },
        ],
        responses: {
          "200": {
            description: "Generated address",
            content: jsonContent({ $ref: "#/components/schemas/GeneratedAddress" }),
          },
          "400": {
            description: "No or invalid domain configured",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "401": {
            description: "Unauthorized",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "503": {
            description: "API_KEY is not configured and open mode is disabled",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
        },
      },
    },
    "/api/messages/{address}": {
      get: {
        summary: "List recent messages for an inbox",
        parameters: [
          { name: "address", in: "path", required: true, schema: { type: "string" } },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
            description:
              "Maximum number of messages to return; values above 100 are rejected. Results are also capped by a 10 MiB response-size budget so the newest messages are returned first.",
          },
        ],
        responses: {
          "200": {
            description: "Message list",
            content: jsonContent({ $ref: "#/components/schemas/MessageList" }),
          },
          "400": {
            description: "Invalid inbox address or limit",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "401": {
            description: "Unauthorized",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "503": {
            description: "API_KEY is not configured and open mode is disabled",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
        },
      },
      delete: {
        summary: "Delete a single message by id",
        description: "The path parameter is the message id (same route shape as the inbox list).",
        parameters: [
          {
            name: "address",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Message id",
          },
        ],
        responses: {
          "200": {
            description: "Deleted message",
            content: jsonContent({ $ref: "#/components/schemas/DeletedMessage" }),
          },
          "400": {
            description: "Invalid id",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "401": {
            description: "Unauthorized",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "404": {
            description: "Message not found",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "503": {
            description: "API_KEY is not configured and open mode is disabled",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
        },
      },
    },
    "/api/messages/{address}/latest": {
      get: {
        summary: "Get the newest message for an inbox",
        parameters: [
          { name: "address", in: "path", required: true, schema: { type: "string" } },
          {
            name: "wait",
            in: "query",
            required: false,
            schema: { type: "number", minimum: 0, default: 0 },
            description:
              "Long-poll for this many seconds. Fractions are rounded down and values above 25 are clamped to 25.",
          },
          {
            name: "since",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            description:
              "Only consider messages created after this Unix millisecond timestamp; with wait, polls for a newer message.",
          },
        ],
        responses: {
          "200": {
            description: "Newest message",
            content: jsonContent({ $ref: "#/components/schemas/Message" }),
          },
          "400": {
            description: "Invalid inbox address, wait, or since parameter",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "401": {
            description: "Unauthorized",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "404": {
            description: "No message available",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "503": {
            description: "API_KEY is not configured and open mode is disabled",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
        },
      },
    },
    "/api/messages": {
      delete: {
        summary: "Clear an inbox by address",
        parameters: [{ name: "address", in: "query", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Deleted count",
            content: jsonContent({ $ref: "#/components/schemas/DeletedInbox" }),
          },
          "400": {
            description: "Missing address",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "401": {
            description: "Unauthorized",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
          "503": {
            description: "API_KEY is not configured and open mode is disabled",
            content: jsonContent({ $ref: "#/components/schemas/Error" }),
          },
        },
      },
    },
  },
} as const;
