import { createServer } from 'vite';

const server = await createServer({
  envDir: false,
  server: { host: '127.0.0.1', port: Number(process.env.BOLHA_E2E_WEB_PORT || 5291), strictPort: true },
});
await server.listen();
process.stdout.write('BOLHA_LOCAL_VITE_READY\n');
