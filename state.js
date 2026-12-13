window.HeatmapApp = window.HeatmapApp || {};

(() => {
    const App = window.HeatmapApp;

    // --- CONSTANTS & CONFIG ---
    App.COLS = 53;
    App.ROWS = 7;
    App.BASE_CELL_SIZE = 10;
    App.GAP_SIZE = 4;
    App.PRESETS = {
        classic: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
        dark: ['#151b23', '#0e4429', '#006d32', '#26a641', '#39d353'],
        arc: ['#00000000', '#004400', '#008800', '#00bb00', '#00ff00'],
    };

    // --- DOM & UTILITY HELPERS ---
    App.$ = (selector) => document.querySelector(selector);
    App.$$ = (selector) => document.querySelectorAll(selector);

    App.debounce = (func, wait) => {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    };

    // --- SHARED RUNTIME STATE ---
    App.defaultState = {
        thresholds: [1, 4, 8, 13],
        palette: [...App.PRESETS.dark],
        currentTool: 'pencil',
        brush: {
            mode: 'level',
            level: 1,
            addN: 1,
        },
        view: {
            zoom: 1.0,
            fitToWidth: false,
        },
        frames: [],
        currentFrameIndex: 0,
        activeLayerIndex: 0,
        animation: {
            playing: false,
            fps: 10,
            lastFrameTime: 0,
            onionSkin: false,
            stableMonths: false,
        },
        imageLegend: {
            img: null,
            opacity: 0.3,
            threshold: 128,
        },
        showGrid: true,
        game: {
            active: false,
            paused: false,
            score: 0,
            difficulty: 3,
            golSpeed: 5,
            currentGame: 'block-auto',
            combinedMode: true,
        },
    };

    App.state = {};
    App.undoStack = [];
    App.redoStack = [];
    App.activeGames = [];
    App.dragSrcElement = null;

    App.editorFramesBackup = null;
    App.editorFrameIndexBackup = 0;
    App.editorLayerIndexBackup = 0;

    // Canvas & layout runtime refs
    App.canvasInstances = [];
    App.ctxInstances = [];
    App.cellSize = App.BASE_CELL_SIZE;
    App.gap = App.GAP_SIZE;

    // Drawing / Text / Select / Paste runtime state
    App.keysPressed = {};
    App.isDrawing = false;
    App.selection = { active: false, hasSelection: false, layerIndex: 0, x1: 0, y1: 0, x2: 0, y2: 0 };
    App.textPreview = { active: false, col: 0, layerIndex: -1 };
    App.clipboardPattern = null;
    App.pasteMode = false;
    App.pastePreview = { active: false, col: 0, row: 0, layerIndex: -1 };

    // --- COLOR HELPERS ---
    App.darkenColor = (hex, amount) => {
        if (!hex || hex === 'transparent' || hex.length < 4) return '#00000000';
        let color = hex.startsWith('#') ? hex.slice(1) : hex;
        if (color.length === 3) color = color.split('').map(char => char + char).join('');
        if (color.length === 8) color = color.slice(0, 6);
        const num = parseInt(color, 16);
        const r = Math.max(0, (num >> 16) - amount);
        const g = Math.max(0, ((num >> 8) & 0x00FF) - amount);
        const b = Math.max(0, (num & 0x0000FF) - amount);
        return `#${(b | (g << 8) | (r << 16)).toString(16).padStart(6, '0')}`;
    };

    App.lightenColor = (hex, amount) => {
        if (!hex || hex === 'transparent' || hex.length < 4) return '#00000000';
        let color = hex.startsWith('#') ? hex.slice(1) : hex;
        if (color.length === 3) color = color.split('').map(char => char + char).join('');
        if (color.length === 8) color = color.slice(0, 6);
        const num = parseInt(color, 16);
        const r = Math.min(255, (num >> 16) + amount);
        const g = Math.min(255, ((num >> 8) & 0x00FF) + amount);
        const b = Math.min(255, (num & 0x0000FF) + amount);
        return `#${(b | (g << 8) | (r << 16)).toString(16).padStart(6, '0')}`;
    };

    // --- GRID DATA & LEVEL LOGIC ---
    App.getActiveCells = () => {
        return App.state.frames[App.state.currentFrameIndex]?.layers[App.state.activeLayerIndex]?.cells;
    };

    App.calculateLevel = (count) => {
        if (count === 0) return 0;
        if (count >= App.state.thresholds[3]) return 4;
        if (count >= App.state.thresholds[2]) return 3;
        if (count >= App.state.thresholds[1]) return 2;
        if (count >= App.state.thresholds[0]) return 1;
        return 0;
    };

    App.recalculateAllLevels = (cells) => {
        if (!cells) return;
        for (const col of cells) {
            for (const cell of col) {
                if (cell) cell.level = App.calculateLevel(cell.count);
            }
        }
    };

    App.generateGridData = () => {
        const cells = Array.from({ length: App.COLS }, () => new Array(App.ROWS).fill(null));
        const endDate = new Date();
        const startDate = new Date(endDate);
        startDate.setDate(endDate.getDate() - endDate.getDay() - ((App.COLS - 1) * 7));

        const currentDate = new Date(startDate);
        for (let c = 0; c < App.COLS; c++) {
            for (let r = 0; r < App.ROWS; r++) {
                cells[c][r] = {
                    dateISO: currentDate.toISOString().split('T')[0],
                    count: 0,
                    level: 0,
                };
                currentDate.setDate(currentDate.getDate() + 1);
            }
        }
        App.recalculateAllLevels(cells);
        return cells;
    };

    // --- PERSISTENCE ---
    App.saveState = App.debounce(() => {
        if (App.state.game.active) return;
        try {
            localStorage.setItem('heatmapEditorState', JSON.stringify(App.state));
        } catch (e) {
            console.error("Failed to save state:", e);
        }
    }, 500);

    App.loadState = () => {
        const base = JSON.parse(JSON.stringify(App.defaultState));
        const savedState = localStorage.getItem('heatmapEditorState');
        if (savedState) {
            try {
                const parsed = JSON.parse(savedState);
                if (parsed.imageLegend) parsed.imageLegend.img = null;
                App.state = {
                    ...base,
                    ...parsed,
                    brush: { ...base.brush, ...parsed.brush },
                    view: { ...base.view, ...parsed.view },
                    animation: { ...base.animation, ...parsed.animation },
                    imageLegend: { ...base.imageLegend, ...parsed.imageLegend, img: null },
                    game: {
                        ...base.game,
                        ...parsed.game,
                        active: false,
                        combinedMode: parsed.game?.hasCustomCombinedMode ? parsed.game.combinedMode : true,
                    },
                };
                App.state.frames = App.state.frames || [];
                App.state.currentFrameIndex = Math.max(0, Math.min(App.state.currentFrameIndex, App.state.frames.length - 1));
                App.state.activeLayerIndex = App.state.activeLayerIndex || 0;
                if (App.state.frames.length > 0 && (!App.state.frames[0].layers || App.state.frames[0].layers.length === 0)) {
                    App.state.frames = App.state.frames.map(frame => ({ layers: [{ cells: frame.cells }] }));
                }
            } catch (e) {
                console.error("Failed to load state:", e);
                App.state = base;
            }
        } else {
            App.state = base;
        }
    };

    App.resetAllSettings = () => {
        if (confirm("Are you sure you want to reset all settings? This will clear your current project and cannot be undone.")) {
            localStorage.removeItem('heatmapEditorState');
            localStorage.removeItem('theme');
            location.reload();
        }
    };

    // --- UNDO / REDO ---
    App.pushUndoState = () => {
        if (App.state.game.active) return;
        App.undoStack.push(JSON.stringify({
            frames: App.state.frames,
            currentFrameIndex: App.state.currentFrameIndex,
            activeLayerIndex: App.state.activeLayerIndex
        }));
        App.redoStack.length = 0;
        if (App.undoStack.length > 50) App.undoStack.shift();
    };

    App.updateUndoRedoButtons = () => {
        const undoBtn = App.$('#undo-btn');
        const redoBtn = App.$('#redo-btn');
        if (undoBtn) undoBtn.disabled = App.undoStack.length === 0;
        if (redoBtn) redoBtn.disabled = App.redoStack.length === 0;
    };

    App.undo = () => {
        if (App.undoStack.length === 0 || App.state.game.active) return;
        const prevState = JSON.parse(App.undoStack.pop());
        App.redoStack.push(JSON.stringify({
            frames: App.state.frames,
            currentFrameIndex: App.state.currentFrameIndex,
            activeLayerIndex: App.state.activeLayerIndex
        }));
        App.state.frames = prevState.frames;
        App.state.currentFrameIndex = prevState.currentFrameIndex;
        App.state.activeLayerIndex = prevState.activeLayerIndex;
        App.rebuildDrawingAreasDOM();
        App.updateUIFromState();
        App.saveState();
        App.updateUndoRedoButtons();
    };

    App.redo = () => {
        if (App.redoStack.length === 0 || App.state.game.active) return;
        const nextState = JSON.parse(App.redoStack.pop());
        App.undoStack.push(JSON.stringify({
            frames: App.state.frames,
            currentFrameIndex: App.state.currentFrameIndex,
            activeLayerIndex: App.state.activeLayerIndex
        }));
        App.state.frames = nextState.frames;
        App.state.currentFrameIndex = nextState.currentFrameIndex;
        App.state.activeLayerIndex = nextState.activeLayerIndex;
        App.rebuildDrawingAreasDOM();
        App.updateUIFromState();
        App.saveState();
        App.updateUndoRedoButtons();
    };

    // --- THEME ---
    App.applyTheme = (theme) => {
        const themeToggle = App.$('#theme-toggle');
        document.body.classList.toggle('dark-mode', theme === 'dark');
        if (themeToggle) themeToggle.textContent = theme === 'dark' ? '☀️' : '🌙';
        localStorage.setItem('theme', theme);

        const presetSelect = App.$('#palette-preset');
        if (theme === 'dark') {
            App.state.palette = [...App.PRESETS.dark];
            if (presetSelect) presetSelect.value = 'dark';
        } else {
            App.state.palette = [...App.PRESETS.classic];
            if (presetSelect) presetSelect.value = 'classic';
        }

        if (App.state.game.active && App.activeGames.length > 0) {
            App.activeGames.forEach(game => {
                game.palette = App.state.palette;
            });
        }

        App.updatePaletteUI();
        App.updateFramesUI();
        App.renderAllMonthLabels();
        App.renderAllLayers();
    };

    App.toggleTheme = () => {
        const newTheme = document.body.classList.contains('dark-mode') ? 'light' : 'dark';
        App.applyTheme(newTheme);
    };
})();
