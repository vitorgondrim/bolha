// ============================================================
// BOLHA - TESTES DE SEGURANÇA: Socket.IO (handshake + salas)
// Valida a correção da falha: "Socket.IO permite acessar
// notificações privadas sem autenticação".
//
// Cobertura:
//   1. Handshake WebSocket exige JWT válido — conexão sem token
//      é recusada antes de qualquer evento ser processado.
//   2. Sala privada é derivada exclusivamente do usuário
//      autenticado (socket.userId) — nunca de userId arbitrário
//      enviado pelo cliente (join_user_canvas ignora o payload).
//   3. join_bubble / leave_bubble só para clientes autenticados.
//   4. Isolamento: cliente A nunca recebe notificações da sala
//      de outro usuário.
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const http = require('http');
const { Server } = require('socket.io');
const { io: clientIo } = require('socket.io-client');

const {
  startMemoryServer,
  stopMemoryServer,
  clearDatabase,
  createTestUser,
} = require('../setup');

const User = require('../../src/models/User');
const { socketAuthMiddleware } = require('../../src/middlewares/socketAuthMiddleware');
const { joinBubbleRoom, leaveBubbleRoom } = require('../../src/utils/socketBubbleRoom');

const JWT_SECRET = process.env.JWT_SECRET;

let httpServer;
let ioServer;
let wsUrl;

const createSocketServer = () => {
  const server = http.createServer();
  const io = new Server(server, {
    cors: { origin: '*', credentials: true },
  });

  io.use(socketAuthMiddleware);

  io.on('connection', (socket) => {
    socket.join(`user_${socket.userId}`);

    socket.on('join_bubble', (bubbleId) => {
      joinBubbleRoom(socket, bubbleId);
    });

    socket.on('leave_bubble', (bubbleId) => {
      leaveBubbleRoom(socket, bubbleId);
    });

    socket.on('join_user_canvas', () => {
      socket.join(`user_${socket.userId}`);
    });

    socket.on('disconnect', () => {});
  });

  return { server, io };
};

const connectAuthenticated = (url, token, opts = {}) =>
  new Promise((resolve, reject) => {
    const socket = clientIo(url, {
      auth: { token },
      transports: ['websocket'],
      ...opts,
    });
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error('timeout esperando connect'));
    }, 10000);
    socket.once('connect', () => {
      clearTimeout(timeout);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err || new Error('connect_error'));
    });
  });

const waitForEvent = (socket, event) =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('timeout esperando evento ' + event));
    }, 5000);
    socket.once(event, (payload) => {
      clearTimeout(timeout);
      resolve(payload);
    });
  });

const assertNoEvent = (socket, event, ms = 350) =>
  new Promise((resolve) => {
    let fired = false;
    const handler = () => {
      fired = true;
    };
    socket.once(event, handler);
    setTimeout(() => {
      socket.off(event, handler);
      resolve(fired);
    }, ms);
  });

