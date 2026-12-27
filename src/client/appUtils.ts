import type { ApplicationStage, ApplicationStageEventRecord, ApplicationStageEventsResponse, JobRecord, PrivacyPreviewResponse, UserRecord } from "../shared/types";
import { defaultAuthenticatedView, themeOrder, themeStorageKey } from "./appConstants";
import type { ActiveView, PrivacyRedactionForm, ThemeName } from "./appTypes";

export const appendUniqueById = <T extends { id: number }>(current: T[], next: T[]) => {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !seen.has(item.id))];
};

export const storedTheme = (): ThemeName => {
  const value = localStorage.getItem(themeStorageKey);
  if (value === "launch-light") {
    return "default-light";
  }
  if (value === "launch-dark") {
    return "default-dark";
  }
  if (value === "icy-blue") {
    return "icy-blue-light";
  }
  if (value === "crimson-lit") {
    return "crimson-lit-light";
  }
  return themeOrder.includes(value as ThemeName) ? value as ThemeName : "default-light";
};

export const viewFromPath = (path: string): ActiveView => {
  const normalizedPath = path.replace(/\/+$/, "") || "/";
  switch (normalizedPath) {
    case "/":
    case "/applications":
      return "applications";
    case "/jobs":
      return "jobs";
    case "/profile":
      return "profile";
    case "/admin/jobs":
      return "adminJobs";
    case "/admin/users":
      return "adminUsers";
    case "/admin/health":
      return "systemHealth";
    case "/admin/settings":
      return "adminSettings";
    case "/analysis":
      return "analysis";
    default:
      return defaultAuthenticatedView;
  }
};

export const today = () => {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

export const defaultPrivacyRedactionForm = (user?: UserRecord | null): PrivacyRedactionForm => ({
  name: user?.name ?? "",
  emails: user?.email ?? "",
  phones: "",
  addressLines: "",
  links: ""
});

export const splitPrivacyLines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export const serializePrivacyRedactions = (form: PrivacyRedactionForm) => ({
  name: form.name.trim(),
  emails: splitPrivacyLines(form.emails),
  phones: splitPrivacyLines(form.phones),
  addressLines: splitPrivacyLines(form.addressLines),
  links: splitPrivacyLines(form.links)
});

export const privacyPreviewToForm = (
  preview: PrivacyPreviewResponse,
  fallback: PrivacyRedactionForm
): PrivacyRedactionForm => ({
  name: preview.privacyRedactions.names[0] || preview.privacyRedactions.name || fallback.name,
  emails: (preview.privacyRedactions.emails.length > 0
    ? preview.privacyRedactions.emails
    : splitPrivacyLines(fallback.emails)
  ).join("\n"),
  phones: preview.privacyRedactions.phones.join("\n"),
  addressLines: preview.privacyRedactions.addressLines.join("\n"),
  links: preview.privacyRedactions.links.join("\n")
});

export const redactionTotalLabel = (total: number) => `${total} privacy ${total === 1 ? "value" : "values"} removed`;

const localDateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric"
});

const localDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit"
});

export const formatLocalDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return value;
  }

  return localDateFormatter.format(new Date(year, month - 1, day));
};

export const formatLocalDateTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return localDateTimeFormatter.format(date);
};

export const formatFileSize = (bytes: number) => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.ceil(bytes / 1024)} KB`;
  }
  return `${bytes} bytes`;
};

export const filenameFromContentDisposition = (header: string | null, fallback: string) => {
  const match = header?.match(/filename="([^"]+)"/i);
  return match?.[1] ?? fallback;
};

export const fitLabel = (score: number) => {
  if (score >= 80) {
    return "Strong match";
  }
  if (score >= 60) {
    return "Moderate match";
  }
  return "Low match";
};

export const fitTone = (score: number): "success" | "warning" | "danger" => {
  if (score >= 80) {
    return "success";
  }
  if (score >= 60) {
    return "warning";
  }
  return "danger";
};

export const evidenceRelevanceLabel = (score: number) => {
  if (score >= 0.65) {
    return "Evidence relevance: high";
  }
  if (score >= 0.35) {
    return "Evidence relevance: medium";
  }
  return "Evidence relevance: low";
};

const applicationStageLabels: Record<ApplicationStage, string> = {
  received: "Received",
  shortlisted: "Shortlisted",
  interviewed: "Interviewed",
  offered: "Offered",
  rejected: "Rejected"
};

const applicationStageTones: Record<ApplicationStage, "neutral" | "success" | "warning" | "danger"> = {
  received: "neutral",
  shortlisted: "warning",
  interviewed: "warning",
  offered: "success",
  rejected: "danger"
};

// claim(application_stage_label): for any of the five application stages, returns the stage name with its first letter capitalized
export const applicationStageLabel = (stage: ApplicationStage) => applicationStageLabels[stage];

// claim(application_stage_tone): returns neutral for received, warning for shortlisted and interviewed, success for offered, and danger for rejected
export const applicationStageTone = (stage: ApplicationStage) => applicationStageTones[stage];

const headerEntries = (headers: HeadersInit | undefined): Array<[string, string]> => {
  if (!headers) {
    return [];
  }
  if (headers instanceof Headers) {
    return Array.from(headers.entries());
  }
  if (Array.isArray(headers)) {
    return headers;
  }
  return Object.entries(headers);
};

// claim(session_expires_only_for_current_token): a 401 expires the session only when the request carried the current non-empty bearer token; any other status, missing header or token from an earlier session leaves the session open
export const shouldExpireSession = (status: number, headers: HeadersInit | undefined, currentToken: string) => {
  if (status !== 401 || !currentToken) {
    return false;
  }
  const authorization = headerEntries(headers).find(([name]) => name.toLowerCase() === "authorization")?.[1];
  return authorization === `Bearer ${currentToken}`;
};

// claim(application_stage_change_request): for any job id from 1 to 1000000, stage and token, sends one PATCH to /api/admin/jobs/<id>/stage with the bearer token and JSON {stage}; when ok, passes the returned job to onUpdated and resolves to it; otherwise rejects with the API error or a default message and passes nothing
export const requestApplicationStageChange = async ({
  jobId,
  stage,
  token,
  fetchImpl,
  onUpdated
}: {
  jobId: number;
  stage: ApplicationStage;
  token: string;
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  onUpdated: (job: JobRecord) => void;
}): Promise<JobRecord> => {
  const response = await fetchImpl(`/api/admin/jobs/${jobId}/stage`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ stage })
  });
  const data = await response.json();

  if (!response.ok) {
    throw new Error((data as { error?: string }).error || "Application stage update failed.");
  }

  const updatedJob = (data as { job: JobRecord }).job;
  onUpdated(updatedJob);
  return updatedJob;
};

// claim(application_stage_events_request): for any job id from 1 to 1000000 and token, sends one GET to /api/jobs/<id>/stage-events with the bearer token; when ok resolves to the returned events, otherwise rejects with the API error or "Application stage history load failed."
export const fetchApplicationStageEvents = async ({
  jobId,
  token,
  fetchImpl
}: {
  jobId: number;
  token: string;
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}): Promise<ApplicationStageEventRecord[]> => {
  const response = await fetchImpl(`/api/jobs/${jobId}/stage-events`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  const data = await response.json();

  if (!response.ok) {
    throw new Error((data as { error?: string }).error || "Application stage history load failed.");
  }

  return (data as ApplicationStageEventsResponse).events;
};
