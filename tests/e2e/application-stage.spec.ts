import { expect, test, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

const adminEmail = process.env.ADMIN_EMAIL || "admin@example.com.au";
const adminPassword = process.env.ADMIN_PASSWORD || "ChangeMeNow123";

const uniqueEmail = (prefix: string) => `${prefix}-${Date.now()}-${Math.round(Math.random() * 100_000)}@example.com`;

const signIn = async (page: Page, email: string, password: string) => {
  await page.getByPlaceholder("admin@example.com.au").fill(email);
  await page.getByPlaceholder("Account password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};

const expandCard = async (card: Locator) => {
  const summary = card.locator(".application-summary");
  await expect(summary).toBeVisible();
  if ((await summary.getAttribute("aria-expanded")) !== "true") {
    await summary.click();
  }
  await expect(summary).toHaveAttribute("aria-expanded", "true");
};

const queryDatabase = async <T>(sql: string, values: unknown[]): Promise<T[]> => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query<T>(sql, values);
    return result.rows;
  } finally {
    await client.end();
  }
};

const seedJob = async ({
  userId,
  jobTitle,
  analysisKind
}: {
  userId: number;
  jobTitle: string;
  analysisKind: "application" | "candidate_assessment";
}): Promise<number> => {
  const rows = await queryDatabase<{ id: string }>(
    `INSERT INTO jobs (
      user_id,
      analysis_kind,
      status,
      application_date,
      job_title,
      job_description,
      resume_file_name,
      character_count,
      chunk_count
    ) VALUES ($1, $2, 'completed', '2026-06-14', $3, 'Manage client intake and appointment scheduling.', 'stage-resume.md', 2400, 1)
    RETURNING id`,
    [userId, analysisKind, jobTitle]
  );
  return Number(rows[0]?.id ?? 0);
};

test("lets only admins move an application through the named stages", async ({ request }) => {
  test.skip(!process.env.DATABASE_URL, "DATABASE_URL is required to seed applications.");

  const candidatePassword = "SecurePass123";
  const candidateRegistration = await request.post("/api/register", {
    data: {
      name: "Stage Candidate",
      email: uniqueEmail("e2e-stage-candidate"),
      password: candidatePassword,
      passwordConfirmation: candidatePassword
    }
  });
  expect(candidateRegistration.status()).toBe(201);
  const candidateSession = await candidateRegistration.json();

  const adminLogin = await request.post("/api/login", {
    data: { email: adminEmail, password: adminPassword }
  });
  expect(adminLogin.status()).toBe(200);
  const adminSession = await adminLogin.json();
  const adminHeaders = { Authorization: `Bearer ${adminSession.token}` };

  const jobTitle = `Stage Pipeline Application ${Date.now()}`;
  const applicationId = await seedJob({
    userId: candidateSession.user.id,
    jobTitle,
    analysisKind: "application"
  });
  const assessmentId = await seedJob({
    userId: candidateSession.user.id,
    jobTitle: `${jobTitle} Assessment`,
    analysisKind: "candidate_assessment"
  });
  const stageUrl = (jobId: number) => `/api/admin/jobs/${jobId}/stage`;

  const anonymous = await request.patch(stageUrl(applicationId), { data: { stage: "shortlisted" } });
  expect(anonymous.status()).toBe(401);

  const asCandidate = await request.patch(stageUrl(applicationId), {
    headers: { Authorization: `Bearer ${candidateSession.token}` },
    data: { stage: "shortlisted" }
  });
  expect(asCandidate.status()).toBe(403);

  const missing = await request.patch(stageUrl(999_999_999), {
    headers: adminHeaders,
    data: { stage: "shortlisted" }
  });
  expect(missing.status()).toBe(404);

  const unknownStage = await request.patch(stageUrl(applicationId), {
    headers: adminHeaders,
    data: { stage: "hired" }
  });
  expect(unknownStage.status()).toBe(400);

  const assessmentStage = await request.patch(stageUrl(assessmentId), {
    headers: adminHeaders,
    data: { stage: "shortlisted" }
  });
  expect(assessmentStage.status()).toBe(400);

  const stages = ["shortlisted", "interviewed", "offered", "rejected", "received"];
  const expectedEvents: Array<{ from_stage: string; to_stage: string; changed_by_user_id: number; has_created_at: boolean }> = [];
  for (const [index, stage] of stages.entries()) {
    const response = await request.patch(stageUrl(applicationId), {
      headers: adminHeaders,
      data: { stage }
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).job.applicationStage).toBe(stage);
    expect(await queryDatabase("SELECT application_stage FROM jobs WHERE id = $1", [applicationId])).toEqual([
      { application_stage: stage }
    ]);

    expectedEvents.push({
      from_stage: index === 0 ? "received" : stages[index - 1],
      to_stage: stage,
      changed_by_user_id: adminSession.user.id,
      has_created_at: true
    });
    expect(
      await queryDatabase(
        "SELECT from_stage, to_stage, changed_by_user_id::int AS changed_by_user_id, created_at IS NOT NULL AS has_created_at FROM application_stage_events WHERE job_id = $1 ORDER BY id",
        [applicationId]
      )
    ).toEqual(expectedEvents);
  }

  const unchanged = await request.patch(stageUrl(applicationId), {
    headers: adminHeaders,
    data: { stage: "received" }
  });
  expect(unchanged.status()).toBe(200);
  expect((await unchanged.json()).job.applicationStage).toBe("received");
  expect(
    (
      await queryDatabase<{ count: string }>(
        "SELECT count(*)::text AS count FROM application_stage_events WHERE job_id = $1",
        [applicationId]
      )
    )[0]?.count
  ).toBe(String(stages.length));

  expect(
    await queryDatabase("SELECT application_stage FROM jobs WHERE id = $1", [assessmentId])
  ).toEqual([{ application_stage: "received" }]);
  expect(
    await queryDatabase("SELECT id FROM application_stage_events WHERE job_id = $1", [assessmentId])
  ).toEqual([]);
});

test("shows the application stage to admins and candidates", async ({ page, request }) => {
  test.skip(!process.env.DATABASE_URL, "DATABASE_URL is required to seed applications.");

  const candidateEmail = uniqueEmail("e2e-stage-ui");
  const candidatePassword = "SecurePass123";
  const registration = await request.post("/api/register", {
    data: {
      name: "Stage UI Candidate",
      email: candidateEmail,
      password: candidatePassword,
      passwordConfirmation: candidatePassword
    }
  });
  expect(registration.status()).toBe(201);
  const candidateSession = await registration.json();

  const jobTitle = `Stage UI Application ${Date.now()}`;
  const assessmentTitle = `${jobTitle} Assessment`;
  await seedJob({ userId: candidateSession.user.id, jobTitle, analysisKind: "application" });
  await seedJob({ userId: candidateSession.user.id, jobTitle: assessmentTitle, analysisKind: "candidate_assessment" });

  const searchInput = () =>
    page.getByPlaceholder("client intake, phone triage, animal handling, veterinary technician...");

  await page.goto("/");
  await signIn(page, adminEmail, adminPassword);
  await expect(page.getByRole("heading", { name: "Applications", exact: true })).toBeVisible();
  await searchInput().fill(jobTitle);

  const applicationCard = page
    .locator(".application-card")
    .filter({ has: page.getByText(jobTitle, { exact: true }) });
  const assessmentCard = page
    .locator(".application-card")
    .filter({ has: page.getByText(assessmentTitle, { exact: true }) });

  await expect(applicationCard.locator(".application-summary")).toContainText("Received");
  await expect(assessmentCard.locator(".application-summary")).toContainText("Candidate assessment");
  await expect(assessmentCard.locator(".application-summary")).not.toContainText("Received");

  await expandCard(assessmentCard);
  await expect(assessmentCard.getByRole("heading", { name: "Hiring stage" })).toHaveCount(0);

  await expandCard(applicationCard);
  await expect(applicationCard.getByRole("heading", { name: "Hiring stage" })).toBeVisible();
  await applicationCard.getByLabel("Stage").selectOption("shortlisted");
  await applicationCard.getByRole("button", { name: "Save stage" }).click();
  await expect(applicationCard.getByText("Saved", { exact: true })).toBeVisible();
  await expect(applicationCard.locator(".application-summary")).toContainText("Shortlisted");
  await expect(applicationCard.locator(".stage-timeline")).toContainText("Received → Shortlisted");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Applications", exact: true })).toBeVisible();
  await searchInput().fill(jobTitle);
  await expect(
    page.locator(".application-card").filter({ hasText: jobTitle }).locator(".application-summary").first()
  ).toContainText("Shortlisted");

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, candidateEmail, candidatePassword);
  await expect(page.getByRole("heading", { name: "My Applications" })).toBeVisible();

  const candidateCard = page.locator(".application-card").filter({ hasText: jobTitle }).first();
  await expect(candidateCard.locator(".application-summary")).toContainText("Shortlisted");
  await expandCard(candidateCard);
  const candidateStageBlock = candidateCard.locator(".application-detail-block").filter({ hasText: "Hiring stage" });
  await expect(candidateStageBlock.getByText("Shortlisted", { exact: true })).toBeVisible();
  await expect(candidateCard.locator(".stage-timeline")).toContainText("Received → Shortlisted");
  await expect(candidateCard.locator(".stage-timeline-meta").first()).not.toContainText("|");
  await expect(candidateCard.locator("select")).toHaveCount(0);
  await expect(candidateCard.getByRole("button", { name: "Save stage" })).toHaveCount(0);
});

