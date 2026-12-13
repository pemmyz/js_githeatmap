window.HeatmapApp = window.HeatmapApp || {};

document.addEventListener('DOMContentLoaded', () => {
    const App = window.HeatmapApp;
    const $ = App.$;
    const $$ = App.$$;

    // --- UI SYNC ---
    App.updateUIFromState = () => {
        App.updateToolUI();
        App.updateBrushUI();
        App.updatePaletteUI();
        App.updateThresholdsUI();
        App.updateFramesUI();
        App.updateTotalContributions();
        $('#anim-fps').value = App.state.animation.fps;
        $('#anim-fps-display').textContent = App.state.animation.fps;
        $('#anim-onion-skin').checked = App.state.animation.onionSkin;
        $('#anim-stable-months').checked = App.state.animation.stableMonths;
    };

    // --- GAME MODE ---
    App.setPanelsInteractive = (isInteractive) => {
        const allSections = $$('#tools-panel .panel-section, #timeline-panel .panel-section');

        allSections.forEach(section => {
            const header = section.querySelector('h3');
            const isViewSection = header && header.textContent === 'View';
            const shouldBeDisabled = !isInteractive && !isViewSection;

            section.style.opacity = shouldBeDisabled ? '0.5' : '1';
            section.querySelectorAll('button, input, select').forEach(el => {
                if (el.id === 'add-layer-btn' && App.state.game.active) {
                    el.disabled = false;
                } else {
                    el.disabled = shouldBeDisabled;
                }
            });
        });
    };

    App.updateGameUI = () => {
        const pauseBtn = $('#game-pause');
        if (pauseBtn) pauseBtn.textContent = App.state.game.paused ? 'Resume' : 'Pause';

        const isGol = App.state.game.currentGame === 'gol';
        $('#game-difficulty-label').classList.toggle('hidden', isGol);
        $('#gol-speed-label').classList.toggle('hidden', !isGol);
        $('#gol-randomize').classList.toggle('hidden', !isGol);

        const speed = App.state.game.golSpeed || 5;
        $('#gol-speed').value = speed;
        $('#gol-speed-display').textContent = speed >= 31 ? 'Unlimited' : `${speed}/s`;
    };

    App.startGame = () => {
        App.activeGames = [];
        App.state.game.paused = false;
        App.updateGameUI();

        const addLayerBtn = $('#add-layer-btn');
        const difficulty = App.state.game.difficulty;
        const palette = App.state.palette;
        const totalContributionsContainer = $('#total-contributions-container');

        let initialGrid = null;
        if (App.state.game.combinedMode && App.editorFramesBackup) {
            const backupLayer = App.editorFramesBackup[App.editorFrameIndexBackup]?.layers[App.editorLayerIndexBackup];
            if (backupLayer) initialGrid = backupLayer.cells;
        }

        const gameFrame = App.state.frames[0];
        const numLayers = gameFrame.layers.length;

        if (App.state.game.currentGame === 'gol') {
            const gol = new GameOfLife(App.state.game.golSpeed || 5, palette);
            const hasLiveCells = initialGrid && initialGrid.some(col => col.some(cell => cell && cell.count > 0));
            if (hasLiveCells) {
                App.state.frames[0].layers.forEach((layer, idx) => {
                    layer.cells = idx === 0 ? JSON.parse(JSON.stringify(initialGrid)) : App.generateGridData();
                });
            } else {
                App.state.frames[0].layers.forEach(layer => { layer.cells = App.generateGridData(); });
                gol.seedRandom(App.state.frames[0].layers);
            }
            App.rebuildDrawingAreasDOM();
            App.activeGames.push(gol);
            totalContributionsContainer.innerHTML = `Generation: <span id="game-score">0</span>`;
        } else {
            App.state.frames[0].layers.forEach(layer => { layer.cells = App.generateGridData(); });
            App.renderAllLayers();
            let gameInstance = null;
            switch (App.state.game.currentGame) {
                case 'block-auto':
                    gameInstance = new BlockAutoGame(difficulty, palette, initialGrid, numLayers);
                    break;
                case 'tetris':
                    gameInstance = new SidewaysTetris(palette, numLayers);
                    break;
                case 'snake':
                    gameInstance = new SnakeGame(difficulty, palette, numLayers);
                    break;
            }
            if (gameInstance) App.activeGames.push(gameInstance);
            totalContributionsContainer.innerHTML = `Score: <span id="game-score">0</span>`;
        }
        addLayerBtn.disabled = false;

        App.activeGames.forEach(game => game.reset());
        $('#game-score').textContent = '0';
        App.updateGameUI();
    };

    App.toggleGameMode = () => {
        const gameModeToggle = $('#game-mode-toggle');
        const mainContent = $('#main-content');
        const totalContributionsContainer = $('#total-contributions-container');

        App.state.game.active = !App.state.game.active;

        if (App.state.game.active) {
            gameModeToggle.textContent = '🎨 Drawing';
            $('#game-hud').classList.remove('hidden');
            mainContent.classList.add('game-seamless');

            $('#game-select').value = App.state.game.currentGame;
            $('#game-combined-mode').checked = App.state.game.combinedMode;
            $('#game-difficulty').value = App.state.game.difficulty;
            $('#gol-speed').value = App.state.game.golSpeed || 5;

            App.editorFramesBackup = JSON.parse(JSON.stringify(App.state.frames));
            App.editorFrameIndexBackup = App.state.currentFrameIndex;
            App.editorLayerIndexBackup = App.state.activeLayerIndex;

            const gameLayer = { cells: App.generateGridData() };
            const gameFrame = { layers: [gameLayer] };
            App.state.frames = [gameFrame];
            App.state.currentFrameIndex = 0;
            App.state.activeLayerIndex = 0;

            App.rebuildDrawingAreasDOM();
            App.startGame();
            App.setPanelsInteractive(false);
        } else {
            gameModeToggle.textContent = '🎮 Game';
            $('#game-hud').classList.add('hidden');
            mainContent.classList.remove('game-seamless');

            App.setPanelsInteractive(true);
            totalContributionsContainer.innerHTML = `Total Contributions: <span id="total-contributions">0</span>`;
            $('#add-layer-btn').disabled = false;

            if (App.editorFramesBackup) {
                App.state.frames = App.editorFramesBackup;
                App.state.currentFrameIndex = App.editorFrameIndexBackup;
                App.state.activeLayerIndex = App.editorLayerIndexBackup;
                App.editorFramesBackup = null;
            }
            App.activeGames = [];

            App.rebuildDrawingAreasDOM();
            App.updateUIFromState();
        }
    };

    // --- MAIN ANIMATION & GAME LOOP ---
    let lastTime = 0;
    function mainLoop(timestamp) {
        if (!lastTime) lastTime = timestamp;
        const deltaTime = timestamp - lastTime;
        lastTime = timestamp;

        if (App.state.animation.playing && !App.state.game.active) {
            App.state.animation.lastFrameTime += deltaTime;
            const frameDuration = 1000 / App.state.animation.fps;
            if (App.state.animation.lastFrameTime >= frameDuration) {
                App.state.animation.lastFrameTime %= frameDuration;
                if (App.state.frames.length > 0) {
                    const nextFrameIndex = (App.state.currentFrameIndex + 1) % App.state.frames.length;
                    if (App.state.currentFrameIndex !== nextFrameIndex || App.state.activeLayerIndex !== 0) {
                        App.state.currentFrameIndex = nextFrameIndex;
                        App.state.activeLayerIndex = 0;
                        App.rebuildDrawingAreasDOM();
                        App.updateUIFromState();
                    }
                }
            }
        }

        if (App.state.game.active && !App.state.game.paused && App.activeGames.length > 0) {
            if (App.state.game.currentGame === 'gol') {
                const gameFrame = App.state.frames[0];
                App.activeGames[0].update(deltaTime, gameFrame.layers);
                App.renderAllLayers();
            } else {
                const game = App.activeGames[0];
                game.update(deltaTime, App.keysPressed);
                App.renderAllLayers();
            }

            const primaryGame = App.activeGames[0];
            const scoreEl = $('#game-score');
            if (scoreEl && primaryGame) {
                scoreEl.textContent = Math.floor(primaryGame.score).toLocaleString();
            }

            if (primaryGame && primaryGame.gameOver) {
                App.state.game.paused = true;
                App.updateGameUI();
                setTimeout(() => {
                    const finalScore = Math.floor(primaryGame.score).toLocaleString();
                    const scoreLabel = App.state.game.currentGame === 'gol' ? 'Generations' : 'Final Score';
                    alert(`Game Over!\n${scoreLabel}: ${finalScore}`);
                }, 100);
            }
        }

        requestAnimationFrame(mainLoop);
    }

    // --- KEYBOARD SHORTCUTS ---
    function handleKeyDown(e) {
        if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') {
            if (e.key.toLowerCase() === 'escape') {
                App.closeActiveModal();
                App.closeSymbolsDropdown();
            }
            return;
        }

        const key = e.key.toLowerCase();
        App.keysPressed[key] = true;

        if (App.state.game.active && !App.state.game.paused && App.activeGames.length > 0) {
            if (App.state.game.currentGame === 'tetris') {
                if (key === 'a' || key === 'arrowleft') {
                    e.preventDefault();
                    App.activeGames[0].rotate();
                    return;
                }
                if (key === ' ') {
                    e.preventDefault();
                    App.activeGames[0].hardDrop();
                    return;
                }
            }
            if (['w', 's', 'd', 'a', 'arrowup', 'arrowdown', 'arrowright', 'arrowleft', ' '].includes(key)) {
                e.preventDefault();
                return;
            }
        }

        if ((e.ctrlKey || e.metaKey) && !App.state.game.active) {
            if (key === 'c' && App.state.currentTool === 'select' && App.selection.hasSelection) {
                e.preventDefault();
                App.copySelectedArea();
                return;
            }
            if (key === 'v' && App.clipboardPattern) {
                e.preventDefault();
                App.state.currentTool = 'select';
                App.pasteMode = true;
                App.selection.hasSelection = false;
                App.updateToolUI();
                App.renderAllLayers();
                return;
            }
        }

        const keyMap = {
            'p': () => { App.state.currentTool = 'pencil'; App.pasteMode = false; App.selection.hasSelection = false; },
            'r': () => { App.state.currentTool = 'rect'; App.pasteMode = false; App.selection.hasSelection = false; },
            'e': () => { App.state.currentTool = 'eraser'; App.pasteMode = false; App.selection.hasSelection = false; },
            'i': () => { App.state.currentTool = 'picker'; App.pasteMode = false; App.selection.hasSelection = false; },
            'x': () => {
                App.state.currentTool = 'text';
                App.pasteMode = false;
                App.selection.hasSelection = false;
                setTimeout(() => $('#text-tool-input')?.focus(), 0);
            },
            's': () => { if (App.state.game.active) return; App.state.currentTool = 'select'; },
            '1': () => { App.state.brush.level = 0; },
            '2': () => { App.state.brush.level = 1; },
            '3': () => { App.state.brush.level = 2; },
            '4': () => { App.state.brush.level = 3; },
            '5': () => { App.state.brush.level = 4; },
            'a': () => {
                if (App.state.game.active) return;
                App.state.brush.mode = (App.state.brush.mode === 'level') ? 'add' : 'level';
                $(`input[name="brush-mode"][value="${App.state.brush.mode}"]`).checked = true;
            },
            'g': () => { App.state.showGrid = !App.state.showGrid; App.renderAllLayers(); },
            't': () => App.toggleGameMode(),
            'v': App.toggleTheme,
            'h': App.toggleHelpModal,
        };

        if (key === 'escape') {
            e.preventDefault();
            App.closeActiveModal();
            App.closeSymbolsDropdown();
            if (App.state.currentTool === 'select' && (App.pasteMode || App.selection.hasSelection)) {
                App.pasteMode = false;
                App.pastePreview.active = false;
                App.selection.active = false;
                App.selection.hasSelection = false;
                App.updateSelectUI();
                App.renderAllLayers();
            }
            return;
        }

        if (!(e.ctrlKey || e.metaKey) && keyMap[key]) {
            e.preventDefault();
            keyMap[key]();
            App.updateUIFromState();
            App.renderAllLayers();
        }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'z') {
            e.preventDefault();
            App.undo();
        }
        if ((e.ctrlKey || e.metaKey) && (key === 'y' || (e.shiftKey && key === 'z'))) {
            e.preventDefault();
            App.redo();
        }
    }

    // --- EVENT LISTENERS ---
    function setupEventListeners() {
        window.addEventListener('resize', App.debounce(App.resizeAndRenderAll, 200));
        $('#theme-toggle').addEventListener('click', App.toggleTheme);
        $('#game-mode-toggle').addEventListener('click', App.toggleGameMode);
        $('#help-btn').addEventListener('click', App.openHelpModal);

        $('#add-layer-btn').addEventListener('click', App.addLayer);
        $('#undo-btn').addEventListener('click', App.undo);
        $('#redo-btn').addEventListener('click', App.redo);

        // Modals
        $('#layer-data-btn').addEventListener('click', App.openLayerDataModal);
        $('#layer-data-close').addEventListener('click', App.closeLayerDataModal);
        $('#modal-backdrop').addEventListener('click', App.closeActiveModal);
        $('#help-modal-close').addEventListener('click', App.closeHelpModal);
        $('#layer-data-apply').addEventListener('click', () => {
            const dataToLoad = $('#layer-data-textarea').value;
            try {
                const parsedData = JSON.parse(dataToLoad);
                if (!Array.isArray(parsedData) || parsedData.length !== App.COLS ||
                    !Array.isArray(parsedData[0]) || parsedData[0].length !== App.ROWS) {
                    throw new Error("Data structure is invalid. Expected a 53x7 grid.");
                }
                App.pushUndoState();
                const activeCells = App.getActiveCells();
                if (activeCells) {
                    App.state.frames[App.state.currentFrameIndex].layers[App.state.activeLayerIndex].cells = parsedData;
                }
                App.rebuildDrawingAreasDOM();
                App.updateFramesUI();
                App.saveState();
                App.closeLayerDataModal();
            } catch (error) {
                alert("Failed to load layer data: " + error.message);
            }
        });

        // Toolbar & Text / Select Controls
        $('.toolbar').addEventListener('click', e => {
            const btn = e.target.closest('.tool-btn');
            if (btn) {
                App.state.currentTool = btn.dataset.tool;
                if (App.state.currentTool !== 'select') {
                    App.pasteMode = false;
                    App.selection.hasSelection = false;
                }
                App.updateToolUI();
                App.renderAllLayers();
                if (App.state.currentTool === 'text') {
                    setTimeout(() => $('#text-tool-input')?.focus(), 0);
                }
            }
        });

        $('#text-symbols-toggle').addEventListener('click', (e) => {
            e.stopPropagation();
            App.toggleSymbolsDropdown();
        });

        document.addEventListener('click', (e) => {
            const controls = $('#text-tool-controls');
            if (controls && !controls.contains(e.target)) {
                App.closeSymbolsDropdown();
            }
        });

        $('#text-tool-apply').addEventListener('click', () => {
            const text = $('#text-tool-input').value;
            if (!text) {
                $('#text-tool-input').focus();
                return;
            }
            const startCol = (App.state.currentTool === 'select' && App.selection.hasSelection)
                ? Math.min(App.selection.x1, App.selection.x2)
                : 0;
            const targetLayer = (App.state.currentTool === 'select' && App.selection.hasSelection)
                ? App.selection.layerIndex
                : App.state.activeLayerIndex;
            App.applyTextToGrid(text, startCol, targetLayer);
        });

        $('#text-tool-copy-paste').addEventListener('click', App.copyAndPasteText);

        $('#text-tool-input').addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                App.applyTextToGrid(e.target.value, 0, App.state.activeLayerIndex);
            }
        });

        $('#select-copy-btn').addEventListener('click', App.copySelectedArea);
        $('#select-clear-btn').addEventListener('click', App.clearSelectedArea);
        $('#select-paste-toggle-btn').addEventListener('click', () => {
            if (!App.clipboardPattern) return;
            App.pasteMode = !App.pasteMode;
            if (App.pasteMode) App.selection.hasSelection = false;
            App.updateSelectUI();
            App.renderAllLayers();
        });
        $('#select-deselect-btn').addEventListener('click', () => {
            App.pasteMode = false;
            App.pastePreview.active = false;
            App.selection.active = false;
            App.selection.hasSelection = false;
            App.updateSelectUI();
            App.renderAllLayers();
        });

        // Brush, Palette, Thresholds
        $$('input[name="brush-mode"]').forEach(radio => radio.addEventListener('change', e => {
            App.state.brush.mode = e.target.value;
            App.saveState();
        }));
        $('#brush-add-n').addEventListener('input', e => {
            App.state.brush.addN = parseInt(e.target.value) || 1;
            App.saveState();
        });
        $('#brush-levels').addEventListener('click', e => {
            const btn = e.target.closest('.level-btn');
            if (btn) {
                App.state.brush.level = parseInt(btn.dataset.level);
                App.updateBrushUI();
                App.saveState();
            }
        });
        $('#palette-preset').addEventListener('change', e => {
            App.state.palette = [...App.PRESETS[e.target.value]];
            App.updatePaletteUI();
            App.saveState();
            App.renderAllLayers();
        });
        $('.palette-editor').addEventListener('input', e => {
            if (e.target.matches('input[type="color"]')) {
                const level = parseInt(e.target.dataset.level);
                App.state.palette[level] = e.target.value;
                App.saveState();
                App.renderAllLayers();
            }
        });
        $('#invert-palette-btn').addEventListener('click', App.invertPalette);
        $('.thresholds').addEventListener('input', e => {
            if (e.target.matches('input[type="number"]')) {
                const level = parseInt(e.target.dataset.level);
                App.state.thresholds[level - 1] = parseInt(e.target.value);
                for (let i = 1; i < App.state.thresholds.length; i++) {
                    if (App.state.thresholds[i] <= App.state.thresholds[i - 1]) {
                        App.state.thresholds[i] = App.state.thresholds[i - 1] + 1;
                    }
                }
                App.recalculateAllLevels(App.getActiveCells());
                App.updateThresholdsUI();
                App.updateFramesUI();
                App.saveState();
                App.renderAllLayers();
            }
        });

        // Data & View
        $('#import-json').addEventListener('click', () => App.openFilePicker('.json'));
        $('#export-json').addEventListener('click', App.exportJSON);
        $('#import-csv').addEventListener('click', () => App.openFilePicker('.csv'));
        $('#export-csv').addEventListener('click', App.exportCSV);
        $('#randomize-btn').addEventListener('click', App.randomizeHeatmap);
        $('#file-input').addEventListener('change', App.handleFileLoad);

        $('#zoom-100').addEventListener('click', () => { App.state.view.fitToWidth = false; App.state.view.zoom = 1.0; App.resizeAndRenderAll(); App.saveState(); });
        $('#zoom-150').addEventListener('click', () => { App.state.view.fitToWidth = false; App.state.view.zoom = 1.5; App.resizeAndRenderAll(); App.saveState(); });
        $('#zoom-200').addEventListener('click', () => { App.state.view.fitToWidth = false; App.state.view.zoom = 2.0; App.resizeAndRenderAll(); App.saveState(); });
        $('#zoom-fit').addEventListener('click', () => { App.state.view.fitToWidth = true; App.resizeAndRenderAll(); App.saveState(); });

        // Image Legend & System
        $('#load-image-legend').addEventListener('click', () => App.openFilePicker('image/*'));
        $('#reset-all-settings').addEventListener('click', App.resetAllSettings);
        $('#image-opacity').addEventListener('input', e => { App.state.imageLegend.opacity = parseFloat(e.target.value); App.renderAllLayers(); });
        $('#image-threshold').addEventListener('input', e => { App.state.imageLegend.threshold = parseInt(e.target.value); });
        $('#apply-image-legend').addEventListener('click', App.applyImageToFrame);
        $('#clear-image-legend').addEventListener('click', App.clearImageLegend);

        // Timeline & Export
        $('#anim-fps').addEventListener('input', e => {
            const fps = parseInt(e.target.value);
            App.state.animation.fps = fps;
            $('#anim-fps-display').textContent = fps;
        });
        $('#anim-play').addEventListener('click', App.toggleAnimation);
        $('#anim-onion-skin').addEventListener('change', e => App.state.animation.onionSkin = e.target.checked);
        $('#anim-stable-months').addEventListener('change', e => {
            App.state.animation.stableMonths = e.target.checked;
            App.renderAllMonthLabels();
            App.saveState();
        });
        $('#frame-new').addEventListener('click', App.newFrame);
        $('#frame-duplicate').addEventListener('click', App.duplicateFrame);
        $('#frame-add-layer-as-frame').addEventListener('click', App.addActiveLayerAsNewFrame);
        $('#frame-delete').addEventListener('click', App.deleteFrame);
        $('#frame-move-up').addEventListener('click', () => App.shiftFrame(0, -1));
        $('#frame-move-down').addEventListener('click', () => App.shiftFrame(0, 1));
        $('#frame-move-left').addEventListener('click', () => App.shiftFrame(-1, 0));
        $('#frame-move-right').addEventListener('click', () => App.shiftFrame(1, 0));

        $('#export-btn').addEventListener('click', () => {
            const selectedFormat = $('#export-format-select').value;
            switch (selectedFormat) {
                case 'png-current': App.exportFrame('image/png'); break;
                case 'webp-current': App.exportFrame('image/webp'); break;
                case 'png-anim': App.exportAnimation(); break;
                case 'webp-anim': App.exportAnimationWEBP(); break;
                case 'gif-anim': App.exportAnimationGIF(); break;
            }
        });

        // Game Controls
        $('#game-expand-grid').addEventListener('click', App.addLayer);
        $('#game-pause').addEventListener('click', () => {
            if (App.state.game.active) {
                App.state.game.paused = !App.state.game.paused;
                App.updateGameUI();
            }
        });
        $('#game-reset').addEventListener('click', () => {
            if (App.state.game.active) {
                if (App.state.game.currentGame === 'gol') {
                    App.state.frames[0].layers.forEach(layer => { layer.cells = App.generateGridData(); });
                    App.startGame();
                    App.rebuildDrawingAreasDOM();
                } else {
                    App.startGame();
                }
                App.state.game.paused = false;
                App.updateGameUI();
            }
        });
        $('#game-select').addEventListener('change', e => {
            App.state.game.currentGame = e.target.value;
            if (App.state.game.active) App.startGame();
        });
        $('#game-combined-mode').addEventListener('change', e => {
            App.state.game.combinedMode = e.target.checked;
            App.state.game.hasCustomCombinedMode = true;
            if (App.state.game.active) {
                alert("Game will restart to apply seamless mode.");
                App.startGame();
            }
        });
        $('#game-difficulty').addEventListener('input', e => {
            App.state.game.difficulty = parseInt(e.target.value);
            App.activeGames.forEach(game => {
                game.difficulty = App.state.game.difficulty;
            });
        });
        $('#gol-speed').addEventListener('input', e => {
            const speed = parseInt(e.target.value);
            App.state.game.golSpeed = speed;
            $('#gol-speed-display').textContent = speed >= 31 ? 'Unlimited' : `${speed}/s`;
            if (App.state.game.active && App.state.game.currentGame === 'gol' && App.activeGames[0]) {
                App.activeGames[0].setSpeed(speed);
            }
        });
        $('#gol-randomize').addEventListener('click', () => {
            if (App.state.game.active && App.state.game.currentGame === 'gol' && App.activeGames[0]) {
                App.activeGames[0].seedRandom(App.state.frames[0].layers);
                App.activeGames[0].reset();
                $('#game-score').textContent = '0';
                App.renderAllLayers();
            }
        });

        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', (e) => { App.keysPressed[e.key.toLowerCase()] = false; });
    }

    // --- INITIALIZATION ---
    function init() {
        App.loadState();
        if (App.state.frames.length === 0) {
            const firstLayer = { cells: App.generateGridData() };
            const firstFrame = { layers: [firstLayer] };
            App.state.frames.push(firstFrame);
            App.state.currentFrameIndex = 0;
            App.state.activeLayerIndex = 0;
        }
        App.buildSymbolsDropdown();
        setupEventListeners();
        App.rebuildDrawingAreasDOM();
        App.updateUIFromState();
        App.updateUndoRedoButtons();
        App.applyTheme(localStorage.getItem('theme') || 'dark');
        requestAnimationFrame(mainLoop);
    }

    init();
});
