// Configuração inicial compartilhada pelo servidor e pelo preload do Node.
require('./utils/fatalPolicy').installFatalPolicy();

if (process.env.NODE_ENV !== 'test') {
  const path = require('node:path');
  require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
}

// O logger de arquivo precisa do diretório fora do ambiente de teste.
if (process.env.NODE_ENV !== 'test') {
  const fs = require('node:fs');
  fs.mkdirSync('logs', { recursive: true });
}
