import {
  gameState,
  counters,
  display,
} from "./main.js";

import {
  updateHighScores,
  getHighScores
} from "./highscores.js";

import {
  addRow,
  collapseToHundred,
  collapseToThousand,
  getFirstEmptyBox,
} from "./grid.js";

import { GAME_CONFIG } from "./config.js";
import { sound } from "./sound.js";
import { effects } from "./effects.js";

// ============================================
// Animation constants
// ============================================
const MARBLE_STAGGER_DELAY = 30; // ms between each marble in staggered animation
const MARBLE_PLACEMENT_BUFFER = 50; // ms buffer after last marble placement

// Like setTimeout, but dropped if the game is reset in the meantime, so
// marbles still dropping in from the old game don't land in (or count
// toward) the new one
function laterInThisGame(fn, delay) {
  const gameId = gameState.gameId;
  return setTimeout(() => {
    if (gameState.gameId === gameId) fn();
  }, delay);
}

// ============================================
// Module-level cleanup functions
// ============================================
let challengeCleanup = null;
let miniGridDrawingCleanup = null;
let miniGridPreciseCleanup = null;

// ============================================
// Helper Functions for Marble Placement
// ============================================

// Helper: Create a marble element and place it in a box
function createAndPlaceMarble(box) {
  const newMarble = document.createElement("div");
  newMarble.className = "marble marble-drop";
  newMarble.addEventListener("animationend", () => newMarble.classList.remove("marble-drop"), { once: true });

  // Each marble is one point (the score is the marble count)
  counters.incrementMarbles();
  newMarble.textContent = gameState.totalMarbles;

  // Get current row for color
  const rowElement = box.parentElement;
  const rowData = gameState.rows.find(
    (r) => r.element && r.element.querySelector(".row") === rowElement,
  );

  if (rowData && rowData.color) {
    newMarble.style.background = `radial-gradient(circle at 30% 30%, ${rowData.color.marbleLight}, ${rowData.color.marbleDark})`;
  }

  box.appendChild(newMarble);

  if (rowData) {
    rowData.marbleCount++;
  }

  // Pop for each marble; a ten, hundred or thousand gets its own sound.
  // (Hundred and thousand effects run from handleCollapse, on the new bar.)
  const total = gameState.totalMarbles;
  if (total % 1000 === 0) {
    sound.thousand();
  } else if (total % 100 === 0) {
    sound.hundred();
  } else if (total % 10 === 0) {
    sound.ten();
    effects.ten(rowElement);
  } else {
    sound.marble((total - 1) % 10);
  }

  return rowData;
}

// Wrong answer on the main grid: the streak is lost. Losing a streak of a
// few answers gets its own sound and badge effect, so a streak feels worth keeping.
const STREAK_LOSS_FEEDBACK_FROM = 3;
function breakStreak() {
  if (gameState.currentStreak === 0) return;
  if (gameState.currentStreak >= STREAK_LOSS_FEEDBACK_FROM) {
    sound.streakLost();
    effects.streakLost(document.getElementById("streak-counter"));
  }
  counters.resetStreak();
  display.updateStreak();
}

// Helper: Update challenge difficulty based on level
function updateChallengeDifficulty() {
  const currentLevel = gameState.level;
  const visualFeedbackUntilLevel = GAME_CONFIG.CHALLENGE_DIFFICULTY.VISUAL_FEEDBACK_UNTIL_LEVEL;
  gameState.challengeVisualFeedback = currentLevel < visualFeedbackUntilLevel;
}

// Helper: Check for level-up and update difficulty
function checkForLevelUpAndDifficultyChange(previousLevel) {
  const newLevel = gameState.level;
  gameState.currentLevel = newLevel;
  const leveledUp = newLevel > previousLevel;

  // Update challenge difficulty if level changed
  if (leveledUp) {
    sound.levelUp();

    // Leaving the warm-up: from now on mistakes cost hearts
    if (previousLevel < GAME_CONFIG.WARM_UP_UNTIL_LEVEL && newLevel >= GAME_CONFIG.WARM_UP_UNTIL_LEVEL) {
      updateModeUI();
      display.updateLives();
      showModeChangeInstructions("warmup-over");
    }

    const previousVisualFeedback = gameState.challengeVisualFeedback;
    updateChallengeDifficulty();

    // If visual feedback setting changed, update UI classes
    if (previousVisualFeedback !== gameState.challengeVisualFeedback) {
      updateModeUI();

      // Show modal when entering precise mode (visual feedback disabled)
      if (!gameState.challengeVisualFeedback) {
        showModeChangeInstructions("precise");
      }
    }
  }

  return { newLevel, leveledUp };
}

// Add marbles to the grid one by one (mini-game reward)
function placeMarblesInGrid(marbleCount) {
  gameState.isPlacingMarbles = true;

  // Collect all boxes that need marbles first
  const boxesToFill = [];
  let currentRow = gameState.rows[gameState.currentRowIndex];

  for (let i = 0; i < marbleCount; i++) {
    if (!currentRow) {
      if (gameState.currentRowIndex >= gameState.rows.length) {
        addRow(false);
      }
      currentRow = gameState.rows[gameState.currentRowIndex];
    }

    let emptyBoxIndex = currentRow.boxes.findIndex(
      (box) => !hasRealMarble(box) && !box.querySelector('.temp-marker'),
    );

    if (emptyBoxIndex === -1) {
      gameState.currentRowIndex++;

      if (gameState.currentRowIndex >= gameState.rows.length) {
        addRow(false);
      }

      currentRow = gameState.rows[gameState.currentRowIndex];
      emptyBoxIndex = 0;
    }

    // Store box to fill later
    const box = currentRow.boxes[emptyBoxIndex];
    boxesToFill.push(box);

    // Temporarily mark as filled so next iteration finds next empty box
    const tempMarker = document.createElement('div');
    tempMarker.className = 'temp-marker';
    box.appendChild(tempMarker);
  }

  // Remove temp markers
  boxesToFill.forEach(box => {
    const marker = box.querySelector('.temp-marker');
    if (marker) marker.remove();
  });

  // Post-placement cleanup
  const finishPlacement = () => {
    gameState.isPlacingMarbles = false;

    // Ensure there's always at least one regular (non-collapsed) row available
    const hasRegularRow = gameState.rows.some((row) => !row.isCollapsed);
    if (!hasRegularRow) {
      addRow();
      gameState.currentRowIndex = gameState.rows.length - 1;
    } else {
      // Check if current row is now full and we need to prepare the next row
      let currentRow = gameState.rows[gameState.currentRowIndex];
      if (currentRow && currentRow.boxes.length > 0) {
        const currentRowFull = currentRow.boxes.every((box) =>
          hasRealMarble(box),
        );
        if (
          currentRowFull &&
          gameState.currentRowIndex === gameState.rows.length - 1
        ) {
          // Current row is full and it's the last row, so add a new empty row
          addRow();
          // Move to the new row
          gameState.currentRowIndex++;
        }
      }
    }

    // Update displays - check if level changed for animation
    const previousLevel = gameState.currentLevel;
    const { leveledUp } = checkForLevelUpAndDifficultyChange(previousLevel);

    display.updateMarbles();
    display.updateLevel(leveledUp);

    // Ensure there's always an empty row at the bottom
    ensureEmptyRowBelowLastRow();

    // Update target-box highlight
    document.querySelectorAll(".box.target-box").forEach((box) => {
      box.classList.remove("target-box");
    });
    const firstEmptyBox = getFirstEmptyBox();
    if (firstEmptyBox) {
      firstEmptyBox.box.classList.add("target-box");
    }
  };

  // Place marbles with a stagger, checking for collapses after each one
  boxesToFill.forEach((box, index) => {
    laterInThisGame(() => {
      createAndPlaceMarble(box);
      handleCollapse();
    }, index * MARBLE_STAGGER_DELAY);
  });

  // Run cleanup after all marbles are placed
  const totalDelay = boxesToFill.length * MARBLE_STAGGER_DELAY + MARBLE_PLACEMENT_BUFFER;
  laterInThisGame(finishPlacement, totalDelay);
}

