const MAX_BIO_LENGTH = 160;
const MAX_PINNED_BADGE_LENGTH = 80;
const MAX_COMMON_THEME_LENGTH = 40;

const normalizeTheme = (theme) => theme
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const validateProfileUpdate = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Dados de perfil inválidos.' };
  }

  const updateData = {};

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
      if (
        typeof theme !== 'string'
        || theme.trim().length < 2
        || theme.trim().length > MAX_COMMON_THEME_LENGTH
        || !/\p{L}/u.test(theme.trim())
        || !/^[\p{L}\p{N}][\p{L}\p{N}\s&+.'’-]{1,39}$/u.test(theme.trim())
      ) {
        return { error: 'Cada tema deve ter de 2 a 40 letras ou números.' };
      }

      const cleanTheme = theme.trim().replace(/\s+/g, ' ');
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
