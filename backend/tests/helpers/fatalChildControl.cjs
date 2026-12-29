// Test-only IPC control. Never loaded by the application entry point.
process.on('message', command => {
  if (command === 'reject') Promise.reject(new Error('synthetic-secret-must-not-be-logged'));
  if (command === 'hang-close') {
    require('mongoose').connection.close = () => new Promise(() => {});
    Promise.reject(new Error('synthetic-secret-must-not-be-logged'));
  }
  if (command === 'stop-twice') {
    process.emit('SIGTERM');
    process.emit('SIGINT');
  }
});