// Generate a new target number for draw mode
function generateTargetNumber() {
  const level = gameState.level;

  // Progressive difficulty: both min and max increase by 1 per level
  // Level 1: 1-10, Level 2: 2-11, Level 3: 3-12, etc.
  // Cap at reasonable maximum (30)
  const min = level;
  const max = Math.min(9 + level, 30);

  gameState.currentTargetNumber = Math.floor(Math.random() * (max - min + 1)) + min;
  updateTargetDisplay();
}

// Update the target number display
function updateTargetDisplay() {
  const targetNumber = document.getElementById("target-number");
  if (targetNumber) {
    targetNumber.textContent = gameState.currentTargetNumber;
  }
}

// Setup challenge mode handlers (with visual feedback - ghost marbles while clicking)
function setupChallengeHandlers() {
  // Clean up previous handlers if they exist
  if (challengeCleanup) {
    challengeCleanup();
    challengeCleanup = null;
  }

  const gridContainer = document.getElementById("grid-container");
  let isDrawing = false;
  let drawStartBox = null;
  let lastRowAddY = -Infinity; // Track Y position where we last added a row
  let lastHoveredBox = null; // Track which box we last hovered over

  // Helper function to start drawing
  function startDrawing(box) {
    if (!gameState.challengeVisualFeedback) return;
    if (gameState.isPlacingMarbles) return;
    if (!box) return;

    // Check if this box has a real marble (ghost marbles don't count)
    if (hasRealMarble(box)) return;

    const firstEmptyBox = getFirstEmptyBox();
    if (!firstEmptyBox) return;

    if (gameState.classicDrawMode) {
      // Classic mode: must start at the first empty box
      if (box !== firstEmptyBox.box) {
        return;
      }
    }
    // Improved mode: can start at any empty box

    isDrawing = true;
    drawStartBox = firstEmptyBox.box; // Always use first empty box as start
    lastRowAddY = -Infinity; // Reset Y position tracking

    // Show ghost marbles from first empty box to clicked box
    const boxesToFill = getBoxesFromStartToHover(drawStartBox, box);
    boxesToFill.forEach((b) => addGhostMarble(b));
  }

  // Event handlers (named functions for cleanup)
  const handleMouseLeave = () => {
    if (!isDrawing) {
      clearAllGhostMarbles();
    }
  };

  const handleMouseDown = (e) => {
    const box = e.target.closest(".box");
    startDrawing(box);
    e.preventDefault();
  };

  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const element = document.elementFromPoint(touch.clientX, touch.clientY);
      const box = element?.closest(".box");
      startDrawing(box);
      e.preventDefault();
    }
  };

  gridContainer.addEventListener("mouseleave", handleMouseLeave);
  gridContainer.addEventListener("mousedown", handleMouseDown);
  gridContainer.addEventListener("touchstart", handleTouchStart, { passive: false });

  // Helper function for draw move and hover preview
  function handleDrawMove(box, clientY) {
    if (!gameState.challengeVisualFeedback) return;
    // Don't preview over (or clear the ghosts of) marbles still dropping in
    if (gameState.isPlacingMarbles && !isDrawing) return;

    // Only update if the box changed (avoid unnecessary updates on every pixel move)
    if (box === lastHoveredBox) return;
    lastHoveredBox = box;

    // If hovering over gap between boxes, keep ghost marbles visible (don't clear)
    if (!box) {
      return;
    }

    // Check if this box has a real marble (not just ghost marbles)
    if (hasRealMarble(box)) {
      if (!isDrawing) {
        clearAllGhostMarbles();
      }
      return;
    }

    // Determine start box based on whether we're drawing or just hovering
    let startBox;
    if (isDrawing) {
      startBox = drawStartBox;
    } else {
      const firstEmptyBox = getFirstEmptyBox();
      if (!firstEmptyBox) return;
      startBox = firstEmptyBox.box;
    }

    // Get all empty boxes from start to current hover
    const boxesToFill = getBoxesFromStartToHover(startBox, box);

    // Clear all existing ghost marbles
    clearAllGhostMarbles();

    // Add ghost marbles to all boxes in range
    boxesToFill.forEach((b) => addGhostMarble(b));
  }

  const handleMouseMove = (e) => {
    const box = e.target?.closest ? e.target.closest(".box") : null;
    handleDrawMove(box, e.clientY);
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const element = document.elementFromPoint(touch.clientX, touch.clientY);
      const box = element?.closest(".box");
      handleDrawMove(box, touch.clientY);
      if (isDrawing) e.preventDefault(); // Prevent scrolling only while drawing
    }
  };

  document.addEventListener("mousemove", handleMouseMove);
  document.addEventListener("touchmove", handleTouchMove, { passive: false });

  // Helper function to end drawing
  function endDrawing() {
    if (!isDrawing) return;

    isDrawing = false;

    // Count ghost marbles
    const ghostMarbles = document.querySelectorAll(".ghost-marble");
    const drawnCount = ghostMarbles.length;

    // Get the boxes with ghost marbles
    const drawnBoxes = Array.from(ghostMarbles).map(
      (marble) => marble.parentElement,
    );

    // Check if count matches target
    const isCorrect = drawnCount === gameState.currentTargetNumber;

    if (isCorrect) {
      // Correct! Convert ghost marbles to real marbles
      fillDrawnBoxes(drawnBoxes, true);
    } else {
      // Clear ghost marbles for incorrect answers
      drawnBoxes.forEach((box) => {
        const ghost = box.querySelector('.ghost-marble');
        if (ghost) ghost.remove();
      });
      // Incorrect! Show error and clear
      fillDrawnBoxes(drawnBoxes, false);
      // For ERROR case: remove unnecessary empty rows
      removeUnnecessaryEmptyRows();

      // Lose a life and check for game over
      counters.loseLife();
      display.updateLives(true);
      if (gameState.currentLives === 0) {
        showGameOver();
      }
    }

    drawStartBox = null;
  }

  const handleMouseUp = () => {
    endDrawing();
  };

  const handleTouchEnd = () => {
    endDrawing();
  };

  document.addEventListener("mouseup", handleMouseUp);
  document.addEventListener("touchend", handleTouchEnd);

  // Store cleanup function
  challengeCleanup = () => {
    gridContainer.removeEventListener("mouseleave", handleMouseLeave);
    gridContainer.removeEventListener("mousedown", handleMouseDown);
    gridContainer.removeEventListener("touchstart", handleTouchStart);
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("touchmove", handleTouchMove);
    document.removeEventListener("mouseup", handleMouseUp);
    document.removeEventListener("touchend", handleTouchEnd);
  };
}

