const { assertLocalTestMongoUri, connectLocalTestMongo } = require('../../scripts/localTestMongo.cjs');

describe('banco isolado dos scripts', () => {
  it.each([
    'mongodb://127.0.0.1:27018/bolha_dev_test',
    'mongodb://[::1]:27018/bolha_test',
  ])('aceita apenas endereço local explícito %s', (uri) => {
    expect(assertLocalTestMongoUri(uri)).toBe(uri);
  });

  it.each([
    undefined, '', 'mongodb+srv://example.com/bolha_test',
    'mongodb://example.com:27018/bolha_test',
    'mongodb://127.0.0.1:27018/bolha',
    'mongodb://127.0.0.1:27018/bolha_test?replicaSet=remote',
    'mongodb://127.0.0.1:27018,example.com:27017/bolha_test',
    'mongodb://user:password@127.0.0.1:27018/bolha_test',
    'mongodb://127.0.0.1:99999/bolha_test',
  ])('recusa configuração não permitida sem conectar', (uri) => {
    const connect = vi.fn();
    expect(() => connectLocalTestMongo({ connect }, uri)).toThrow();
    expect(connect).not.toHaveBeenCalled();
  });

  it('fixa conexão direta ao endereço validado', () => {
    const connect = vi.fn();
    const uri = 'mongodb://127.0.0.1:27018/bolha_test';
    connectLocalTestMongo({ connect }, uri);
    expect(connect).toHaveBeenCalledWith(uri, { directConnection: true, serverSelectionTimeoutMS: 5000 });
  });
});
