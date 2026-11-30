import type { IncomingMessage, ServerResponse } from 'node:http';
import { brands, detail, search, UpstreamError, validSlug } from './catalog.ts';

const origin = process.env.CORS_ORIGIN || '*';
const maxConcurrentRequests = 8;
let activeRequests = 0;

function send(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function fail(response: ServerResponse, status: number, message: string) {
  send(response, status, { status: 'error', data: [], message });
}

export async function handleApi(request: IncomingMessage, response: ServerResponse) {
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
  response.setHeader('X-Content-Type-Options', 'nosniff');

  const url = new URL(`http://localhost${request.url?.startsWith('/') ? request.url : '/'}`);
  const isApi = ['/api', '/api/', '/core/controllers/lib/', '/core/controllers/lib/index.php'].includes(url.pathname);
  if (!isApi && url.pathname !== '/health') return fail(response, 404, 'Route not found.');
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return fail(response, 405, 'Method not allowed.');
  }
  if (!isApi) return send(response, 200, { status: 'ok' });

  const { searchParams } = url;
  const query = searchParams.get('query')?.trim();
  const slug = searchParams.get('slug')?.trim();
  if (!query && !slug && !searchParams.get('brands')) {
    return fail(response, 400, 'Pass brands=1, query, or slug.');
  }
  if (query && query.length > 150) return fail(response, 400, 'Search query is too long.');
  if (!query && slug && (slug.length > 160 || !validSlug(slug))) {
    return fail(response, 400, 'Invalid model slug.');
  }
  if (activeRequests >= maxConcurrentRequests) {
    response.setHeader('Retry-After', '5');
    return fail(response, 503, 'Phonebase is busy. Try again shortly.');
  }

  activeRequests++;
  try {
    if (query) {
      const data = await search(query);
      return send(response, 200, { status: data.length ? 'success' : 'error', data });
    }
    if (slug) {
      const model = await detail(slug);
      if (!model) return fail(response, 404, 'Model not found.');
      return send(response, 200, { status: 'success', ...model });
    }
    return send(response, 200, { status: 'success', data: await brands() });
  } catch (error) {
    console.error(error);
    if (error instanceof UpstreamError) return fail(response, 502, error.message);
    return fail(response, 500, 'Unexpected Phonebase error.');
  } finally {
    activeRequests--;
  }
}
