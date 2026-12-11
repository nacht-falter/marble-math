// Game Configuration
export const GAME_CONFIG = {
  STREAK_TARGET: 10, // Correct answers needed to unlock mini-game
  MAX_LIVES: 5, // Maximum hearts player can have
  LEVEL_MARBLES_BASE: 30, // Each level needs 30 more marbles than the step before
  // Level 1: 0-29 marbles, Level 2: 30-89, Level 3: 90-179, Level 4: 180-299, etc.
  // Tuned by simulation to roughly match the old pace (marbles x streak, base 100)

  // Challenge mode difficulty settings by level
  // Allows for future expansion with additional difficulty parameters
  CHALLENGE_DIFFICULTY: {
    VISUAL_FEEDBACK_UNTIL_LEVEL: 10, // Show ghost marbles and allow adjustments until this level
  },

  WARM_UP_UNTIL_LEVEL: 2, // Mistakes don't cost hearts below this level

  // The new-game button asks first once a game has this many marbles; with
  // fewer, there's little to lose and the question would only be in the way
  CONFIRM_NEW_GAME_FROM_MARBLES: 20,
};
