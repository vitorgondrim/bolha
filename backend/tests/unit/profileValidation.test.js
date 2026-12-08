const { validateProfileUpdate } = require('../../src/validations/profileValidation');

describe('profile update validation', () => {
  it('trims a valid bio and permits clearing the pinned badge', () => {
    expect(validateProfileUpdate({ bio: '  Ideias em movimento  ', pinnedBadge: null })).toEqual({
      data: { bio: 'Ideias em movimento', pinnedBadge: null },
    });
  });

  it('rejects malformed or oversized profile fields', () => {
    expect(validateProfileUpdate(null).error).toBeTruthy();
    expect(validateProfileUpdate({ bio: 42 }).error).toBeTruthy();
    expect(validateProfileUpdate({ bio: 'x'.repeat(161) }).error).toBeTruthy();
    expect(validateProfileUpdate({ pinnedBadge: 'x'.repeat(81) }).error).toBeTruthy();
  });

  it('rejects requests that contain no supported profile fields', () => {
    expect(validateProfileUpdate({ email: 'changed@example.com' }).error).toBeTruthy();
    expect(validateProfileUpdate({}).error).toBeTruthy();
  });
});
