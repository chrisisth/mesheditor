#!/usr/bin/env node
/**
 * Mesh Editor Docker Runtime Server
 *
 * Serves the production web application (`dist/`) on PORT (default: 8080)
 * and runs the Local AI & MCP Bridge on LOCAL_AI_BRIDGE_PORT (default: 8787).
 *
 * Environment variables:
 *   PORT                  Web UI port (default: 8080)
 *   HOST                  Web UI bind host (default: 0.0.0.0)
 *   ENABLE_BRIDGE         Enable Local AI & MCP Bridge on port 8787 (default: true)
 *   LOCAL_AI_BRIDGE_PORT  Bridge port (default: 8787)
 *   LOCAL_AI_BRIDGE_HOST  Bridge bind host (default: 0.0.0.0)
 *   SD_WEBUI_URL          Optional Stable Diffusion WebUI URL (e.g. http://host.docker.internal:7860)
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const { startStandaloneBridgeServer } = require('./local-ai-bridge');

const WEB_PORT = Number(process.env.PORT) || 8080;
const WEB_HOST = process.env.HOST || '0.0.0.0';
const ENABLE_BRIDGE = String(process.env.ENABLE_BRIDGE || 'true').toLowerCase() !== 'false';
const BRIDGE_PORT = Number(process.env.LOCAL_AI_BRIDGE_PORT || process.env.AGY_BRIDGE_PORT) || 8787;
const BRIDGE_HOST = process.env.LOCAL_AI_BRIDGE_HOST || '0.0.0.0';

const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'text/plain; charset=utf-8',
  '.stl': 'application/octet-stream',
  '.ply': 'application/octet-stream',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.md',
  '.txt',
  '.wasm',
  '.gltf',
]);

const HASHED_ASSET_RE = /\.[0-9a-f]{8}\.(js|css)$/i;

/**
 * Proxies same-origin `/api/*` and `/sdapi/*` requests from the web port
 * directly to the local bridge server so reverse-proxied deployments work seamlessly.
 */
function proxyToBridge(req, res) {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: BRIDGE_PORT,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${BRIDGE_PORT}`,
      },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: {
            message: `Bridge proxy error: ${err.message}`,
          },
        })
      );
    }
  });

  req.pipe(proxyReq);
}

/**
 * Resolves a request path safely inside DIST_DIR, preventing directory traversal.
 */
function resolveStaticFile(urlPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  const normalized = path.posix.normalize(decodedPath).replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, normalized || 'index.html');

  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + path.sep)) {
    return null;
  }

  try {
    const stat = fs.statSync(candidate);
    if (stat.isDirectory()) {
      const indexCandidate = path.join(candidate, 'index.html');
      if (fs.existsSync(indexCandidate) && fs.statSync(indexCandidate).isFile()) {
        return indexCandidate;
      }
      return null;
    }
    if (stat.isFile()) {
      return candidate;
    }
  } catch {
    return null;
  }

  return null;
}

function serveStaticFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isHashed = HASHED_ASSET_RE.test(path.basename(filePath));
  const cacheControl =
    ext === '.html'
      ? 'no-cache'
      : isHashed
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const useGzip = COMPRESSIBLE_EXTENSIONS.has(ext) && acceptEncoding.includes('gzip');

  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  };

  if (useGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
  }

  res.writeHead(200, headers);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  });

  if (useGzip) {
    stream.pipe(zlib.createGzip()).pipe(res);
  } else {
    stream.pipe(res);
  }
}

let bridgeServer = null;
if (ENABLE_BRIDGE) {
  bridgeServer = startStandaloneBridgeServer(BRIDGE_PORT, { host: BRIDGE_HOST });
}

const webServer = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health' || urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        status: 'ok',
        webPort: WEB_PORT,
        bridgeEnabled: ENABLE_BRIDGE,
        bridgePort: ENABLE_BRIDGE ? BRIDGE_PORT : null,
      })
    );
    return;
  }

  if (ENABLE_BRIDGE && (urlPath.startsWith('/api/') || urlPath === '/sdapi' || urlPath.startsWith('/sdapi/'))) {
    proxyToBridge(req, res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const filePath = resolveStaticFile(urlPath);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  serveStaticFile(req, res, filePath);
});

webServer.listen(WEB_PORT, WEB_HOST, () => {
  const displayHost = WEB_HOST === '0.0.0.0' ? 'localhost' : WEB_HOST;
  console.log(`[Mesh Editor] Web UI listening on http://${displayHost}:${WEB_PORT} (serving ${DIST_DIR})`);
  if (ENABLE_BRIDGE) {
    console.log(`[Mesh Editor] MCP & AI Bridge active on http://${displayHost}:${BRIDGE_PORT}`);
    console.log(
      `[Mesh Editor] Connect external MCP clients via: docker exec -i <container> node /app/scripts/mesheditor-mcp-server.js`
    );
  }
});

function shutdown(signal) {
  console.log(`[Mesh Editor] Received ${signal}, shutting down gracefully...`);
  const closePromises = [
    new Promise((resolve) => webServer.close(() => resolve())),
  ];
  if (bridgeServer) {
    closePromises.push(new Promise((resolve) => bridgeServer.close(() => resolve())));
  }
  Promise.all(closePromises).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
