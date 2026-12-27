import { isExcerptSuppressed, publicStoredMeta } from './book-excerpt';

/**
 * The reader of a stored metadata object. It is shaped to the part of the R2
 * binding the routes use, so a test can hand in a plain object and exercise the
 * real response instead of a copy of it.
 */
export interface MetaBucket {
  get(key: string): Promise<{ json(): Promise<unknown>; body: BodyInit } | null>;
}

export function authorised(headers: { get(name: string): string | null }, secret: string | undefined): boolean {
  return Boolean(secret) && headers.get('x-admin-token') === secret;
}

/**
 * `GET /book-meta/<id>`. A withheld passage leaves this copy and nothing else:
 * the object in R2 keeps it, and the admin read path keeps serving it, so an id
 * dropped from the list brings the passage back without a re-sweep. The shorter
 * TTL bounds how long an edge copy outlives that change.
 */
export async function bookMetaResponse(id: string, bucket: MetaBucket): Promise<Response> {
  const object = await bucket.get(`book-meta/${id}.json`);
  if (!object) {
    return new Response('not found', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
  }
  if (isExcerptSuppressed(id)) {
    const meta = await object.json().catch(() => null);
    return Response.json(publicStoredMeta(id, meta as Record<string, unknown> | null) ?? {}, {
      headers: { 'cache-control': 'public, max-age=600' }
    });
  }
  return new Response(object.body, {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=86400' }
  });
}

/** The read half of `/__meta/enrich`, behind the admin token. No filtering. */
export async function enrichReadResponse(
  ids: string[],
  bucket: MetaBucket
): Promise<Array<{ id: string; meta: unknown }>> {
  return Promise.all(
    ids.map(async (id) => {
      const object = await bucket.get(`book-meta/${id}.json`);
      if (!object) return { id, meta: null };
      return { id, meta: await object.json().catch(() => null) };
    })
  );
}
