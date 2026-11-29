import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "./app";

describe("DOJS API endpoints and RBAC", () => {
  const app = createApp();

  it("reports healthy PostgreSQL and Redis readiness at /api/v1/health", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.postgres).toBe(true);
    expect(res.body.data.redis).toBe(true);
  });

  it("enforces authentication on protected routes and authenticates seeded admin", async () => {
    const unauth = await request(app).get("/api/v1/workflows");
    expect(unauth.status).toBe(401);

    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@dojs.local", password: "DojsAdmin!2026" });
    expect(login.status).toBe(200);
    expect(login.body.data.accessToken).toBeTruthy();
    expect(login.body.data.user.role).toBe("ADMIN");

    const token = login.body.data.accessToken as string;
    const wf = await request(app)
      .get("/api/v1/workflows")
      .set("Authorization", `Bearer ${token}`);
    expect(wf.status).toBe(200);
    expect(Array.isArray(wf.body.data)).toBe(true);
    expect(wf.body.data.some((w: { slug: string }) => w.slug === "monthly-report-generation")).toBe(true);
  });

  it("rejects cyclic DAG definitions with 400", async () => {
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@dojs.local", password: "DojsAdmin!2026" });
    const token = login.body.data.accessToken as string;

    const badWf = await request(app)
      .post("/api/v1/workflows")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Invalid Cyclic Pipeline",
        nodes: [
          { nodeKey: "step_a", label: "Step A", handler: "noop" },
          { nodeKey: "step_b", label: "Step B", handler: "noop" },
        ],
        edges: [
          { upstreamKey: "step_a", downstreamKey: "step_b" },
          { upstreamKey: "step_b", downstreamKey: "step_a" },
        ],
      });

    expect(badWf.status).toBe(400);
    expect(badWf.body.ok).toBe(false);
    expect(badWf.body.error.code).toBe("INVALID_DAG");
  });

  it("enforces VIEWER read-only RBAC against trigger mutations", async () => {
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "viewer@dojs.local", password: "DojsViewer!2026" });
    const viewerToken = login.body.data.accessToken as string;

    const createRes = await request(app)
      .post("/api/v1/jobs")
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ name: "Unauthorized Job", handler: "noop" });

    expect(createRes.status).toBe(403);
    expect(createRes.body.error.code).toBe("FORBIDDEN");
  });
});
