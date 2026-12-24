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

  it('accepts usernames using the existing registration rules and normalizes case', () => {
    expect(validateProfileUpdate({ username: '  New_User9  ' })).toEqual({ data: { username: 'new_user9' } });
    expect(validateProfileUpdate({ username: 'ab' }).error).toBeTruthy();
    expect(validateProfileUpdate({ username: 'invalid-nick' }).error).toBeTruthy();
    expect(validateProfileUpdate({ username: 'x'.repeat(21) }).error).toBeTruthy();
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

  it('limits new profile themes to 15 characters and preserves only unchanged legacy themes', () => {
    const legacy = 'Cultura e entretenimento';
    expect(validateProfileUpdate({ commonThemes: ['a'.repeat(15), 'Praia', 'Habbo'] }).data.commonThemes[0]).toHaveLength(15);
    expect(validateProfileUpdate({ commonThemes: ['a'.repeat(16), 'Praia', 'Habbo'] }).error).toBeTruthy();
    expect(validateProfileUpdate({ commonThemes: [legacy, 'Praia', 'Habbo'] }, { existingThemes: [legacy] }).data.commonThemes[0]).toBe(legacy);
    expect(validateProfileUpdate({ commonThemes: [legacy + '!', 'Praia', 'Habbo'] }, { existingThemes: [legacy] }).error).toBeTruthy();
    expect(validateProfileUpdate({ bio: 'Nova bio' }).data).toEqual({ bio: 'Nova bio' });
  });
});
