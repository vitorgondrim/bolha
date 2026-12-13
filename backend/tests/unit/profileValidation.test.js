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

  it('accepts an empty selection or three or four distinct themes', () => {
    expect(validateProfileUpdate({ commonThemes: [] })).toEqual({ data: { commonThemes: [] } });
    expect(validateProfileUpdate({ commonThemes: ['Esportes', 'Praia', 'Música'] })).toEqual({
      data: { commonThemes: ['Esportes', 'Praia', 'Música'] },
    });
    expect(validateProfileUpdate({ commonThemes: ['Praia', 'Música', 'Tecnologia', 'Cinema'] }).data.commonThemes)
      .toHaveLength(4);
  });

  it('rejects theme counts outside zero, three or four and rejects invalid or duplicate themes', () => {
    expect(validateProfileUpdate({ commonThemes: ['Praia'] }).error).toBeTruthy();
    expect(validateProfileUpdate({ commonThemes: ['Praia', 'Música'] }).error).toBeTruthy();
    expect(validateProfileUpdate({ commonThemes: ['Praia', 'Música', 'Tecnologia', 'Cinema', 'Esportes'] }).error).toBeTruthy();
    expect(validateProfileUpdate({ commonThemes: ['Praia', ' praia ', 'Música'] }).error).toBeTruthy();
    expect(validateProfileUpdate({ commonThemes: ['Praia', '', 'Música'] }).error).toBeTruthy();
    expect(validateProfileUpdate({ commonThemes: 'Praia, Música, Esportes' }).error).toBeTruthy();
  });
});
