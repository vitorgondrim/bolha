import { beforeAll, afterAll, it, expect } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { fork } from 'node:child_process';
import path from 'node:path';

let mongo;
beforeAll(async () => { mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'bolha_test' } }); });
afterAll(async () => { await mongo?.stop(); });

async function start() {
  const child = fork(path.resolve('tests/helpers/oauthStoreChild.cjs'), [], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'test', MONGO_URI: mongo.getUri('bolha_test') },
    silent: true, execArgv: [],
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Startup timeout')); }, 10000);
    child.once('message', message => { clearTimeout(timer); resolve(message.port); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Child exited')); });
  });
  return { url: 'http://127.0.0.1:' + port, stop: () => new Promise(resolve => {
    child.once('exit', resolve);
    child.send('stop');
  }) };
}

it('preserva sessão após reiniciar o processo e impede replay', async () => {
  const first = await start();
  let cookie;
  try {
    const response = await fetch(first.url + '/start');
    cookie = response.headers.get('set-cookie').split(';')[0];
  } finally { await first.stop(); }
  const second = await start();
  try {
    const consume = () => fetch(second.url + '/consume', { headers: { Cookie: cookie } }).then(r => r.json());
    expect(await consume()).toEqual({ ok: true });
    expect(await consume()).toEqual({ ok: false });
  } finally { await second.stop(); }
}, 30000);
