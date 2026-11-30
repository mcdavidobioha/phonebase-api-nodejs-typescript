# Phonebase API — Node.js and TypeScript

A standalone port of the [original Phonebase PHP JSON API](https://github.com/mcdavidobioha/phonebase-device-specs-php). It reads manufacturer pages, model lists, and grouped phone specifications from GSMArena. It needs no database, PHP server, or API key.

![Request flow from the client through the Phonebase API to GSMArena](docs/request-flow.svg)

## Run

Requires Node.js 22.12+ and outbound HTTPS access to GSMArena.

```sh
npm ci
npm run build
npm start
```

## Usage examples

```sh
curl 'http://localhost:8000/api?brands=1'
curl 'http://localhost:8000/api?query=Samsung'
curl 'http://localhost:8000/api?query=Google%20Pixel%209'
curl 'http://localhost:8000/api?slug=google_pixel_9-13219'
curl 'http://localhost:8000/health'
```

The legacy `/core/controllers/lib/index.php` and `/core/controllers/lib/` paths also accept the same parameters.

| Parameter | Fields in a successful JSON response |
| --- | --- |
| `brands=1` | `status`, `data` with `title`, `href`, and `count` per manufacturer |
| `query` | `status`, `data` with `title` and `slug` per model |
| `slug` | `status`, `title`, `img`, and `data` keyed by spec group and field |

Search accepts a manufacturer, a manufacturer followed by a model name, or a model-only query. Manufacturer-qualified searches use the manufacturer's catalog. Model-only searches use GSMArena's search endpoint, which sometimes returns an access challenge; the API returns `502` in that case. A search with no matches returns `200` with `status: "error"` and an empty `data` list for PHP client compatibility.

## Deploy the API independently

Use `npm ci && npm run build` as the build command and `npm start` as the start command. The health check is `GET /health`; it does not contact GSMArena. The server listens on `HOST` (default `0.0.0.0`) and `PORT` (default `8000`). Set `CORS_ORIGIN` to an allowed browser origin if needed; the default is `*`.

The [Device Specs React app](https://github.com/mcdavidobioha/device-specs-react-typescript) bundles a copy of this engine and runs it on the same host as the UI. It does not require a deployment of this repository.