test("serves an application's stage history newest first to its owner and admins only", async ({ request }) => {
  test.skip(!process.env.DATABASE_URL, "DATABASE_URL is required to seed applications.");

  const candidatePassword = "SecurePass123";
  const registerCandidate = async (prefix: string) => {
    const response = await request.post("/api/register", {
      data: {
        name: `${prefix} Candidate`,
        email: uniqueEmail(prefix),
        password: candidatePassword,
        passwordConfirmation: candidatePassword
      }
    });
    expect(response.status()).toBe(201);
    return response.json();
  };

  const ownerSession = await registerCandidate("e2e-history-owner");
  const otherSession = await registerCandidate("e2e-history-other");
  const adminLogin = await request.post("/api/login", {
    data: { email: adminEmail, password: adminPassword }
  });
  expect(adminLogin.status()).toBe(200);
  const adminSession = await adminLogin.json();
  const adminHeaders = { Authorization: `Bearer ${adminSession.token}` };

  const jobTitle = `Stage History Application ${Date.now()}`;
  const ownerJobId = await seedJob({ userId: ownerSession.user.id, jobTitle, analysisKind: "application" });
  const otherJobId = await seedJob({
    userId: otherSession.user.id,
    jobTitle: `${jobTitle} Other`,
    analysisKind: "application"
  });
  const assessmentId = await seedJob({
    userId: ownerSession.user.id,
    jobTitle: `${jobTitle} Assessment`,
    analysisKind: "candidate_assessment"
  });

  await queryDatabase(
    `INSERT INTO application_stage_events (job_id, from_stage, to_stage, changed_by_user_id, created_at) VALUES
      ($1, 'received', 'shortlisted', $3, '2026-01-02T10:00:00Z'),
      ($1, 'shortlisted', 'interviewed', $3, '2026-01-03T10:00:00Z'),
      ($2, 'received', 'rejected', $3, '2026-01-04T10:00:00Z')`,
    [ownerJobId, otherJobId, adminSession.user.id]
  );

  const historyUrl = (jobId: number) => `/api/jobs/${jobId}/stage-events`;
  const expectedEvents = [
    {
      id: expect.any(Number),
      jobId: ownerJobId,
      fromStage: "shortlisted",
      toStage: "interviewed",
      changedByName: adminSession.user.name,
      createdAt: expect.any(String)
    },
    {
      id: expect.any(Number),
      jobId: ownerJobId,
      fromStage: "received",
      toStage: "shortlisted",
      changedByName: adminSession.user.name,
      createdAt: expect.any(String)
    }
  ];

  const asAdmin = await request.get(historyUrl(ownerJobId), { headers: adminHeaders });
  expect(asAdmin.status()).toBe(200);
  expect((await asAdmin.json()).events).toEqual(expectedEvents);

  const asOwner = await request.get(historyUrl(ownerJobId), {
    headers: { Authorization: `Bearer ${ownerSession.token}` }
  });
  expect(asOwner.status()).toBe(200);
  expect((await asOwner.json()).events).toEqual(expectedEvents);

  const anonymous = await request.get(historyUrl(ownerJobId));
  expect(anonymous.status()).toBe(401);

  const asOther = await request.get(historyUrl(ownerJobId), {
    headers: { Authorization: `Bearer ${otherSession.token}` }
  });
  expect(asOther.status()).toBe(404);

  const missing = await request.get(historyUrl(999_999_999), { headers: adminHeaders });
  expect(missing.status()).toBe(404);

  const assessment = await request.get(historyUrl(assessmentId), { headers: adminHeaders });
  expect(assessment.status()).toBe(400);
});
