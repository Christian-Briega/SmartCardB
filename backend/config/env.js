/**
 * SmartCard BUS - Carregador leve de variáveis de ambiente (.env)
 * Carrega variáveis do arquivo .env local sem sobrescrever variáveis já definidas no ambiente.
 */

const fs = require('fs');
const path = require('path');

let loaded = false;

function loadEnv(customPath) {
  if (loaded) return;
  loaded = true;

  const envPath = customPath || path.resolve(__dirname, '..', '..', '.env');
  if (!fs.existsSync(envPath)) return;

  try {
    const content = fs.readFileSync(envPath, 'utf8');
    const lines = content.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0) continue;

      const key = line.slice(0, eqIndex).trim();
      let value = line.slice(eqIndex + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // Falha silenciosa caso o arquivo .env não possa ser lido
  }
}

module.exports = { loadEnv };

