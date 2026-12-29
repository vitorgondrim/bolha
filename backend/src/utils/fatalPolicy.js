// One process-wide policy, installed by the bootstrap before application imports.
let installed = false;
let shutdown;
let fatal = false;

function registerShutdown(handler) {
  shutdown = handler;
}

function installFatalPolicy() {
  if (installed) return;
  installed = true;
  const fail = (kind) => {
    if (fatal) return;
    fatal = true;
    // Do not serialize rejection reasons, stacks or messages: they may contain secrets.
    process.stderr.write(`[FATAL] ${kind}; encerrando processo.\n`);
    process.exitCode = 1;
    if (!shutdown) return process.exit(1);
    try {
      Promise.resolve(shutdown(kind, 1)).catch(() => process.exit(1));
    } catch {
      process.exit(1);
    }
  };
  process.on('unhandledRejection', () => fail('unhandledRejection'));
  process.on('uncaughtException', () => fail('uncaughtException'));
}

module.exports = { installFatalPolicy, registerShutdown };