// Setup challenge mode click handlers (no visual feedback - precise clicking)
function setupChallengeHandlersPrecise() {
  const gridContainer = document.getElementById("grid-container");

  // Helper function to handle box click
  function handleBoxClick(box) {
    if (gameState.challengeVisualFeedback) return;
    if (gameState.isPlacingMarbles) return;
    if (!box) return;

    // Get the first empty box
    const firstEmptyBox = getFirstEmptyBox();
    if (!firstEmptyBox) return;

    // Calculate how many marbles to place
    const targetCount = gameState.currentTargetNumber;

    // Get all empty boxes in order
    const allEmptyBoxes = [];
    gameState.rows.forEach((row) => {
      if (!row.isCollapsed && row.boxes) {
        row.boxes.forEach((b) => {
          if (!hasRealMarble(b)) {
            allEmptyBoxes.push(b);
          }
        });
      }
    });

    // Find the index of the clicked box
    const clickedIndex = allEmptyBoxes.indexOf(box);
    if (clickedIndex === -1) return; // Clicked box is not empty

    // The target count should land exactly on the clicked box
    // So we need to place targetCount marbles starting from the first empty box
    // and the last marble should land on the clicked box
    // This means: clickedIndex should equal targetCount - 1
    const isCorrect = (clickedIndex === targetCount - 1);

    // Get the boxes that will be filled (for correct answers)
    const boxesToFill = allEmptyBoxes.slice(0, targetCount);

    // Get the boxes from first empty to clicked box (for error feedback)
    const boxesToClickedBox = allEmptyBoxes.slice(0, clickedIndex + 1);

    if (isCorrect) {
      // Correct answer! Show ghost marbles first
      gameState.isPlacingMarbles = true;
      boxesToFill.forEach((b) => addGhostMarble(b));

      // Fill the boxes after a brief delay (ghost marbles will be cleared by fillDrawnBoxes)
      laterInThisGame(() => {
        fillDrawnBoxes(boxesToFill, true);
      }, 150);
    } else {
      // Incorrect answer - show error feedback on all boxes from first empty to clicked box
      sound.wrong();
      boxesToClickedBox.forEach((b) => b.classList.add("feedback-incorrect"));
      setTimeout(() => {
        boxesToClickedBox.forEach((b) => b.classList.remove("feedback-incorrect"));
      }, 500);

      breakStreak();

      // Lose a life and check for game over
      counters.loseLife();
      display.updateLives(true);
      if (gameState.currentLives === 0) {
        showGameOver();
      }
    }
  }

  // Mouse click handler
  gridContainer.addEventListener("click", (e) => {
    const box = e.target.closest(".box");
    handleBoxClick(box);
  });

  // Touch handler
  gridContainer.addEventListener("touchend", (e) => {
    if (e.changedTouches.length === 1) {
      const touch = e.changedTouches[0];
      const element = document.elementFromPoint(touch.clientX, touch.clientY);
      const box = element?.closest(".box");
      handleBoxClick(box);
      e.preventDefault();
    }
  }, { passive: false });
}

// ============================================
// Shared Drawing Helper Functions
// ============================================

// Add a ghost marble to a box
function addGhostMarble(box) {
  if (!box || box.querySelector(".ghost-marble")) return;

  const ghost = document.createElement("div");
  ghost.className = "marble ghost-marble";
  box.appendChild(ghost);
}

// Clear all ghost marbles
function clearAllGhostMarbles() {
  document.querySelectorAll(".ghost-marble").forEach((ghost) => ghost.remove());
}

// Check if box has a real marble (not just ghost marbles)
function hasRealMarble(box) {
  return box && box.querySelector(".marble:not(.ghost-marble)");
}

// Get boxes in range between startBox and endBox (only empty boxes)
function getBoxesInRange(allBoxes, startBox, endBox) {
  const startIndex = allBoxes.indexOf(startBox);
  const endIndex = allBoxes.indexOf(endBox);
  if (startIndex === -1 || endIndex === -1) return [];

  const minIndex = Math.min(startIndex, endIndex);
  const maxIndex = Math.max(startIndex, endIndex);

  const boxes = [];
  for (let i = minIndex; i <= maxIndex; i++) {
    if (!hasRealMarble(allBoxes[i])) {
      boxes.push(allBoxes[i]);
    }
  }
  return boxes;
}

// Get all empty boxes from start to hover position
function getBoxesFromStartToHover(startBox, hoverBox) {
  if (!startBox || !hoverBox) return [];

  // Get all boxes in order (main grid specific: from gameState.rows, excluding collapsed)
  const allBoxes = [];
  gameState.rows.forEach((row) => {
    if (!row.isCollapsed && row.boxes) {
      row.boxes.forEach((box) => allBoxes.push(box));
    }
  });

  // Use shared helper for range-finding logic
  return getBoxesInRange(allBoxes, startBox, hoverBox);
}

// Collapse handler: turns full rows into tens, hundreds and thousands
// Returns the current row after a collapse
function handleCollapse() {
  if (gameState.totalMarbles % 1000 === 0 && gameState.totalMarbles > 0) {
    // Remove any regular rows that might exist
    const gridContainer = document.getElementById("grid-container");
    const regularRowsToRemove = gameState.rows.filter(
      (row) => !row.isCollapsed,
    );
    regularRowsToRemove.forEach((row) => {
      const index = gameState.rows.indexOf(row);
      if (index > -1) {
        gameState.rows.splice(index, 1);
      }
      row.element.classList.add("collapsing-out");
      setTimeout(() => {
        if (row.element.parentNode) {
          gridContainer.removeChild(row.element);
        }
      }, 500);
    });

    // Collapse hundred-boxes into thousand row
    const thousandRow = collapseToThousand(gameState.totalMarbles);
    effects.thousand(thousandRow.element.querySelector(".thousand-box"));

    // Reset row index
    gameState.currentRowIndex = gameState.rows.length;

    // Only create a new row if there are no regular rows left
    // (ensureEmptyRowBelowLastRow may have already created one)
    const hasRegularRow = gameState.rows.some((row) => !row.isCollapsed);
    if (!hasRegularRow) {
      addRow();
      gameState.currentRowIndex = gameState.rows.length - 1;
    } else {
      // Find the first regular row
      const firstRegularIndex = gameState.rows.findIndex((row) => !row.isCollapsed);
      gameState.currentRowIndex = firstRegularIndex;
    }

    // Return the current row
    return gameState.rows[gameState.currentRowIndex];
  } else if (gameState.totalMarbles % 100 === 0 && gameState.totalMarbles > 0) {
    // Collapse rows
    const hundredRow = collapseToHundred(gameState.totalMarbles);
    effects.hundred(hundredRow.element.querySelector(".hundred-box"));

    // Reset row index
    gameState.currentRowIndex = gameState.rows.length;

    // Only create a new row if there are no regular rows left
    // (ensureEmptyRowBelowLastRow may have already created one)
    const hasRegularRow = gameState.rows.some((row) => !row.isCollapsed);
    if (!hasRegularRow) {
      addRow();
      gameState.currentRowIndex = gameState.rows.length - 1;
    } else {
      // Find the first regular row
      const firstRegularIndex = gameState.rows.findIndex((row) => !row.isCollapsed);
      gameState.currentRowIndex = firstRegularIndex;
    }

    // Return the current row
    return gameState.rows[gameState.currentRowIndex];
  }

  return null; // No collapse occurred
}

// Check for collapses at milestones (used by draw mode)
function checkForCollapses() {
  handleCollapse();
}

