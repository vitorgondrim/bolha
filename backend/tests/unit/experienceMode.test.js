const { blockInLeanMode, EXPERIENCE_MODE, isLeanMode } = require('../../src/config/experienceMode');

describe('modo enxuto', () => {
  it('mantém o modo enxuto ativo', () => {
    expect(EXPERIENCE_MODE).toBe('lean');
    expect(isLeanMode()).toBe(true);
  });

  it('bloqueia novas ações de módulos ocultos sem chamar o handler', () => {
    const req = {};
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    blockInLeanMode(req, res, next);

    expect(res.status).toHaveBeenCalledWith(410);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Esta ação está temporariamente fora da experiência atual.',
    });
    expect(next).not.toHaveBeenCalled();
  });
});
