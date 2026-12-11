import { addRow } from "./grid.js";
import {
  setupChallengeHandlers,
  setupChallengeHandlersPrecise,
  startChallenge,
} from "./modes.js";
import { GAME_CONFIG } from "./config.js";
import { sound } from "./sound.js";

// Game state
const gameState = {
  rows: [],
  totalMarbles: 0,
  currentRowIndex: 0,
  challengeVisualFeedback: true, // In challenge mode: show ghost marbles and allow adjustments
  classicDrawMode: false, // false = improved (click anywhere), true = classic (must start at first box)
  currentTargetNumber: 0,
  // True while marbles from an answer or a mini-game are still dropping in.
  // Their boxes still count as empty until then, so input must wait.
  isPlacingMarbles: false,
  gameId: 0, // Bumped on every new game, so timers from the old one can tell
  currentStreak: 0,
  miniGamesUnlocked: 0, // Track how many mini-games have been unlocked
  streakRequirement: GAME_CONFIG.STREAK_TARGET, // Fixed streak requirement for mini-games
  maxLives: GAME_CONFIG.MAX_LIVES,
  currentLives: GAME_CONFIG.MAX_LIVES,
  currentLevel: 1, // Track player level based on score
  correctAnswers: 0, // Correct answers this game (main grid and mini-games)
  // The score is simply the number of marbles placed: one point per marble,
  // so a child can see where it comes from
  get score() {
    return this.totalMarbles;
  },
  // Calculate level based on score
  get level() {
    // Each level step needs LEVEL_MARBLES_BASE more marbles than the last
    // Level 1: 0-29, Level 2: 30-89, Level 3: 90-179, etc.
    // Formula: level = floor((sqrt(1 + 8*score/BASE) - 1) / 2) + 1
    return Math.floor((Math.sqrt(1 + 8 * this.score / GAME_CONFIG.LEVEL_MARBLES_BASE) - 1) / 2) + 1;
  },
  // Warm-up: mistakes don't cost hearts until WARM_UP_UNTIL_LEVEL
  get isWarmUp() {
    return this.level < GAME_CONFIG.WARM_UP_UNTIL_LEVEL;
  },
  // Calculate total score needed for a given level
  getScoreForLevel(level) {
    // Sum of arithmetic sequence: n * (n - 1) / 2 * BASE
    return (level - 1) * level / 2 * GAME_CONFIG.LEVEL_MARBLES_BASE;
  },
  // Calculate score needed for next level
  get scoreForNextLevel() {
    return this.getScoreForLevel(this.level + 1);
  },
  // Calculate score needed for current level
  get scoreForCurrentLevel() {
    return this.getScoreForLevel(this.level);
  },
};

// Base colors for each tens group (0-9, 10-19, 20-29, etc.)
// Harmonious palette that coordinates with UI colors (blues, purples, yellows)
const baseColors = [
  { label: "hsl(210, 65%, 55%)", marbleLight: "hsl(210, 65%, 65%)", marbleDark: "hsl(210, 65%, 40%)", name: "soft-blue" }, // 0-9
  { label: "hsl(175, 55%, 50%)", marbleLight: "hsl(175, 55%, 60%)", marbleDark: "hsl(175, 55%, 35%)", name: "teal" }, // 10-19
  { label: "hsl(140, 50%, 52%)", marbleLight: "hsl(140, 50%, 62%)", marbleDark: "hsl(140, 50%, 37%)", name: "mint" }, // 20-29
  { label: "hsl(90, 50%, 55%)", marbleLight: "hsl(90, 50%, 65%)", marbleDark: "hsl(90, 50%, 40%)", name: "lime" }, // 30-39
  { label: "hsl(45, 70%, 55%)", marbleLight: "hsl(45, 70%, 65%)", marbleDark: "hsl(45, 70%, 40%)", name: "gold" }, // 40-49
  { label: "hsl(25, 70%, 58%)", marbleLight: "hsl(25, 70%, 68%)", marbleDark: "hsl(25, 70%, 43%)", name: "orange" }, // 50-59
  { label: "hsl(15, 65%, 60%)", marbleLight: "hsl(15, 65%, 70%)", marbleDark: "hsl(15, 65%, 45%)", name: "coral" }, // 60-69
  { label: "hsl(340, 55%, 60%)", marbleLight: "hsl(340, 55%, 70%)", marbleDark: "hsl(340, 55%, 45%)", name: "rose" }, // 70-79
  { label: "hsl(300, 45%, 60%)", marbleLight: "hsl(300, 45%, 70%)", marbleDark: "hsl(300, 45%, 45%)", name: "magenta" }, // 80-89
  { label: "hsl(270, 50%, 65%)", marbleLight: "hsl(270, 50%, 70%)", marbleDark: "hsl(270, 50%, 50%)", name: "lavender" }, // 90-99
];