function generateMathProblem(level) {
  let num1, num2, answer, text, currentCap;

  // Define allowed operations based on level (every 3 levels)
  const operations = [];
  if (level >= 1) operations.push(0); // Addition
  if (level >= 4) operations.push(1); // Subtraction
  if (level >= 7) operations.push(2); // Multiplication
  if (level >= 10) operations.push(3); // Division

  const operation = operations[Math.floor(Math.random() * operations.length)];

  // Levels 1-3: Addition only, cap 15
  if (level <= 3) {
    currentCap = 15;

    switch (operation) {
      case 0: // Addition
        do {
          num1 = Math.floor(Math.random() * 7) + 2; // 2-8
          num2 = Math.floor(Math.random() * 7) + 2; // 2-8
          answer = num1 + num2;
        } while (answer > currentCap);
        text = `${num1} + ${num2}`;
        break;
    }

  // Levels 4-6: Addition + Subtraction, cap 20
  } else if (level <= 6) {
    currentCap = 20;

    switch (operation) {
      case 0: // Addition
        do {
          num1 = Math.floor(Math.random() * 8) + 5; // 5-12
          num2 = Math.floor(Math.random() * 8) + 5; // 5-12
          answer = num1 + num2;
        } while (answer > currentCap);
        text = `${num1} + ${num2}`;
        break;

      case 1: // Subtraction
        do {
          num1 = Math.floor(Math.random() * 9) + 10; // 10-18
          num2 = Math.floor(Math.random() * 6) + 3; // 3-8
          answer = num1 - num2;
        } while (answer > currentCap || answer < 2);
        text = `${num1} − ${num2}`;
        break;
    }

  // Levels 7-9: Add Multiplication, cap 30
  } else if (level <= 9) {
    currentCap = 30;

    switch (operation) {
      case 0: // Addition
        do {
          num1 = Math.floor(Math.random() * 8) + 8; // 8-15
          num2 = Math.floor(Math.random() * 8) + 8; // 8-15
          answer = num1 + num2;
        } while (answer > currentCap);
        text = `${num1} + ${num2}`;
        break;

      case 1: // Subtraction
        do {
          num1 = Math.floor(Math.random() * 11) + 15; // 15-25
          num2 = Math.floor(Math.random() * 8) + 5; // 5-12
          answer = num1 - num2;
        } while (answer > currentCap || answer < 5);
        text = `${num1} − ${num2}`;
        break;

      case 2: // Multiplication (times tables)
        do {
          num1 = Math.floor(Math.random() * 5) + 2; // 2-6
          num2 = Math.floor(Math.random() * 5) + 2; // 2-6
          answer = num1 * num2;
        } while (answer > currentCap);
        text = `${num1} × ${num2}`;
        break;
    }

  // Levels 10-12: Add Division, cap 40
  } else if (level <= 12) {
    currentCap = 40;

    switch (operation) {
      case 0: // Addition
        do {
          num1 = Math.floor(Math.random() * 12) + 10; // 10-21
          num2 = Math.floor(Math.random() * 12) + 10; // 10-21
          answer = num1 + num2;
        } while (answer > currentCap);
        text = `${num1} + ${num2}`;
        break;

      case 1: // Subtraction
        do {
          num1 = Math.floor(Math.random() * 20) + 25; // 25-44
          num2 = Math.floor(Math.random() * 15) + 8; // 8-22
          answer = num1 - num2;
        } while (answer > currentCap || answer < 10);
        text = `${num1} − ${num2}`;
        break;

      case 2: // Multiplication
        do {
          num1 = Math.floor(Math.random() * 6) + 3; // 3-8
          num2 = Math.floor(Math.random() * 6) + 3; // 3-8
          answer = num1 * num2;
        } while (answer > currentCap);
        text = `${num1} × ${num2}`;
        break;

      case 3: // Division (friendly divisors)
        do {
          num2 = [2, 3, 4, 5][Math.floor(Math.random() * 4)]; // Only 2, 3, 4, 5
          answer = Math.floor(Math.random() * 15) + 8; // 8-22
          num1 = answer * num2;
        } while (answer > currentCap);
        text = `${num1} ÷ ${num2}`;
        break;
    }

  // Levels 13+: All operations, cap 50
  } else {
    currentCap = 50;

    switch (operation) {
      case 0: // Addition
        do {
          num1 = Math.floor(Math.random() * 15) + 15; // 15-29
          num2 = Math.floor(Math.random() * 15) + 15; // 15-29
          answer = num1 + num2;
        } while (answer > currentCap);
        text = `${num1} + ${num2}`;
        break;

      case 1: // Subtraction
        do {
          num1 = Math.floor(Math.random() * 25) + 40; // 40-64
          num2 = Math.floor(Math.random() * 20) + 10; // 10-29
          answer = num1 - num2;
        } while (answer > currentCap || answer < 15);
        text = `${num1} − ${num2}`;
        break;

      case 2: // Multiplication
        do {
          num1 = Math.floor(Math.random() * 7) + 4; // 4-10
          num2 = Math.floor(Math.random() * 7) + 4; // 4-10
          answer = num1 * num2;
        } while (answer > currentCap);
        text = `${num1} × ${num2}`;
        break;

      case 3: // Division
        do {
          num2 = Math.floor(Math.random() * 6) + 2; // 2-7
          answer = Math.floor(Math.random() * 20) + 15; // 15-34
          num1 = answer * num2;
        } while (answer > currentCap);
        text = `${num1} ÷ ${num2}`;
        break;
    }
  }

  return { text, answer, currentCap };
}

// Show mini-game when streak requirement is reached
function showMiniGame() {
  const modal = document.getElementById("mini-game-modal");
  if (!modal) return;

  sound.miniGame();

  // Clear any ghost marbles from main grid
  clearAllGhostMarbles();

  // Generate math problem based on difficulty
  const level = gameState.level;
  const problem = generateMathProblem(level);

  // Store the correct answer for validation
  modal.dataset.correctAnswer = problem.answer;
  delete modal.dataset.answered;

  // Update problem display
  const problemDisplay = document.getElementById("mini-game-problem");
  if (problemDisplay) {
    problemDisplay.textContent = problem.text;
  }

  // Create mini-grid with enough rows for the current level's cap
  createMiniGrid(problem.currentCap);

  // Ensure target display container is disabled (should already be disabled from earlier)
  const targetContainer = document.querySelector(".target-number-container");
  if (targetContainer) {
    targetContainer.classList.add("disabled-for-minigame");
  }

  // Show modal
  modal.style.display = "flex";
}

// Create the mini-grid with enough rows to fit the current level's cap
function createMiniGrid(currentCap) {
  const container = document.getElementById("mini-grid-container");
  if (!container) return;

  // Clear existing grid
  container.innerHTML = "";

  // Update container class based on visual feedback for cursor styling
  container.classList.remove("visual-feedback", "no-visual-feedback");
  // Use visual feedback setting to determine cursor style in mini-grid
  container.classList.add(gameState.challengeVisualFeedback ? "visual-feedback" : "no-visual-feedback");

  // Calculate number of rows needed for this level's cap (each row has 10 boxes)
  const rowsNeeded = Math.ceil(currentCap / 10);

  // Create the needed rows
  for (let rowNum = 0; rowNum < rowsNeeded; rowNum++) {
    const row = document.createElement("div");
    row.className = "mini-row";

    for (let boxNum = 0; boxNum < 10; boxNum++) {
      const box = document.createElement("div");
      box.className = "mini-box box"; // Add "box" class for compatibility

      // Add target-box class to the first box
      if (rowNum === 0 && boxNum === 0) {
        box.classList.add("target-box");
      }

      row.appendChild(box);
    }

    container.appendChild(row);
  }

  // Setup handlers for mini-grid based on current challenge difficulty
  if (!gameState.challengeVisualFeedback) {
    setupMiniGridPreciseMode();
  } else {
    setupMiniGridDrawing();
  }
}

