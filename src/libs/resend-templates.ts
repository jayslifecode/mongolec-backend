import { createLogger } from '@/utils/logger';

const logger = createLogger('RESEND_TEMPLATES');

const RESEND_BASE_URL = 'https://api.resend.com';
const LIST_PAGE_SIZE = 100;
const MAX_LIST_PAGES = 20;
const HTTP_NOT_FOUND = 404;
const HTTP_RATE_LIMITED = 429;

export interface ResendTemplateSummary {
  id: string;
  name: string;
  alias: string | null;
  status: string;
  updatedAt: Date | null;
}

export interface ResendTemplateDetail {
  id: string;
  name: string;
  subject: string | null;
  html: string;
  status: string;
  variables: string[];
}

export interface BatchEmailItem {
  from: string;
  to: string[];
  subject: string;
  reply_to?: string;
  template: { id: string; variables: Record<string, string> };
  headers?: Record<string, string>;
}

export type BatchSendResult =
  | { ok: true; ids: string[] }
  | {
      ok: false;
      error: string;
      /** Daily quota or rate limit: stop the run, keep the rest pending. */
      stop: boolean;
      /** HTTP status of the failed call, when there was a response. */
      status?: number;
    };

interface RawTemplateListItem {
  id: string;
  name: string;
  alias?: string | null;
  status: string;
  updated_at?: string | null;
}

interface RawTemplateList {
  data: RawTemplateListItem[];
  has_more?: boolean;
}

interface RawTemplate {
  id: string;
  name: string;
  subject?: string | null;
  html?: string | null;
  status?: string;
  variables?: Array<{ key: string }> | null;
}

interface ResendErrorBody {
  name?: string;
  message?: string;
}

/** Listing and reading templates needs a full-access key; sending uses the sending-only key. */
function templatesApiKey(): string | undefined {
  return process.env.RESEND_TEMPLATES_API_KEY || process.env.RESEND_API_KEY || undefined;
}

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as ResendErrorBody;
  return body.message || `Resend API error: ${response.status}`;
}

async function getJson<T>(path: string): Promise<T | null> {
  const apiKey = templatesApiKey();
  if (!apiKey) {
    logger.error('Resend templates key missing: set RESEND_TEMPLATES_API_KEY (or RESEND_API_KEY)');
    throw new Error('Could not load templates from Resend.');
  }

  const response = await fetch(`${RESEND_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (response.status === HTTP_NOT_FOUND) return null;
  if (!response.ok) {
    const detail = await readError(response);
    logger.error('Resend templates request failed', undefined, { path, status: response.status, detail });
    throw new Error('Could not load templates from Resend.');
  }
  return (await response.json()) as T;
}

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Published templates only (drafts cannot be sent), following Resend's cursor pagination. */
export async function listPublishedTemplates(): Promise<ResendTemplateSummary[]> {
  const published: ResendTemplateSummary[] = [];
  let after: string | undefined;

  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const query = `?limit=${LIST_PAGE_SIZE}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
    const result = await getJson<RawTemplateList>(`/templates${query}`);
    const items = result?.data ?? [];

    for (const item of items) {
      if (item.status !== 'published') continue;
      published.push({
        id: item.id,
        name: item.name,
        alias: item.alias ?? null,
        status: item.status,
        updatedAt: toDate(item.updated_at),
      });
    }
    if (!result?.has_more || items.length === 0) break;
    after = items[items.length - 1].id;
  }
  return published;
}

/** One template with its HTML and declared variables; null when Resend does not know the id. */
export async function getTemplate(id: string): Promise<ResendTemplateDetail | null> {
  const raw = await getJson<RawTemplate>(`/templates/${encodeURIComponent(id)}`);
  if (!raw) return null;
  return {
    id: raw.id,
    name: raw.name,
    subject: raw.subject || null,
    html: raw.html ?? '',
    status: raw.status ?? 'draft',
    variables: (raw.variables ?? []).map(variable => variable.key),
  };
}

/**
 * Sends up to 100 templated emails in one call. Never throws: the result says whether to carry
 * on. Quota / rate-limit responses (HTTP 429) set `stop`.
 */
export async function sendBatch(items: BatchEmailItem[], idempotencyKey?: string): Promise<BatchSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY not set', stop: true };

  try {
    const response = await fetch(`${RESEND_BASE_URL}/emails/batch`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      },
      body: JSON.stringify(items),
    });

    if (!response.ok) {
      const error = await readError(response);
      logger.error('Resend batch send failed', undefined, { status: response.status, error });
      return { ok: false, error, stop: response.status === HTTP_RATE_LIMITED, status: response.status };
    }

    const body = (await response.json()) as { data?: Array<{ id: string }> };
    return { ok: true, ids: (body.data ?? []).map(entry => entry.id) };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Resend batch send threw', error instanceof Error ? error : undefined);
    return { ok: false, error: message, stop: false };
  }
}