// ============================================
// Counter State Mutations
// ============================================
const counters = {
  // Marble counter operations
  incrementMarbles(amount = 1) {
    gameState.totalMarbles += amount;
  },

  resetMarbles() {
    gameState.totalMarbles = 0;
    gameState.currentLevel = 1;
  },

  // Streak counter operations
  incrementStreak() {
    gameState.currentStreak++;
  },

  resetStreak() {
    gameState.currentStreak = 0;
  },

  // Mini-game unlock operations
  incrementMiniGames() {
    gameState.miniGamesUnlocked++;
  },

  resetMiniGames() {
    gameState.miniGamesUnlocked = 0;
  },

  // Lives operations
  loseLife() {
    if (!gameState.isWarmUp && gameState.currentLives > 0) {
      gameState.currentLives--;
    }
  },

  gainLife() {
    if (gameState.currentLives < gameState.maxLives) {
      gameState.currentLives++;
    }
  },

  resetLives() {
    gameState.currentLives = gameState.maxLives;
  }
};

// ============================================
// Display Update Functions
// ============================================
const display = {
  updateMarbles() {
    const marbleCountNumber = document.getElementById("marble-count-number");
    const marbleCountProgressFill = document.getElementById("marble-count-progress-fill");
    const marbleCountBadge = document.getElementById("marble-count-badge");

    if (marbleCountNumber) {
      marbleCountNumber.textContent = gameState.totalMarbles;
    }

    if (marbleCountProgressFill) {
      // Show progress to next hundred (0-100)
      const marblesInCurrentHundred = gameState.totalMarbles % 100;
      const progress = (marblesInCurrentHundred / 100) * 100;
      marbleCountProgressFill.style.width = `${progress}%`;
    }

    // Update tooltip values
    const tooltipMarbleCount = document.getElementById("tooltip-marble-count");
    const tooltipNextCollapse = document.getElementById("tooltip-next-collapse");
    const tooltipNextCollapse2 = document.getElementById("tooltip-next-collapse-2");
    const tooltipMarbleProgress = document.getElementById("tooltip-marble-progress");

    if (tooltipMarbleCount) {
      const marblesInCurrentHundred = gameState.totalMarbles % 100;
      tooltipMarbleCount.textContent = marblesInCurrentHundred;
    }

    if (tooltipNextCollapse || tooltipNextCollapse2) {
      const nextCollapse = Math.ceil((gameState.totalMarbles + 1) / 100) * 100;
      if (tooltipNextCollapse) tooltipNextCollapse.textContent = nextCollapse;
      if (tooltipNextCollapse2) tooltipNextCollapse2.textContent = 100;
    }

    if (tooltipMarbleProgress) {
      const marblesInCurrentHundred = gameState.totalMarbles % 100;
      const progress = (marblesInCurrentHundred / 100) * 100;
      tooltipMarbleProgress.style.width = `${progress}%`;
    }

    // Always show marble count badge
    if (marbleCountBadge) {
      marbleCountBadge.classList.remove("hidden");
    }
  },

  updateLevel(animate = false) {
    const levelNumber = document.getElementById("level-number");
    const levelScoreProgress = document.getElementById("level-score-progress");
    const levelProgressFill = document.getElementById("level-progress-bar-fill");
    const levelDisplay = document.getElementById("level-display");

    if (levelNumber) {
      levelNumber.textContent = gameState.level;
    }

    // Calculate score progress for current level
    const scoreForCurrentLevel = gameState.scoreForCurrentLevel;
    const scoreForNextLevel = gameState.scoreForNextLevel;
    const pointsInCurrentLevel = gameState.score - scoreForCurrentLevel;
    const pointsNeededForNextLevel = scoreForNextLevel - scoreForCurrentLevel;

    if (levelScoreProgress) {
      levelScoreProgress.textContent = `${pointsInCurrentLevel}/${pointsNeededForNextLevel}`;
    }

    if (levelProgressFill) {
      const progress = (pointsInCurrentLevel / pointsNeededForNextLevel) * 100;
      levelProgressFill.style.width = `${progress}%`;
    }

    // Update tooltip values
    const tooltipLevel = document.getElementById("tooltip-level");
    const tooltipScore = document.getElementById("tooltip-score");
    const tooltipScoreNeeded = document.getElementById("tooltip-score-needed");
    const tooltipScoreNeeded2 = document.getElementById("tooltip-score-needed-2");
    const tooltipLevelProgress = document.getElementById("tooltip-level-progress");

    if (tooltipLevel) tooltipLevel.textContent = gameState.level;
    if (tooltipScore) tooltipScore.textContent = pointsInCurrentLevel;
    if (tooltipScoreNeeded) tooltipScoreNeeded.textContent = pointsNeededForNextLevel - pointsInCurrentLevel;
    if (tooltipScoreNeeded2) tooltipScoreNeeded2.textContent = pointsNeededForNextLevel;
    if (tooltipLevelProgress) {
      const progress = (pointsInCurrentLevel / pointsNeededForNextLevel) * 100;
      tooltipLevelProgress.style.width = `${progress}%`;
    }

    // Add bump animation when level increases
    if (animate && levelDisplay) {
      levelDisplay.classList.add("bump");
      setTimeout(() => {
        levelDisplay.classList.remove("bump");
      }, 300);
    }

    if (levelDisplay) {
      levelDisplay.classList.remove("hidden");
    }
  },

  updateStreak(animate = false) {
    const streakNumber = document.getElementById("streak-number");
    const streakTarget = document.getElementById("streak-target");
    const streakProgressFill = document.getElementById("streak-progress-bar-fill");
    const streakCounter = document.getElementById("streak-counter");

    const requirement = gameState.streakRequirement;

    if (streakNumber) {
      streakNumber.textContent = gameState.currentStreak;
    }

    if (streakTarget) {
      streakTarget.textContent = `/${requirement}`;
    }

    if (streakProgressFill) {
      const progress = Math.min((gameState.currentStreak / requirement) * 100, 100);
      streakProgressFill.style.width = `${progress}%`;
    }

    // "Heat" (0-1) makes the fire grow and glow as the streak builds
    if (streakCounter) {
      streakCounter.style.setProperty("--heat", Math.min(gameState.currentStreak / requirement, 1));
    }

    // Update tooltip values
    const tooltipStreak = document.getElementById("tooltip-streak");
    const tooltipStreakGoal = document.getElementById("tooltip-streak-goal");
    const tooltipStreakGoal2 = document.getElementById("tooltip-streak-goal-2");
    const tooltipStreakProgress = document.getElementById("tooltip-streak-progress");

    if (tooltipStreak) tooltipStreak.textContent = gameState.currentStreak;
    if (tooltipStreakGoal) tooltipStreakGoal.textContent = requirement;
    if (tooltipStreakGoal2) tooltipStreakGoal2.textContent = requirement;
    if (tooltipStreakProgress) {
      const progress = Math.min((gameState.currentStreak / requirement) * 100, 100);
      tooltipStreakProgress.style.width = `${progress}%`;
    }

    // Add bump animation when streak increases
    if (animate && streakCounter && gameState.currentStreak > 0) {
      streakCounter.classList.add("bump");
      setTimeout(() => {
        streakCounter.classList.remove("bump");
      }, 500);
    }

    if (streakCounter) {
      streakCounter.classList.remove("hidden");
    }
  },

  updateLives(animate = false) {
    const livesDisplay = document.getElementById("lives-display");
    if (!livesDisplay) return;

    // Always show lives display, but dim it during the warm-up
    livesDisplay.classList.remove("hidden");
    livesDisplay.classList.toggle("disabled", gameState.isWarmUp);

    // Update heart icons
    const hearts = livesDisplay.querySelectorAll(".heart");
    let changedHeartIndex = -1;

    hearts.forEach((heart, index) => {
      const wasAlive = heart.classList.contains("alive");
      const shouldBeAlive = index < gameState.currentLives;

      if (index < gameState.currentLives) {
        heart.classList.remove("lost");
        heart.classList.add("alive");
      } else {
        heart.classList.remove("alive");
        heart.classList.add("lost");
      }

      // Track which heart changed state
      if (wasAlive !== shouldBeAlive) {
        changedHeartIndex = index;
      }
    });

    // Animate only the heart that changed
    if (animate && changedHeartIndex !== -1) {
      const changedHeart = hearts[changedHeartIndex];
      changedHeart.classList.add("bump");
      setTimeout(() => {
        changedHeart.classList.remove("bump");
      }, 300);
    }

    // Update health gradient
    this.updateHealthGradient();
  },

  updateHealthGradient() {
    const gameContainer = document.querySelector(".game-container");
    if (!gameContainer) return;

    // Calculate shadow color based on current lives
    // 1 heart = red, 5 hearts = green, with smooth transitions in between
    const lives = gameState.currentLives;
    const maxLives = gameState.maxLives;

    let shadowColor;

    if (lives === 1) {
      // Red shadow (danger)
      shadowColor = "rgba(231, 76, 60, 0.3)";
    } else if (lives === 2) {
      // Orange-red shadow
      shadowColor = "rgba(230, 126, 34, 0.25)";
    } else if (lives === 3) {
      // Yellow shadow (warning)
      shadowColor = "rgba(241, 196, 15, 0.2)";
    } else if (lives === 4) {
      // Light green shadow
      shadowColor = "rgba(46, 204, 113, 0.15)";
    } else {
      // Full green shadow (healthy)
      shadowColor = "rgba(39, 174, 96, 0.15)";
    }

    // Update CSS variable
    gameContainer.style.setProperty("--health-shadow-color", shadowColor);
  },

  // Update all displays at once
  updateAll() {
    this.updateMarbles();
    this.updateStreak();
    this.updateLevel();
    this.updateLives();
    this.updateHealthGradient();
  }
};

