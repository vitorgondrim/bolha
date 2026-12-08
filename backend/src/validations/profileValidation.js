const MAX_BIO_LENGTH = 160;
const MAX_PINNED_BADGE_LENGTH = 80;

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

  if (Object.keys(updateData).length === 0) {
    return { error: 'Informe um campo de perfil válido para atualizar.' };
  }

  return { data: updateData };
};

module.exports = { validateProfileUpdate };
