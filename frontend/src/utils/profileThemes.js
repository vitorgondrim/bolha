import { PROFILE_THEME_OPTIONS } from './bubbleCategories';

export const PROFILE_THEME_MAX_LENGTH = 15;
export const profileThemeLength = (value) => Array.from(value).length;
export const SHORT_PROFILE_THEME_OPTIONS = [...new Set([
  'Cinema', 'Praia', 'Esportes', 'Música', 'Tecnologia', 'Habbo',
  ...PROFILE_THEME_OPTIONS.filter(theme => profileThemeLength(theme) <= PROFILE_THEME_MAX_LENGTH),
])];
