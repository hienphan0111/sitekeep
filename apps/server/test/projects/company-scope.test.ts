/**
 * Company pickers inside a project (docs/features/COMPANIES.md#adding-a-company).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-pcscope-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

function api(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    put: (u: string, p: unknown) => call("PUT", u, p),
    del: (u: string) => call("DELETE", u),
  };
}

type Api = ReturnType<typeof api>;
const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort();


/**
 * A project administrator who works on two customers' projects must not see one customer's companies
 * inside the other's project (Settings → Members → Companies on This Project, the pickers, writes).
 * The demo case: "Yakamoz Metro İdaresi" of project PB showed up in project PA.
 */
describe("company pickers never list another customer's companies", () => {
  let admin: Api;
  let zed: Api; // consultant: project administrator of PA and PB
  let alice: Api; // plain member of PA
  let bob: Api; // project administrator of PB only
  const co: Record<string, string> = {};
  const p: Record<string, string> = {};
  type Candidates = { scope: string; candidates: { id: string; name: string }[]; truncated: boolean };
  const candidates = async (who: Api, pid: string, q = "") => {
    const r = await who.get(`/projects/${pid}/company-candidates${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as Candidates;
  };

  it("sets up two customers and a consultant on both", async () => {
    admin = api(await login("admin@7d.test"));
    for (const name of ["Zeta Consulting", "Alfa Yapı", "Alfa Lab", "Beta İnşaat", "Yakamoz Metro İdaresi", "Lone Co"]) {
      const r = await admin.post("/companies", { name, ...(name === "Yakamoz Metro İdaresi" ? { code: "YMI" } : {}) });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      co[name] = r.body.id;
    }
    for (const [email, name, company] of [
      ["zed@z.test", "Zed", "Zeta Consulting"],
      ["alice@a.test", "Alice", "Alfa Lab"],
      ["bob@b.test", "Bob", "Beta İnşaat"],
    ] as const)
      expect((await admin.post("/users", { email, name, password: PW, companyId: co[company] })).status).toBe(200);
    for (const code of ["PA", "PB"]) p[code] = (await admin.post("/projects", { code, name: code })).body.id;
    expect((await admin.post(`/projects/${p.PA}/members`, { email: "zed@z.test", isProjectAdmin: true })).status).toBe(200);
    // Alice works on PA for Alfa Yapı (her own company is Alfa Lab).
    expect((await admin.post(`/projects/${p.PA}/members`, { email: "alice@a.test", companyId: co["Alfa Yapı"] })).status).toBe(200);
    expect((await admin.post(`/projects/${p.PB}/members`, { email: "zed@z.test", isProjectAdmin: true })).status).toBe(200);
    expect((await admin.post(`/projects/${p.PB}/members`, { email: "bob@b.test", isProjectAdmin: true })).status).toBe(200);
    expect((await admin.post(`/projects/${p.PB}/companies`, { companyId: co["Yakamoz Metro İdaresi"] })).status).toBe(200);
    zed = api(await login("zed@z.test"));
    alice = api(await login("alice@a.test"));
    bob = api(await login("bob@b.test"));
  });

  it("offers a project administrator only their own company and the project's members' companies", async () => {
    const c = await candidates(zed, p.PA!);
    expect(c.scope).toBe("company");
    // Alfa Lab: a member's own company; Zeta and Alfa Yapı are on the project already.
    expect(names(c.candidates)).toEqual(["Alfa Lab"]);
    expect(names(await candidates(bob, p.PB!).then((r) => r.candidates))).toEqual([]);
    // A search does not widen the scope.
    expect((await candidates(zed, p.PA!, "Yakamoz")).candidates).toEqual([]);
    expect((await candidates(zed, p.PA!, "YMI")).candidates).toEqual([]);
    // The project's own list.
    expect(names((await zed.get(`/projects/${p.PA}/companies`)).body)).toEqual(["Alfa Yapı", "Zeta Consulting"]);
    expect(names((await zed.get(`/companies?projectId=${p.PA}`)).body)).toEqual(["Alfa Yapı", "Zeta Consulting"]);
  });

  it("refuses another customer's company on every write, also for an administrator of both projects", async () => {
    const PA = p.PA!;
    const foreign = co["Yakamoz Metro İdaresi"]!;
    expect((await zed.post(`/projects/${PA}/companies`, { companyId: foreign })).status).toBe(400);
    expect((await zed.post(`/projects/${PA}/roles`, { name: "Dış Ekip", kind: "task_team", companyId: foreign })).status).toBe(400);
    expect((await zed.post(`/projects/${PA}/issues`, { title: "Sorun", assigneeCompanyId: foreign })).status).toBe(400);
    const aliceId = (await zed.get(`/projects/${PA}/members`)).body.find((m: { name: string }) => m.name === "Alice").userId;
    expect((await zed.patch(`/projects/${PA}/members/${aliceId}`, { companyId: foreign })).status).toBe(400);
    expect((await zed.post(`/projects/${PA}/invitations`, { email: "new@a.test", companyId: foreign })).status).toBe(400);
    // Same answer as for a company that does not exist, and for one on no project.
    expect((await zed.post(`/projects/${PA}/companies`, { companyId: co["Lone Co"] })).status).toBe(400);
    expect(names((await zed.get(`/projects/${PA}/companies`)).body)).toEqual(["Alfa Yapı", "Zeta Consulting"]);
    // A member's own company may be put on the project.
    expect((await zed.post(`/projects/${PA}/companies`, { companyId: co["Alfa Lab"] })).status).toBe(200);
    expect(names((await zed.get(`/projects/${PA}/companies`)).body)).toEqual(["Alfa Lab", "Alfa Yapı", "Zeta Consulting"]);
  });

  it("only project administrators get candidates or add companies", async () => {
    expect((await alice.get(`/projects/${p.PA}/company-candidates`)).status).toBe(403);
    expect((await alice.post(`/projects/${p.PA}/companies`, { name: "Gamma Ltd" })).status).toBe(403);
    expect((await bob.get(`/projects/${p.PA}/company-candidates`)).status).toBe(404);
  });

  it("adds a company by name: new names are created, existing ones are put on the project without saying so", async () => {
    const PA = p.PA!;
    const created = await zed.post(`/projects/${PA}/companies`, { name: "Gamma Ltd", code: "gam" });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body.find((c: { name: string }) => c.name === "Gamma Ltd").code).toBe("GAM");
    // A code another company holds is refused without naming that company.
    const taken = await zed.post(`/projects/${PA}/companies`, { name: "Delta Ltd", code: "YMI" });
    expect(taken.status).toBe(409);
    expect(taken.body.message).not.toContain("Yakamoz");
    // The same name (any case) never makes a second company and answers like a new one.
    const again = await bob.post(`/projects/${p.PB}/companies`, { name: "gamma ltd" });
    expect(again.status).toBe(200);
    const all = (await admin.get("/companies")).body as { name: string; projects: { code: string }[] }[];
    expect(all.filter((c) => c.name.toLowerCase() === "gamma ltd")).toHaveLength(1);
    expect(all.find((c) => c.name === "Gamma Ltd")!.projects.map((x) => x.code)).toEqual(["PA", "PB"]);
    // Validation: a name is required, and only one of companyId / name.
    expect((await zed.post(`/projects/${PA}/companies`, { name: " " })).status).toBe(400);
    expect((await zed.post(`/projects/${PA}/companies`, { name: "X", companyId: co["Alfa Lab"] })).status).toBe(400);
  });

  it("widens with the picker scope set by the system administrator", async () => {
    expect((await admin.put("/admin/invitations", { memberPickerScope: "projects" })).status).toBe(200);
    const c = await candidates(zed, p.PA!);
    expect(c.scope).toBe("projects");
    expect(names(c.candidates)).toEqual(["Beta İnşaat", "Yakamoz Metro İdaresi"]);
    // Bob administers only PB: nothing of PA.
    expect(names((await candidates(bob, p.PB!)).candidates)).toEqual([]);
    expect((await admin.put("/admin/invitations", { memberPickerScope: "everyone" })).status).toBe(200);
    expect(names((await candidates(bob, p.PB!)).candidates)).toContain("Lone Co");
    expect((await admin.put("/admin/invitations", { memberPickerScope: "company" })).status).toBe(200);
    expect((await zed.post(`/projects/${p.PA}/companies`, { companyId: co["Yakamoz Metro İdaresi"] })).status).toBe(400);
  });

  it("the system administrator still picks from and lists every company", async () => {
    const c = await candidates(admin, p.PA!);
    expect(c.scope).toBe("everyone");
    expect(names(c.candidates)).toEqual(["Beta İnşaat", "Lone Co", "Yakamoz Metro İdaresi"]);
    expect((await admin.get("/companies")).body).toHaveLength(7);
    expect((await admin.post(`/projects/${p.PA}/companies`, { companyId: co["Lone Co"] })).status).toBe(200);
  });
});