// Setup drawing mechanism for mini-grid (reusing main grid logic)
function setupMiniGridDrawing() {
  // Clean up previous handlers if they exist
  if (miniGridDrawingCleanup) {
    miniGridDrawingCleanup();
    miniGridDrawingCleanup = null;
  }

  const container = document.getElementById("mini-grid-container");
  if (!container) return;

  let isDrawing = false;
  let drawStartBox = null;
  let lastHoveredBox = null;

  // Get all mini boxes in order
  function getAllMiniBoxes() {
    const rows = Array.from(container.querySelectorAll(".mini-row"));
    return rows.flatMap(row => Array.from(row.querySelectorAll(".box")));
  }

  // Get first empty box (ignoring ghost marbles)
  function getFirstEmptyMiniBox() {
    const allBoxes = getAllMiniBoxes();
    return allBoxes.find(b => !hasRealMarble(b));
  }

  // Get boxes from start to hover (same logic as main grid)
  function getMiniBoxesFromStartToHover(startBox, hoverBox) {
    const allBoxes = getAllMiniBoxes();
    // Use shared helper for range-finding logic
    return getBoxesInRange(allBoxes, startBox, hoverBox);
  }

  function startDrawing(box) {
    if (!box) return;

    // Check if this box has a real marble (ghost marbles don't count)
    if (hasRealMarble(box)) return;

    const firstEmptyBox = getFirstEmptyMiniBox();
    if (!firstEmptyBox) return;

    if (gameState.classicDrawMode) {
      // Classic mode: must start at the first empty box
      if (box !== firstEmptyBox) {
        return;
      }
    }
    // Improved mode: can start at any empty box

    isDrawing = true;
    drawStartBox = firstEmptyBox; // Always use first empty box as start

    // Show ghost marbles from first empty box to clicked box
    const boxesToFill = getMiniBoxesFromStartToHover(drawStartBox, box);
    boxesToFill.forEach(b => addGhostMarble(b)); // Reuse main grid function
  }

  function handleDrawMove(box) {
    // Only update if the box changed
    if (box === lastHoveredBox) return;
    lastHoveredBox = box;

    // If hovering over gap between boxes, keep ghost marbles visible
    if (!box) return;

    // Check if this box has a real marble (not just ghost marbles)
    if (hasRealMarble(box)) {
      if (!isDrawing) {
        clearAllGhostMarbles();
      }
      return;
    }

    // Determine start box based on whether we're drawing or just hovering
    let startBox;
    if (isDrawing) {
      startBox = drawStartBox;
    } else {
      const firstEmptyBox = getFirstEmptyMiniBox();
      if (!firstEmptyBox) return;
      startBox = firstEmptyBox;
    }

    const boxesToFill = getMiniBoxesFromStartToHover(startBox, box);
    clearAllGhostMarbles(); // Reuse main grid function
    boxesToFill.forEach(b => addGhostMarble(b)); // Reuse main grid function
  }

  function endDrawing() {
    if (!isDrawing) return;
    isDrawing = false;

    // Validate answer
    validateMiniGameAnswer();

    drawStartBox = null;
  }

  // Event handlers (named functions for cleanup)
  const handleMouseLeave = () => {
    if (!isDrawing) {
      clearAllGhostMarbles();
    }
  };

  const handleMouseDown = (e) => {
    const box = e.target.closest(".box");
    if (box) {
      startDrawing(box);
      e.preventDefault();
    }
  };

  const handleMouseMove = (e) => {
    const box = e.target?.closest ? e.target.closest(".box") : null;
    handleDrawMove(box);
  };

  const handleMouseUp = () => {
    endDrawing();
  };

  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const element = document.elementFromPoint(touch.clientX, touch.clientY);
      const box = element?.closest(".box");
      if (box) {
        startDrawing(box);
        e.preventDefault();
      }
    }
  };

  const handleTouchMove = (e) => {
    if (!isDrawing) return;
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const element = document.elementFromPoint(touch.clientX, touch.clientY);
      const box = element?.closest(".box");
      handleDrawMove(box);
      e.preventDefault();
    }
  };

  const handleTouchEnd = () => {
    endDrawing();
  };

  container.addEventListener("mouseleave", handleMouseLeave);
  container.addEventListener("mousedown", handleMouseDown);
  document.addEventListener("mousemove", handleMouseMove);
  document.addEventListener("mouseup", handleMouseUp);
  container.addEventListener("touchstart", handleTouchStart, { passive: false });
  document.addEventListener("touchmove", handleTouchMove, { passive: false });
  document.addEventListener("touchend", handleTouchEnd, { passive: false });

  // Store cleanup function
  miniGridDrawingCleanup = () => {
    container.removeEventListener("mouseleave", handleMouseLeave);
    container.removeEventListener("mousedown", handleMouseDown);
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);
    container.removeEventListener("touchstart", handleTouchStart);
    document.removeEventListener("touchmove", handleTouchMove);
    document.removeEventListener("touchend", handleTouchEnd);
  };
}

// Setup precise mode mechanism for mini-grid (no visual feedback)
function setupMiniGridPreciseMode() {
  // Clean up previous handlers if they exist
  if (miniGridPreciseCleanup) {
    miniGridPreciseCleanup();
    miniGridPreciseCleanup = null;
  }

  const container = document.getElementById("mini-grid-container");
  if (!container) return;

  // Get all mini boxes in order
  function getAllMiniBoxes() {
    const rows = Array.from(container.querySelectorAll(".mini-row"));
    return rows.flatMap(row => Array.from(row.querySelectorAll(".box")));
  }

  // Get the correct answer from modal
  const modal = document.getElementById("mini-game-modal");
  const targetCount = parseInt(modal?.dataset.correctAnswer || 0);

  function handleBoxClick(box) {
    if (!box) return;

    const allBoxes = getAllMiniBoxes();

    // Get all empty boxes
    const allEmptyBoxes = allBoxes.filter(b => !hasRealMarble(b));

    // Find the index of the clicked box in empty boxes
    const clickedIndex = allEmptyBoxes.indexOf(box);
    if (clickedIndex === -1) return; // Clicked box is not empty

    // Check if this is the correct box (where the targetCount-th marble lands)
    const isCorrect = (clickedIndex === targetCount - 1);

    // Get the boxes that will be filled
    const boxesToFill = allEmptyBoxes.slice(0, targetCount);

    if (isCorrect) {
      // Show ghost marbles
      boxesToFill.forEach((b) => addGhostMarble(b));

      // Validate after brief delay, passing the boxes for target mode
      setTimeout(() => {
        validateMiniGameAnswer(boxesToFill);
      }, 150);
    } else {
      // Incorrect - show error feedback on clicked box
      box.classList.add("feedback-incorrect");
      setTimeout(() => {
        box.classList.remove("feedback-incorrect");
      }, 500);
    }
  }

  // Event handlers (named functions for cleanup)
  const handleClick = (e) => {
    const box = e.target.closest(".box");
    handleBoxClick(box);
  };

  const handleTouchEnd = (e) => {
    if (e.changedTouches.length === 1) {
      const touch = e.changedTouches[0];
      const element = document.elementFromPoint(touch.clientX, touch.clientY);
      const box = element?.closest(".box");
      handleBoxClick(box);
      e.preventDefault();
    }
  };

  container.addEventListener("click", handleClick);
  container.addEventListener("touchend", handleTouchEnd, { passive: false });

  // Store cleanup function
  miniGridPreciseCleanup = () => {
    container.removeEventListener("click", handleClick);
    container.removeEventListener("touchend", handleTouchEnd);
  };
}

