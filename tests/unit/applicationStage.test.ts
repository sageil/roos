import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { applicationStages } from "../../src/shared/types.js";
import type { ApplicationStage, JobRecord } from "../../src/shared/types.js";
import {
  applicationStageLabel,
  applicationStageTone,
  requestApplicationStageChange
} from "../../src/client/appUtils";

const expectedLabels: Record<ApplicationStage, string> = {
  received: "Received",
  shortlisted: "Shortlisted",
  interviewed: "Interviewed",
  offered: "Offered",
  rejected: "Rejected"
};

const expectedTones: Record<ApplicationStage, "neutral" | "success" | "warning" | "danger"> = {
  received: "neutral",
  shortlisted: "warning",
  interviewed: "warning",
  offered: "success",
  rejected: "danger"
};

const jobRecord = (id: number, applicationStage: ApplicationStage): JobRecord => ({
  id,
  analysisKind: "application",
  status: "completed",
  applicationStage,
  applicationDate: "2026-06-14",
  jobTitle: "Veterinary Receptionist",
  createdAt: "2026-06-14T12:00:00.000Z",
  updatedAt: "2026-06-14T12:05:00.000Z"
});

describe("application stage helpers", () => {
  it("labels each of the five application stages", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...applicationStages), (stage) => {
        expect(applicationStageLabel(stage)).toBe(expectedLabels[stage]);
      }),
      { numRuns: 50, examples: applicationStages.map((stage) => [stage]) }
    );
  });

  it("tones each of the five application stages", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...applicationStages), (stage) => {
        expect(applicationStageTone(stage)).toBe(expectedTones[stage]);
      }),
      { numRuns: 50, examples: applicationStages.map((stage) => [stage]) }
    );
  });

  it("sends one PATCH for the chosen stage and resolves to the returned job", async () => {
    const jobId = fc.integer({ min: 1, max: 1_000_000 });
    const stage = fc.constantFrom(...applicationStages);
    const token = fc.string({ minLength: 1, maxLength: 40 });

    await fc.assert(
      fc.asyncProperty(jobId, stage, token, async (id, nextStage, tokenValue) => {
        const updated = jobRecord(id, nextStage);
        const fetchImpl = vi.fn(async () =>
          new Response(JSON.stringify({ job: updated }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          })
        );

        const updatedJobs: JobRecord[] = [];
        const result = await requestApplicationStageChange({
          jobId: id,
          stage: nextStage,
          token: tokenValue,
          fetchImpl,
          onUpdated: (job) => updatedJobs.push(job)
        });

        expect(result).toEqual(updated);
        expect(updatedJobs).toEqual([updated]);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe(`/api/admin/jobs/${id}/stage`);
        expect(init.method).toBe("PATCH");
        expect(init.headers).toEqual({
          Authorization: `Bearer ${tokenValue}`,
          "Content-Type": "application/json"
        });
        expect(JSON.parse(String(init.body))).toEqual({ stage: nextStage });
      }),
      {
        numRuns: 25,
        examples: [
          [1, "received", "t"],
          [1_000_000, "rejected", "token"]
        ]
      }
    );
  });

  it("rejects with the API error, or the default message when none is given, and returns no job", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 120 }), async (message) => {
        const body = message.trim() ? { error: message } : {};
        const fetchImpl = vi.fn(async () =>
          new Response(JSON.stringify(body), {
            status: 400,
            headers: { "Content-Type": "application/json" }
          })
        );

        const updatedJobs: JobRecord[] = [];
        await expect(
          requestApplicationStageChange({
            jobId: 7,
            stage: "shortlisted",
            token: "token",
            fetchImpl,
            onUpdated: (job) => updatedJobs.push(job)
          })
        ).rejects.toThrow(message.trim() ? message : "Application stage update failed.");
        expect(updatedJobs).toEqual([]);
      }),
      { numRuns: 25, examples: [["Only applications can change stage."], [""]] }
    );
  });
});