// ============================================================
describe('Socket.IO — Autenticação de handshake e salas privadas', () => {
  let mongoServer;
  let userA, tokenA, userB, tokenB;

  beforeAll(async () => {
    mongoServer = await startMemoryServer();

    const { server, io } = createSocketServer();
    httpServer = server;
    ioServer = io;
    await new Promise((resolve) => httpServer.listen(0, resolve));
    const port = httpServer.address().port;
    wsUrl = 'http://127.0.0.1:' + port;
  });

  beforeEach(async () => {
    const createdA = await createTestUser({ username: 'alice_socket' });
    const createdB = await createTestUser({ username: 'bob_socket' });
    userA = createdA.user;
    userB = createdB.user;
    tokenA = jwt.sign({ id: userA._id }, JWT_SECRET, { expiresIn: '1h' });
    tokenB = jwt.sign({ id: userB._id }, JWT_SECRET, { expiresIn: '1h' });
  });

  afterAll(async () => {
    if (ioServer) ioServer.close();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  afterEach(async () => {
    await clearDatabase();
  });

  // ------------------------------------------------------------------
  describe('UNIT: socketAuthMiddleware', () => {
    it('anexa socket.userId quando o token de acesso é válido', async () => {
      const user = await User.create({
        username: 'unit_user',
        email: 'unit@example.com',
        password: 'senha123',
      });
      const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '1h' });

      const socket = { id: 's1', handshake: { auth: { token }, headers: {} } };
      let nextErr;
      await new Promise((resolve) => {
        socketAuthMiddleware(socket, (err) => {
          nextErr = err;
          resolve();
        });
      });

      expect(nextErr).toBeUndefined();
      expect(socket.userId).toBe(user._id.toString());
      expect(socket.user._id.toString()).toBe(user._id.toString());
    });

    it('recusa conexão sem token', async () => {
      const socket = { id: 's2', handshake: { auth: {}, headers: {} } };
      let nextErr;
      await new Promise((resolve) => {
        socketAuthMiddleware(socket, (err) => {
          nextErr = err;
          resolve();
        });
      });

      expect(nextErr).toBeInstanceOf(Error);
      expect(nextErr.message).toContain('não fornecido');
      expect(nextErr.code).toBe('SOCKET_AUTH_MISSING_TOKEN');
    });

    it('recusa token inválido ou expirado', async () => {
      const socket = { id: 's3', handshake: { auth: { token: 'abc.def.ghi' }, headers: {} } };
      let nextErr;
      await new Promise((resolve) => {
        socketAuthMiddleware(socket, (err) => {
          nextErr = err;
          resolve();
        });
      });

      expect(nextErr).toBeInstanceOf(Error);
      expect(nextErr.message).toContain('inválido');
      expect(nextErr.code).toBe('SOCKET_AUTH_INVALID_TOKEN');
    });

    it('recusa refresh token (não autentica WebSocket)', async () => {
      const refreshToken = jwt.sign(
        { id: '000000000000000000000000', type: 'refresh' },
        JWT_SECRET,
        { expiresIn: '1h' },
      );
      const socket = { id: 's4', handshake: { auth: { token: refreshToken }, headers: {} } };
      let nextErr;
      await new Promise((resolve) => {
        socketAuthMiddleware(socket, (err) => {
          nextErr = err;
          resolve();
        });
      });

      expect(nextErr).toBeInstanceOf(Error);
      expect(nextErr.message).toContain('Refresh token');
      expect(nextErr.code).toBe('SOCKET_AUTH_REFRESH_TOKEN');
    });

    it('aceita token enviado via cookie httpOnly (fallback do frontend)', async () => {
      const user = await User.create({
        username: 'cookie_user',
        email: 'cookie@example.com',
        password: 'senha123',
      });
      const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '1h' });

      const socket = {
        id: 's5',
        handshake: { auth: {}, headers: { cookie: 'token=' + token } },
      };
      let nextErr;
      await new Promise((resolve) => {
        socketAuthMiddleware(socket, (err) => {
          nextErr = err;
          resolve();
        });
      });

      expect(nextErr).toBeUndefined();
      expect(socket.userId).toBe(user._id.toString());
    });

    it('recusa usuário inexistente mesmo com token válido', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const token = jwt.sign({ id: fakeId }, JWT_SECRET, { expiresIn: '1h' });

      const socket = { id: 's6', handshake: { auth: { token }, headers: {} } };
      let nextErr;
      await new Promise((resolve) => {
        socketAuthMiddleware(socket, (err) => {
          nextErr = err;
          resolve();
        });
      });

      expect(nextErr).toBeInstanceOf(Error);
      expect(nextErr.message).toContain('Usuário não encontrado');
    });
  });

  // ------------------------------------------------------------------
  describe('INTEGRATION: conexão WebSocket real', () => {
    it('recusa conexão de cliente sem token (handshake sem autenticação)', async () => {
      let connectError = null;
      let connected = false;

      const socket = clientIo(wsUrl, { transports: ['websocket'] });
      socket.once('connect_error', (err) => {
        connectError = err;
      });
      socket.once('connect', () => {
        connected = true;
        socket.close();
      });

      await new Promise((resolve) => {
        setTimeout(resolve, 2500);
      });

      expect(connected).toBe(false);
      expect(connectError).toBeDefined();
      socket.close();
    });

    it('recusa conexão com token inválido', async () => {
      let connectError = null;
      const socket = clientIo(wsUrl, {
        auth: { token: 'token.invalido.aqui' },
        transports: ['websocket'],
      });
      socket.once('connect_error', (err) => {
        connectError = err;
      });
      socket.once('connect', () => socket.close());

      await new Promise((resolve) => setTimeout(resolve, 2500));

      expect(connectError).toBeDefined();
      socket.close();
    });

    it('aceita conexão com token válido e deriva a sala privada do usuário autenticado', async () => {
      const socket = await connectAuthenticated(wsUrl, tokenA);
      try {
        ioServer.to('user_' + userA._id).emit('new_notification', {
          type: 'sopro',
          content: 'notificacao para alice',
        });
        const notification = await waitForEvent(socket, 'new_notification');
        expect(notification.content).toBe('notificacao para alice');

        const recebeuIntrusa = await assertNoEvent(socket, 'new_notification', 400);
        ioServer.to('user_' + userB._id).emit('new_notification', {
          type: 'sopro',
          content: 'notificacao para bob (intrusa)',
        });
        const recebeuIntrusaDepois = await assertNoEvent(socket, 'new_notification', 400);
        expect(recebeuIntrusa).toBe(false);
        expect(recebeuIntrusaDepois).toBe(false);
      } finally {
        socket.close();
      }
    });

    it('join_user_canvas ignora userId arbitrário do cliente (anti-inscrição em sala alheia)', async () => {
      const socketA = await connectAuthenticated(wsUrl, tokenA);
      try {
        socketA.emit('join_user_canvas', userB._id.toString());
        await new Promise((resolve) => setTimeout(resolve, 150));

        ioServer.to('user_' + userA._id).emit('new_notification', {
          type: 'sopro',
          content: 'sala propria de alice',
        });
        expect((await waitForEvent(socketA, 'new_notification')).content).toBe(
          'sala propria de alice',
        );

        const recebeuIntrusa = await assertNoEvent(socketA, 'new_notification', 400);
        socketA.emit('join_bubble', `user_${userB._id}`);
        await new Promise((resolve) => setTimeout(resolve, 150));
        ioServer.to('user_' + userB._id).emit('new_notification', {
          type: 'sopro',
          content: 'sala alvo de bob',
        });
        const recebeuIntrusaDepois = await assertNoEvent(socketA, 'new_notification', 400);
        expect(recebeuIntrusa).toBe(false);
        expect(recebeuIntrusaDepois).toBe(false);
      } finally {
        socketA.close();
      }
    });

    it('join_bubble isola canais de bolha apenas para usuários autenticados', async () => {
      const socketA = await connectAuthenticated(wsUrl, tokenA);
      const socketB = await connectAuthenticated(wsUrl, tokenB);
      try {
        const bubbleRoomA = '507f1f77bcf86cd799439011';
        const bubbleRoomB = '507f1f77bcf86cd799439022';
        socketA.emit('join_bubble', bubbleRoomA);
        socketB.emit('join_bubble', bubbleRoomB);
        await new Promise((resolve) => setTimeout(resolve, 150));

        ioServer.to(bubbleRoomA).emit('bubble_event', { alvo: bubbleRoomA });
        const recebidoA = await waitForEvent(socketA, 'bubble_event');
        expect(recebidoA.alvo).toBe(bubbleRoomA);

        const recebidoIndevido = await assertNoEvent(socketB, 'bubble_event', 400);
        expect(recebidoIndevido).toBe(false);
      } finally {
        socketA.close();
        socketB.close();
      }
    });

  });
});