// Validate the mini-game answer
function validateMiniGameAnswer(boxesFromPreciseMode = null) {
  const modal = document.getElementById("mini-game-modal");
  const container = document.getElementById("mini-grid-container");
  if (!modal || !container) return;

  // One answer per mini-game: a quick second tap or draw while the modal
  // closes would otherwise place the reward marbles twice
  if (modal.dataset.answered) return;
  modal.dataset.answered = "true";

  const correctAnswer = parseInt(modal.dataset.correctAnswer);

  let drawnBoxes;
  let userAnswer;

  if (boxesFromPreciseMode) {
    // Precise mode: boxes are passed directly from click handler
    drawnBoxes = boxesFromPreciseMode;
    userAnswer = drawnBoxes.length;
  } else {
    // Visual feedback mode: count ghost marbles
    const ghostMarbles = container.querySelectorAll(".ghost-marble");
    userAnswer = ghostMarbles.length;
    drawnBoxes = Array.from(ghostMarbles).map(ghost => ghost.parentElement);
  }

  const isCorrect = userAnswer === correctAnswer;

  const modalContent = modal.querySelector(".mini-game-content");

  if (isCorrect) {
    sound.miniGameWon();
    gameState.correctAnswers++;

    // Show success feedback (green boxes with ghost marbles still visible)
    drawnBoxes.forEach((box) => {
      box.classList.remove("target-box", "feedback-incorrect", "feedback-preview");
      box.classList.add("feedback-correct");
    });

    if (modalContent) {
      modalContent.classList.add("shine");
    }

    // Gain a life for successful mini-game completion
    counters.gainLife();
    display.updateLives(true);

    // After brief delay, clear ghost marbles and place real marbles
    setTimeout(() => {
      drawnBoxes.forEach((box) => {
        // Clear ghost marble
        const ghost = box.querySelector('.ghost-marble');
        if (ghost) ghost.remove();

        // Remove green feedback
        box.classList.remove("feedback-correct");

        // Create and add a real marble to this box
        const marble = document.createElement("div");
        marble.className = "marble";
        box.appendChild(marble);
      });

      // Start collapse animation immediately
      const firstEmptyBox = getFirstEmptyBox();

      if (firstEmptyBox && modalContent) {
        const modalRect = modalContent.getBoundingClientRect();
        const targetRect = firstEmptyBox.box.getBoundingClientRect();

        const deltaX = targetRect.left + (targetRect.width / 2) - (modalRect.left + modalRect.width / 2);
        const deltaY = targetRect.top + (targetRect.height / 2) - (modalRect.top + modalRect.height / 2);

        modalContent.style.setProperty('--collapse-x', `${deltaX}px`);
        modalContent.style.setProperty('--collapse-y', `${deltaY}px`);
        modalContent.classList.add("collapse-to-target");
      }

      const modalBackground = modal.querySelector(".modal-background");
      if (modalBackground) {
        modalBackground.classList.add("fade-out");
      }

      setTimeout(() => {
          if (modalContent) {
            modalContent.classList.remove("collapse-to-target");
            modalContent.classList.remove("shine");
            modalContent.style.transform = "";
            modalContent.style.opacity = "";
            modalContent.style.removeProperty('--collapse-x');
            modalContent.style.removeProperty('--collapse-y');
          }
          const modalBackground = modal.querySelector(".modal-background");
          if (modalBackground) {
            modalBackground.classList.remove("fade-out");
          }

          modal.style.display = "none";
          container.innerHTML = "";

          // Re-enable target display container and generate new target
          const targetContainer = document.querySelector(".target-number-container");
          if (targetContainer) {
            targetContainer.classList.remove("disabled-for-minigame");
          }

          // Generate new target number after mini game closes
          generateTargetNumber();

          // Start placing marbles in main grid after modal has fully collapsed
          clearAllGhostMarbles();
          placeMarblesInGrid(correctAnswer);
        }, 600);
    }, 100); // Reduced delay for faster response
  } else {
    sound.wrong();

    // Show error feedback (red boxes)
    drawnBoxes.forEach((box) => box.classList.add("feedback-incorrect"));

    // Add shake animation to modal
    if (modalContent) {
      modalContent.classList.add("shake");
    }

    // Wait for shake, then slide out to side
    setTimeout(() => {
      if (modalContent) {
        modalContent.classList.remove("shake");
        modalContent.classList.add("slide-out-side");
      }

      // Fade out the modal background
      const modalBackground = modal.querySelector(".modal-background");
      if (modalBackground) {
        modalBackground.classList.add("fade-out");
      }

      // Wait for slide animation, then close modal
      setTimeout(() => {
        // Remove animation classes and reset transforms
        if (modalContent) {
          modalContent.classList.remove("slide-out-side");
          modalContent.style.transform = "";
          modalContent.style.opacity = "";
        }
        if (modalBackground) {
          modalBackground.classList.remove("fade-out");
        }

        // Close modal
        modal.style.display = "none";
        container.innerHTML = ""; // Clean up

        // Re-enable target display container and generate new target
        const targetContainer = document.querySelector(".target-number-container");
        if (targetContainer) {
          targetContainer.classList.remove("disabled-for-minigame");
        }

        // Generate new target number after mini game closes
        generateTargetNumber();

        // Update target-box highlight for next empty box
        document.querySelectorAll(".box.target-box").forEach((box) => {
          box.classList.remove("target-box");
        });
        const firstEmptyBox = getFirstEmptyBox();
        if (firstEmptyBox) {
          firstEmptyBox.box.classList.add("target-box");
        }
      }, 500); // Wait for slide animation
    }, 500); // Show red feedback and shake
  }
}

