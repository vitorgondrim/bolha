/**
 * Reversible public feature gate. Set to `full` to re-enable new DM activity
 * and purchases; existing conversations, privacy controls and processing stay
 * available while the public interface is in lean mode.
 */
const EXPERIENCE_MODE = process.env.NODE_ENV === 'test' && process.env.BOLHA_EXPERIENCE_MODE === 'full' ? 'full' : 'lean';
const isLeanMode = () => EXPERIENCE_MODE === 'lean';

const blockInLeanMode = (req, res, next) => {
  if (!isLeanMode()) return next();
  return res.status(410).json({
    success: false,
    message: 'Esta ação está temporariamente fora da experiência atual.',
  });
};

module.exports = { EXPERIENCE_MODE, isLeanMode, blockInLeanMode };
