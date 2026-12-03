/**
 * SmartCard BUS - Rotas de Documentação OpenAPI / Swagger UI
 * Expõe GET /api/docs/openapi.json e GET /api/docs diretamente pelo servidor REST.
 */

const fs = require('fs');
const path = require('path');

const OPENAPI_PATH = path.resolve(__dirname, '..', '..', 'docs', 'api', 'openapi.json');

const SWAGGER_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SmartCard BUS API - Swagger / OpenAPI 3.0</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui.css" />
  <style>
    body { margin: 0; background: #0f172a; }
    .topbar { display: none; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      window.ui = SwaggerUIBundle({
        url: '/api/docs/openapi.json',
        dom_id: '#swagger-ui',
        presets: [SwaggerUIBundle.presets.apis],
        layout: 'BaseLayout',
        persistAuthorization: true
      });
    };
  </script>
</body>
</html>`;

function handleDocsRoute(req, res, pathname, requestId) {
  if (req.method === 'GET' && pathname === '/api/docs/openapi.json') {
    if (!fs.existsSync(OPENAPI_PATH)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Especificação OpenAPI não encontrada.' }));
      return true;
    }

    const specContent = fs.readFileSync(OPENAPI_PATH, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Request-Id': requestId,
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(specContent);
    return true;
  }

  if (req.method === 'GET' && (pathname === '/api/docs' || pathname === '/api/docs/')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Request-Id': requestId,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    });
    res.end(SWAGGER_HTML);
    return true;
  }

  return false;
}

module.exports = { handleDocsRoute };