// Fill drawn boxes with marbles and validate
function fillDrawnBoxes(boxes, isCorrect) {
  if (isCorrect) {
    // Pitch climbs with the streak this answer extends
    sound.correct(Math.min(gameState.currentStreak + 1, gameState.streakRequirement));
    gameState.correctAnswers++;
    gameState.isPlacingMarbles = true;

    // Show success feedback (green boxes with ghost marbles still visible)
    boxes.forEach((box) => box.classList.add("feedback-correct"));

    // Wait briefly to show green feedback, then start staggering
    laterInThisGame(() => {
      // Remove green feedback from all boxes before starting animation
      boxes.forEach((box) => box.classList.remove("feedback-correct"));

      // Convert ghost marbles to real marbles one by one
      boxes.forEach((box, index) => {
        laterInThisGame(() => {
          // Clear ghost marble
          const ghost = box.querySelector('.ghost-marble');
          if (ghost) ghost.remove();

          // Add real marble
          createAndPlaceMarble(box);
          // Check for collapses after adding each marble
          checkForCollapses();
        }, index * MARBLE_STAGGER_DELAY);
      });
    }, 200); // Brief delay to show green feedback

    // Wait for all marbles to be placed before updating displays
    const totalDelay = 200 + boxes.length * MARBLE_STAGGER_DELAY + MARBLE_PLACEMENT_BUFFER;
    laterInThisGame(() => {
        gameState.isPlacingMarbles = false;

        // Update displays - check if level changed for animation
        const previousLevel = gameState.currentLevel;
        const { newLevel, leveledUp } = checkForLevelUpAndDifficultyChange(previousLevel);

        display.updateMarbles();
        display.updateLevel(leveledUp);

        // Check if we need to add a new row FIRST
        ensureEmptyRowAvailable();

        // Also ensure there's an empty row below the last row
        ensureEmptyRowBelowLastRow();

        // Remove unnecessary empty rows
        removeUnnecessaryEmptyRows();

        // Then update currentRowIndex to the first row with empty boxes
      for (let i = 0; i < gameState.rows.length; i++) {
        const row = gameState.rows[i];
        const hasEmptyBoxes =
          !row.isCollapsed && row.boxes.some((box) => !hasRealMarble(box));

        // Debug: show what's in the boxes
        if (!row.isCollapsed && row.boxes) {
          const boxStates = row.boxes.map((box) => {
            if (!hasRealMarble(box)) return "EMPTY";
            const children = Array.from(box.childNodes);
            return children.map((c) => c.className || c.nodeName).join(",");
          });
        }

        if (hasEmptyBoxes) {
          gameState.currentRowIndex = i;
          break;
        }
      }

      // Update streak
      let willShowMiniGame = false;
      // Only increment streak if we haven't reached the requirement yet
      // This prevents going from 5/5 to 6/5, 7/5, etc.
      if (gameState.currentStreak < gameState.streakRequirement) {
        counters.incrementStreak();
        display.updateStreak(true); // Animate on increase

        // Check if we've just reached the requirement
        if (gameState.currentStreak >= gameState.streakRequirement) {
          willShowMiniGame = true;

          // Immediately disable target display to show mini game is coming
          const targetContainer = document.querySelector(".target-number-container");
          if (targetContainer) {
            targetContainer.classList.add("disabled-for-minigame");
          }

          laterInThisGame(() => {
            showMiniGame();
            counters.incrementMiniGames();
            counters.resetStreak();
            display.updateStreak();
          }, 500);
        }
      }

      // Only generate new target and update highlights if we're NOT about to show a mini game
      if (!willShowMiniGame) {
        // Generate new target number
        generateTargetNumber();

        // Update target-box highlight for next empty box
        document.querySelectorAll(".box.target-box").forEach((box) => {
          box.classList.remove("target-box");
        });
        const firstEmptyBox = getFirstEmptyBox();
        if (firstEmptyBox) {
          firstEmptyBox.box.classList.add("target-box");
        }
      }
    }, totalDelay); // Wait for all marbles to be placed
  } else {
    sound.wrong();

    // Show error feedback
    boxes.forEach((box) => box.classList.add("feedback-incorrect"));

    setTimeout(() => {
      boxes.forEach((box) => box.classList.remove("feedback-incorrect"));
    }, 500);

    breakStreak();
  }
}

// Ensure there's always an empty row available
function ensureEmptyRowAvailable() {
  const hasRegularRow = gameState.rows.some((row) => !row.isCollapsed);

  if (!hasRegularRow) {
    addRow();
    gameState.currentRowIndex = gameState.rows.length - 1;
    return;
  }

  // Check if current row is full
  const currentRow = gameState.rows[gameState.currentRowIndex];

  if (currentRow && currentRow.boxes.length > 0) {
    const currentRowFull = currentRow.boxes.every((box) => hasRealMarble(box));

    if (
      currentRowFull &&
      gameState.currentRowIndex === gameState.rows.length - 1
    ) {
      addRow();
      gameState.currentRowIndex++;
    }
  }
}

// Remove unnecessary empty rows (but keep enough for the current max target)
function removeUnnecessaryEmptyRows() {
  // Get all regular (non-collapsed) rows
  const regularRows = gameState.rows.filter((row) => !row.isCollapsed);

  if (regularRows.length <= 1) {
    return;
  }

  // Calculate max possible target for current level (same logic as ensureEmptyRowBelowLastRow)
  const level = gameState.level;
  const maxTargetForLevel = Math.min(9 + level, 30);

  // Count total empty boxes
  let totalEmptyBoxes = 0;
  regularRows.forEach(row => {
    totalEmptyBoxes += row.boxes.filter(b => !hasRealMarble(b)).length;
  });

  // Find the last row that has ANY content
  let lastRowWithContent = null;
  let lastRowWithContentIndex = -1;

  for (let i = regularRows.length - 1; i >= 0; i--) {
    const row = regularRows[i];
    if (row.boxes.some((box) => hasRealMarble(box))) {
      lastRowWithContent = row;
      lastRowWithContentIndex = i;
      break;
    }
  }

  if (lastRowWithContentIndex === -1) {
    // All rows are empty - keep enough for max target, remove the rest
    const rowsToRemove = [];

    for (let i = regularRows.length - 1; i >= 0; i--) {
      // Only remove if we'd still have enough empty boxes after removal
      if (totalEmptyBoxes - 10 >= maxTargetForLevel) {
        rowsToRemove.push(regularRows[i]);
        totalEmptyBoxes -= 10;
      }
    }

    if (rowsToRemove.length > 0) {
      const gridContainer = document.getElementById("grid-container");

      // Remove from gameState immediately (for game logic)
      rowsToRemove.forEach((row) => {
        const index = gameState.rows.indexOf(row);
        if (index > -1) {
          gameState.rows.splice(index, 1);
        }
      });

      // Animate rows out with fade
      rowsToRemove.forEach((row) => {
        row.element.classList.add("fading-out");
      });

      // Wait for animation to complete, then remove from DOM
      setTimeout(() => {
        rowsToRemove.forEach((row) => {
          if (row.element.parentNode) {
            gridContainer.removeChild(row.element);
          }
        });
      }, 500);
    }
    return;
  }

  // All rows after the last row with content that are empty can be removed
  // BUT only if we still have enough empty boxes for max target
  const rowsToRemove = [];
  for (let i = regularRows.length - 1; i > lastRowWithContentIndex; i--) {
    const row = regularRows[i];
    const isEmpty = row.boxes.every((box) => !hasRealMarble(box));

    if (isEmpty) {
      // Only remove if we'd still have enough empty boxes after removal
      if (totalEmptyBoxes - 10 >= maxTargetForLevel) {
        rowsToRemove.push(row);
        totalEmptyBoxes -= 10;
      }
    }
  }

  if (rowsToRemove.length === 0) {
    return;
  }

  const gridContainer = document.getElementById("grid-container");

  // Remove from gameState immediately (for game logic)
  rowsToRemove.forEach((row) => {
    const index = gameState.rows.indexOf(row);
    if (index > -1) {
      gameState.rows.splice(index, 1);
    }
  });

  // Animate rows out with fade
  rowsToRemove.forEach((row) => {
    row.element.classList.add("fading-out");
  });

  // Wait for animation to complete, then remove from DOM
  setTimeout(() => {
    rowsToRemove.forEach((row) => {
      if (row.element.parentNode) {
        gridContainer.removeChild(row.element);
      }
    });
  }, 500);
}

// Ensure there are enough empty rows to accommodate the current max target number
function ensureEmptyRowBelowLastRow() {
  // Get all regular (non-collapsed) rows
  const regularRows = gameState.rows.filter((row) => !row.isCollapsed);

  // Count total empty boxes available
  let totalEmptyBoxes = 0;
  regularRows.forEach(row => {
    totalEmptyBoxes += row.boxes.filter(b => !hasRealMarble(b)).length;
  });

  // In challenge mode, ensure enough empty boxes for the max target
  // Calculate max possible target for current level (same logic as generateTargetNumber)
  const level = gameState.level;
  const maxTargetForLevel = Math.min(9 + level, 30);

  // Add rows until we have enough empty boxes for the max target
  while (totalEmptyBoxes < maxTargetForLevel) {
    addRow();
    totalEmptyBoxes += 10; // Each new row adds 10 empty boxes
  }
}

