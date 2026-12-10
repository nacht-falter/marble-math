// High score tracking using localStorage

// v2: the score became the marble count; v1 bests (marbles x streak) aren't comparable
const STORAGE_KEY = 'marblemath_highscores_v2';

// Initialize or get high scores from localStorage
function getHighScores() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch (e) {
      console.error('Error parsing high scores:', e);
    }
  }

  // Default high scores
  return {
    bestScore: 0,
    highestLevel: 1,
    mostMarbles: 0,
    mostMiniGames: 0,
    totalGamesPlayed: 0,
    lastPlayed: null
  };
}

// Save high scores to localStorage
function saveHighScores(scores) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scores));
  } catch (e) {
    console.error('Error saving high scores:', e);
  }
}

// Update high scores with current game stats
function updateHighScores(gameStats) {
  const highScores = getHighScores();
  const isFirstGame = highScores.totalGamesPlayed === 0;
  let newRecord = false;

  // Only score and level are shown to the player, so only they count as records
  if (gameStats.score > highScores.bestScore) {
    highScores.bestScore = gameStats.score;
    newRecord = true;
  }

  if (gameStats.level > highScores.highestLevel) {
    highScores.highestLevel = gameStats.level;
    newRecord = true;
  }

  highScores.mostMarbles = Math.max(highScores.mostMarbles, gameStats.marbles);
  highScores.mostMiniGames = Math.max(highScores.mostMiniGames, gameStats.miniGames);

  // A first game always beats the defaults; don't call that a record
  if (isFirstGame) newRecord = false;

  highScores.totalGamesPlayed++;
  highScores.lastPlayed = new Date().toISOString();

  saveHighScores(highScores);

  return { highScores, newRecord };
}

// Reset high scores
function resetHighScores() {
  const defaultScores = {
    bestScore: 0,
    highestLevel: 1,
    mostMarbles: 0,
    mostMiniGames: 0,
    totalGamesPlayed: 0,
    lastPlayed: null
  };
  saveHighScores(defaultScores);
  return defaultScores;
}

export {
  getHighScores,
  updateHighScores,
  resetHighScores
};
