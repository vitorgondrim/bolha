const MAX_BIO_LENGTH = 160;
const MAX_PINNED_BADGE_LENGTH = 80;
const MAX_COMMON_THEME_LENGTH = 15;
const themeLength = (theme) => Array.from(theme).length;

const normalizeTheme = (theme) => theme
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const validateProfileUpdate = (body, { existingThemes = [], unlockedBadgeIds = [] } = {}) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Dados de perfil inválidos.' };
  }

  const updateData = {};
  if (Object.hasOwn(body, 'displayName')) {
    if (typeof body.displayName !== 'string' || Array.from(body.displayName.trim()).length > 40 || /[\r\n\t]/.test(body.displayName)) {
      return { error: 'O nome de exibição deve ter até 40 caracteres e uma linha.' };
    }
    updateData.displayName = body.displayName.trim();
  }
  if (Object.hasOwn(body, 'featuredBadges')) {
    const ids = body.featuredBadges;
    if (!Array.isArray(ids) || ids.length > 3 || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !unlockedBadgeIds.includes(id))) {
      return { error: 'Escolha até 3 conquistas diferentes já desbloqueadas.' };
    }
    updateData.featuredBadges = ids;
  }

  if (Object.hasOwn(body, 'username')) {
    if (typeof body.username !== 'string') {
      return { error: 'Nome de usuário inválido.' };
    }
    const username = body.username.trim().toLowerCase();
    if (username.length < 3 || username.length > 20 || !/^[a-z0-9_]+$/.test(username)) {
      return { error: 'O @nick deve ter de 3 a 20 caracteres e usar apenas letras, números e underline.' };
    }
    updateData.username = username;
  }

  if (Object.hasOwn(body, 'bio')) {
    if (typeof body.bio !== 'string' || body.bio.length > MAX_BIO_LENGTH) {
      return { error: `A biografia deve ser um texto de até ${MAX_BIO_LENGTH} caracteres.` };
    }
    updateData.bio = body.bio.trim();
  }

  if (Object.hasOwn(body, 'pinnedBadge')) {
    const badge = body.pinnedBadge;
    if (badge !== null && (typeof badge !== 'string' || badge.length > MAX_PINNED_BADGE_LENGTH)) {
      return { error: 'Emblema fixado inválido.' };
    }
    updateData.pinnedBadge = typeof badge === 'string' ? badge.trim() || null : null;
  }

  if (Object.hasOwn(body, 'commonThemes')) {
    const themes = body.commonThemes;
    if (!Array.isArray(themes) || ![0, 3, 4].includes(themes.length)) {
      return { error: 'Escolha nenhum tema ou selecione 3 ou 4 temas.' };
    }

    const normalizedThemes = [];
    const cleanThemes = [];
    for (const theme of themes) {
      const cleanTheme = typeof theme === 'string' ? theme.trim().replace(/\s+/g, ' ') : '';
      const legacy = typeof theme === 'string' && existingThemes.includes(theme.trim());
      if (
        typeof theme !== 'string'
        || themeLength(cleanTheme) < 2
        || (themeLength(cleanTheme) > MAX_COMMON_THEME_LENGTH && !legacy)
        || !/\p{L}/u.test(cleanTheme)
        || !/^[\p{L}\p{N}][\p{L}\p{N}\s&+.'’-]+$/u.test(cleanTheme)
      ) {
        return { error: `Cada tema novo deve ter de 2 a ${MAX_COMMON_THEME_LENGTH} caracteres.` };
      }

      const normalizedTheme = normalizeTheme(cleanTheme);
      if (normalizedThemes.includes(normalizedTheme)) {
        return { error: 'Os temas escolhidos devem ser diferentes.' };
      }
      normalizedThemes.push(normalizedTheme);
      cleanThemes.push(cleanTheme);
    }

    updateData.commonThemes = cleanThemes;
  }

  if (Object.keys(updateData).length === 0) {
    return { error: 'Informe um campo de perfil válido para atualizar.' };
  }

  return { data: updateData };
};

module.exports = { validateProfileUpdate };