// Show mode change instructions
function showModeChangeInstructions(mode) {
  const modal = document.getElementById("mode-change-modal");
  const title = document.getElementById("mode-change-title");
  const instructionContainer = document.getElementById("mode-change-instruction");
  const continueBtn = document.getElementById("mode-change-continue-btn");

  if (!modal || !title || !instructionContainer || !continueBtn) return;

  if (mode === "warmup") {
    title.textContent = "🐣 Warm-up";
    instructionContainer.innerHTML = `
      <p>Add the correct number of marbles to the board. Build streaks to unlock mini-games!</p>
      <p>Mistakes don't cost hearts until you reach level 2.</p>
    `;
  } else if (mode === "warmup-over") {
    title.textContent = "🎯 Warm-up complete!";
    instructionContainer.innerHTML = `
      <p>From now on, every mistake costs a heart.</p>
    `;
  } else if (mode === "precise") {
    title.textContent = "⚡ Precision Mode";
    instructionContainer.innerHTML = `
      <p>No preview! Click the exact target box.</p>
    `;
  }

  modal.style.display = "flex";

  // Remove any existing listeners and add new one
  const newBtn = continueBtn.cloneNode(true);
  continueBtn.parentNode.replaceChild(newBtn, continueBtn);

  const closeModal = () => {
    modal.style.display = "none";
  };

  newBtn.addEventListener("click", closeModal);

  // Also allow background click to close
  const background = modal.querySelector(".modal-background");
  if (background) {
    background.addEventListener("click", closeModal, { once: true });
  }
}

// Start a new game on a fresh grid
function startChallenge(showInstructions = false) {
  updateChallengeDifficulty();
  counters.resetLives();
  updateModeUI();
  generateTargetNumber();
  display.updateAll();

  if (showInstructions) {
    showModeChangeInstructions("warmup");
  }
}

// Update UI based on current difficulty
function updateModeUI() {
  const gridContainer = document.getElementById("grid-container");
  const modeIcon = document.getElementById("mode-icon");
  const modeLabel = document.getElementById("mode-label");

  // Remove target-box from all boxes first
  document.querySelectorAll(".box.target-box").forEach((box) => {
    box.classList.remove("target-box");
  });

  // Update cursor style based on difficulty
  if (gridContainer) {
    gridContainer.classList.remove("visual-feedback", "no-visual-feedback");
    gridContainer.classList.add("challenge-mode");
    gridContainer.classList.add(
      gameState.challengeVisualFeedback ? "visual-feedback" : "no-visual-feedback",
    );
  }

  // Highlight the first empty box (only when visual feedback is enabled)
  if (gameState.challengeVisualFeedback) {
    const firstEmptyBox = getFirstEmptyBox();
    if (firstEmptyBox) {
      firstEmptyBox.box.classList.add("target-box");
    }
  }

  // Update mode indicator icon and label
  if (modeIcon && modeLabel) {
    if (gameState.isWarmUp) {
      modeIcon.textContent = "🐣";
      modeLabel.textContent = "Warm-up";
    } else if (gameState.challengeVisualFeedback) {
      modeIcon.textContent = "🎯"; // Target for easier challenge
      modeLabel.textContent = "Challenge Mode";
    } else {
      modeIcon.textContent = "⚡"; // Lightning for harder challenge
      modeLabel.textContent = "Challenge Mode";
    }
  }
}

// Friendly headline for the level reached
function gameOverTitle(level) {
  if (level >= 6) return "Great game!";
  if (level >= 3) return "Well played!";
  return "Good try!";
}

// Count a number up from 0; with `ticks`, play a soft tick as it climbs.
// Returns a cancel function.
function countUp(element, target, { ticks = false, onDone = null } = {}) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || target <= 0) {
    element.textContent = target;
    if (onDone) onDone();
    return () => {};
  }

  let cancelled = false;
  const duration = Math.min(1600, 600 + target * 2);
  const start = performance.now();
  let lastTick = 0;

  const step = (now) => {
    if (cancelled) return;
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    element.textContent = Math.round(target * eased);
    if (ticks && t < 1 && now - lastTick > 90) {
      sound.tick();
      lastTick = now;
    }
    if (t < 1) {
      requestAnimationFrame(step);
    } else if (onDone) {
      onDone();
    }
  };
  requestAnimationFrame(step);
  return () => {
    cancelled = true;
  };
}

let cancelGameOverCountUp = () => {};

// Show game over modal
function showGameOver() {
  const modal = document.getElementById("game-over-modal");
  if (!modal) return;

  const score = gameState.score;
  const level = gameState.level;

  // Compare against the best from before this game, then record this game
  const previous = getHighScores();
  const isFirstGame = previous.totalGamesPlayed === 0;
  const { highScores, newRecord } = updateHighScores({
    score,
    level,
    marbles: gameState.totalMarbles,
    miniGames: gameState.miniGamesUnlocked
  });

  // Headline
  const titleEl = document.getElementById("game-over-title");
  titleEl.textContent = newRecord ? "🏆 New record!" : gameOverTitle(level);
  titleEl.classList.toggle("is-record", newRecord);

  // Stats
  document.getElementById("final-level").textContent = level;
  document.getElementById("final-correct").textContent = gameState.correctAnswers;
  document.getElementById("final-minigames").textContent = gameState.miniGamesUnlocked;

  // One line comparing with the personal best
  const bestEl = document.getElementById("game-over-best");
  let bestText;
  let isClose = false;
  if (newRecord) {
    bestText = score > previous.bestScore
      ? `Your previous best was ${previous.bestScore} marbles.`
      : "You reached your highest level yet!";
  } else if (isFirstGame) {
    bestText = "Your first game! Can you beat it next time?";
  } else {
    const gap = highScores.bestScore - score;
    if (gap === 0) {
      bestText = "You matched your best score!";
      isClose = true;
    } else if (gap <= Math.max(20, highScores.bestScore * 0.2)) {
      bestText = `So close! Only ${gap} more marbles to beat your best.`;
      isClose = true;
    } else {
      bestText = `Your best: ${highScores.bestScore} marbles (level ${highScores.highestLevel}).`;
    }
  }
  bestEl.textContent = bestText;
  bestEl.classList.toggle("is-close", isClose);

  // Show modal; the score counts up once the title has popped in
  const scoreEl = document.getElementById("final-score");
  scoreEl.textContent = "0";
  modal.style.display = "flex";

  if (!newRecord) sound.gameOver();

  cancelGameOverCountUp();
  let cancelled = false;
  let cancelCount = () => {};
  const timer = setTimeout(() => {
    cancelCount = countUp(scoreEl, score, {
      ticks: newRecord,
      onDone: () => {
        if (!newRecord || modal.style.display === "none") return;
        sound.record();
        effects.record(titleEl);
      },
    });
  }, 300);
  cancelGameOverCountUp = () => {
    if (cancelled) return;
    cancelled = true;
    clearTimeout(timer);
    cancelCount();
  };
}

export {
  setupChallengeHandlers,
  setupChallengeHandlersPrecise,
  updateModeUI,
  startChallenge,
  showMiniGame,
  showGameOver,
  showModeChangeInstructions,
};
