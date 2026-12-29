import { afterAll, beforeAll, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { fork } from 'node:child_process';
import path from 'node:path';

let mongo;
beforeAll(async () => { mongo = await MongoMemoryServer.create({ instance: { dbName: 'bolha_test' } }); });
afterAll(async () => { await mongo?.stop(); });

function runChild(command) {
  return new Promise((resolve, reject) => {
    const child = fork(path.resolve('src/server.js'), [], {
      execArgv: ['--require', path.resolve('tests/helpers/fatalChildControl.cjs')],
      env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'test', BOLHA_LOCAL_E2E: '1', E2E_TEST_MODE: 'true',
        MONGO_URI: mongo.getUri('bolha_test'), PORT: '0',
        JWT_SECRET: 'synthetic-test-secret', JWT_REFRESH_SECRET: 'synthetic-refresh-secret',
        SESSION_SECRET: 'synthetic-session-secret', LOG_LEVEL: 'error',
      },
      silent: true,
    });
    let output = '', sent = false;
    const timeout = setTimeout(() => { child.kill(); reject(new Error('Processo filho excedeu o prazo.')); }, 25000);
    child.stdout.on('data', chunk => {
      output += chunk;
      if (!sent && output.includes('Servidor iniciado com sucesso')) {
        sent = true;
        child.send(command);
      }
    });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('exit', code => { clearTimeout(timeout); resolve({ code, output, sent }); });
  });
}

it('encerra com falha sem expor o motivo sensível da rejeição', async () => {
  const result = await runChild('reject');
  expect(result.sent).toBe(true);
  expect(result.code).toBe(1);
  expect(result.output).toContain('[FATAL] unhandledRejection');
  expect(result.output).not.toContain('synthetic-secret-must-not-be-logged');
}, 30000);

it('aceita sinais repetidos de encerramento sem duplicar a limpeza', async () => {
  const result = await runChild('stop-twice');
  expect(result.sent).toBe(true);
  expect(result.code).toBe(0);
  expect(result.output).not.toContain('[FATAL]');
}, 30000);

it('força saída não zero se o fechamento não terminar no prazo', async () => {
  const result = await runChild('hang-close');
  expect(result.sent).toBe(true);
  expect(result.code).toBe(1);
  expect(result.output).not.toContain('synthetic-secret-must-not-be-logged');
}, 30000);