// Grid no longer scrolls - rows naturally disappear at top when overflow occurs

// Track if this is the first game init
let isFirstGameInit = true;

// Initialize the game with one row
function initGame() {
  const gridContainer = document.getElementById("grid-container");
  gridContainer.innerHTML = ""; // Clear existing rows

  gameState.rows = [];
  gameState.currentRowIndex = 0;
  gameState.currentTargetNumber = 0;
  gameState.isPlacingMarbles = false;
  gameState.gameId++;

  // Reset all counters
  counters.resetMarbles();
  counters.resetStreak();
  gameState.correctAnswers = 0;
  counters.resetMiniGames();
  counters.resetLives();

  addRow();

  // Show the warm-up instructions only on first load
  startChallenge(isFirstGameInit);
  isFirstGameInit = false;
}

// Start the game when page loads
document.addEventListener("DOMContentLoaded", () => {
  initGame();
  setupChallengeHandlers();
  setupChallengeHandlersPrecise();

  // Setup sound toggle
  const soundBtn = document.getElementById("sound-btn");
  if (soundBtn) {
    // Drawn speaker icon in the button's text colour (emoji speakers render
    // as grey system glyphs that clash with the other icons)
    const speaker = '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/>';
    const waves = '<path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>';
    const cross = '<path d="M16 9.5l5 5M21 9.5l-5 5"/>';
    const icon = (inner) =>
      `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">${speaker}${inner}</svg>`;
    const updateSoundBtn = () => {
      const on = sound.isEnabled();
      soundBtn.innerHTML = icon(on ? waves : cross);
      soundBtn.setAttribute("aria-pressed", String(on));
    };
    updateSoundBtn();
    soundBtn.addEventListener("click", () => {
      sound.setEnabled(!sound.isEnabled());
      updateSoundBtn();
    });
  }

  // Setup new-game button. A game only reaches the high scores at game over,
  // so starting over throws it away: ask first once there's progress to lose.
  const resetBtn = document.getElementById("reset-btn");
  const newGameModal = document.getElementById("new-game-modal");
  if (resetBtn && newGameModal) {
    const closeNewGameModal = () => {
      newGameModal.style.display = "none";
      document.removeEventListener("keydown", onNewGameKey);
    };
    const onNewGameKey = (e) => {
      if (e.key === "Escape") closeNewGameModal();
    };

    resetBtn.addEventListener("click", () => {
      if (gameState.totalMarbles < GAME_CONFIG.CONFIRM_NEW_GAME_FROM_MARBLES) {
        initGame();
        return;
      }
      newGameModal.style.display = "flex";
      document.addEventListener("keydown", onNewGameKey);
      document.getElementById("new-game-cancel-btn").focus();
    });

    document.getElementById("new-game-cancel-btn").addEventListener("click", closeNewGameModal);
    newGameModal.querySelector(".modal-background").addEventListener("click", closeNewGameModal);
    document.getElementById("new-game-confirm-btn").addEventListener("click", () => {
      closeNewGameModal();
      initGame();
    });
  }

  // Setup instructions modal
  const instructionsBtn = document.getElementById("instructions-btn");
  const instructionsModal = document.getElementById("instructions-modal");
  const instructionsCloseBtn = document.getElementById("instructions-close-btn");

  if (instructionsBtn && instructionsModal) {
    // Open modal when button is clicked
    instructionsBtn.addEventListener("click", () => {
      instructionsModal.style.display = "flex";
    });

    // Close modal when close button is clicked
    if (instructionsCloseBtn) {
      instructionsCloseBtn.addEventListener("click", () => {
        instructionsModal.style.display = "none";
      });
    }

    // Close modal when clicking on backdrop
    const modalBackground = instructionsModal.querySelector(".modal-background");
    if (modalBackground) {
      modalBackground.addEventListener("click", () => {
        instructionsModal.style.display = "none";
      });
    }
  }

  // Setup game over modal play again button
  const playAgainBtn = document.getElementById("play-again-btn");
  const gameOverModal = document.getElementById("game-over-modal");
  if (playAgainBtn && gameOverModal) {
    playAgainBtn.addEventListener("click", () => {
      gameOverModal.style.display = "none";
      initGame();
    });
  }

  // Share score via the system share sheet, falling back to the clipboard
  const shareScoreBtn = document.getElementById("share-score-btn");
  if (shareScoreBtn) {
    shareScoreBtn.addEventListener("click", async () => {
      const text = `I placed ${gameState.totalMarbles} marbles and reached level ${gameState.level} in Marble Math!`;
      const url = window.location.href.replace(/(index|game)\.html.*$/, "").replace(/[?#].*$/, "");

      if (navigator.share) {
        try {
          await navigator.share({ title: "Marble Math", text, url });
        } catch (e) {
          // User closed the share sheet; nothing to do
        }
        return;
      }

      try {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        shareScoreBtn.textContent = "Copied!";
      } catch (e) {
        shareScoreBtn.textContent = "Could not copy";
      }
      setTimeout(() => {
        shareScoreBtn.textContent = "Share";
      }, 2000);
    });
  }

});

export {
  gameState,
  baseColors,
  counters,
  display,
};
