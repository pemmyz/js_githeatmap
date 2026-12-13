window.HeatmapApp = window.HeatmapApp || {};

(() => {
    const App = window.HeatmapApp;

    // --- POINTER & DRAWING TOOLS ---
    App.getCellFromCoords = (e) => {
        const canvas = e.target;
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const c = Math.floor(x / (App.cellSize + App.gap));
        const r = Math.floor(y / (App.cellSize + App.gap));
        if (c >= 0 && c < App.COLS && r >= 0 && r < App.ROWS) {
            return { c, r };
        }
        return null;
    };

    App.handlePointerDown = (e) => {
        if (App.state.game.active && App.state.game.currentGame !== 'gol') return;

        const layerIndex = parseInt(e.target.dataset.layerIndex);
        App.setActiveLayer(layerIndex);
        const pos = App.getCellFromCoords(e);
        if (!pos) return;

        if (App.state.currentTool === 'text') {
            App.applyTextToGrid(App.$('#text-tool-input').value, pos.c, layerIndex);
            return;
        }

        if (App.state.currentTool === 'select') {
            if (App.pasteMode && App.clipboardPattern) {
                App.pasteClipboardAt(pos.c, pos.r, layerIndex);
                return;
            }
            App.isDrawing = true;
            App.selection.active = true;
            App.selection.hasSelection = false;
            App.selection.layerIndex = layerIndex;
            App.selection.x1 = App.selection.x2 = pos.c;
            App.selection.y1 = App.selection.y2 = pos.r;
            App.renderAllLayers();
            return;
        }

        App.isDrawing = true;
        if (['pencil', 'eraser', 'rect'].includes(App.state.currentTool)) {
            if (!App.state.game.active) App.pushUndoState();
            App.updateUndoRedoButtons();
        }

        switch (App.state.currentTool) {
            case 'pencil':
            case 'eraser':
                App.applyBrush(pos.c, pos.r);
                break;
            case 'rect':
                App.selection.active = true;
                App.selection.hasSelection = false;
                App.selection.layerIndex = layerIndex;
                App.selection.x1 = App.selection.x2 = pos.c;
                App.selection.y1 = App.selection.y2 = pos.r;
                break;
            case 'picker':
                App.pickColor(pos.c, pos.r);
                break;
        }
        App.renderAllLayers();
    };

    App.handlePointerMove = (e) => {
        if (App.state.game.active && App.state.game.currentGame !== 'gol') return;

        if (App.state.currentTool === 'text' && !App.isDrawing) {
            const pos = App.getCellFromCoords(e);
            if (pos) {
                App.textPreview = {
                    active: true,
                    col: pos.c,
                    layerIndex: parseInt(e.target.dataset.layerIndex)
                };
                App.renderAllLayers();
            }
            return;
        }

        if (App.state.currentTool === 'select' && App.pasteMode && App.clipboardPattern && !App.isDrawing) {
            const pos = App.getCellFromCoords(e);
            if (pos) {
                App.pastePreview = {
                    active: true,
                    col: pos.c,
                    row: pos.r,
                    layerIndex: parseInt(e.target.dataset.layerIndex)
                };
                App.renderAllLayers();
            }
            return;
        }

        if (!App.isDrawing) return;

        const pos = App.getCellFromCoords(e);
        if (!pos) return;
        switch (App.state.currentTool) {
            case 'pencil':
            case 'eraser':
                App.applyBrush(pos.c, pos.r);
                break;
            case 'rect':
            case 'select':
                App.selection.x2 = pos.c;
                App.selection.y2 = pos.r;
                break;
        }
        App.renderAllLayers();
    };

    App.handlePointerUp = () => {
        if (!App.isDrawing) return;
        if (App.state.game.active && App.state.game.currentGame !== 'gol') {
            App.isDrawing = false;
            return;
        }
        App.isDrawing = false;

        if (App.state.currentTool === 'select' && App.selection.active) {
            App.selection.active = false;
            App.selection.hasSelection = true;
            App.updateSelectUI();
            App.renderAllLayers();
            return;
        }

        if (App.state.currentTool === 'rect' && App.selection.active) {
            App.applyRectFill();
        }
        App.selection.active = false;

        if (!App.state.game.active) {
            App.updateTotalContributions();
            App.updateFramesUI();
            App.saveState();
        }
        App.renderAllLayers();
    };

    // --- BRUSH & FILL ACTIONS ---
    App.applyBrush = (c, r, layerIndex = App.state.activeLayerIndex) => {
        const cells = App.state.frames[App.state.currentFrameIndex]?.layers[layerIndex]?.cells;
        const cell = cells?.[c]?.[r];
        if (!cell) return;

        if (App.state.currentTool === 'eraser') {
            cell.count = 0;
        } else if (App.state.brush.mode === 'level') {
            const minCountForLevel = App.state.thresholds[App.state.brush.level - 1] || 1;
            cell.count = (App.state.brush.level === 0) ? 0 : minCountForLevel;
        } else {
            cell.count += App.state.brush.addN;
        }
        cell.level = App.calculateLevel(cell.count);
    };

    App.applyRectFill = () => {
        const c1 = Math.min(App.selection.x1, App.selection.x2);
        const c2 = Math.max(App.selection.x1, App.selection.x2);
        const r1 = Math.min(App.selection.y1, App.selection.y2);
        const r2 = Math.max(App.selection.y1, App.selection.y2);
        for (let c = c1; c <= c2; c++) {
            for (let r = r1; r <= r2; r++) {
                App.applyBrush(c, r);
            }
        }
    };

    App.pickColor = (c, r) => {
        const cells = App.getActiveCells();
        const cell = cells?.[c]?.[r];
        if (!cell) return;
        App.state.brush.level = cell.level;
        App.state.brush.addN = cell.count;
        const addNInput = App.$('#brush-add-n');
        if (addNInput) addNInput.value = cell.count;
        App.updateBrushUI();
    };

    App.invertPalette = () => {
        if (App.state.game.active) return;
        App.state.palette.reverse();
        App.updatePaletteUI();
        App.renderAllLayers();
        App.updateFramesUI();
        App.saveState();
    };

    App.randomizeHeatmap = () => {
        if (App.state.game.active) return;
        const cells = App.getActiveCells();
        if (!cells) return;

        App.pushUndoState();
        const hasContent = cells.flat().some(cell => cell && cell.count > 0);

        if (hasContent) {
            for (let c = 0; c < App.COLS; c++) {
                for (let r = 0; r < App.ROWS; r++) {
                    const cell = cells[c][r];
                    if (cell && cell.count === 0) {
                        if (Math.random() > 0.75) {
                            const randomLevel = 1;
                            cell.count = App.state.thresholds[randomLevel - 1] || 1;
                            cell.level = App.calculateLevel(cell.count);
                        }
                    }
                }
            }
        } else {
            for (let c = 0; c < App.COLS; c++) {
                for (let r = 0; r < App.ROWS; r++) {
                    const cell = cells[c][r];
                    if (cell) {
                        const randomLevel = Math.floor(Math.random() * 5);
                        if (randomLevel > 0) {
                            const minCount = App.state.thresholds[randomLevel - 1] || 1;
                            const maxCount = App.state.thresholds[randomLevel]
                                ? App.state.thresholds[randomLevel] - 1
                                : minCount + 5;
                            cell.count = Math.floor(Math.random() * (maxCount - minCount + 1)) + minCount;
                        } else {
                            cell.count = 0;
                        }
                        cell.level = App.calculateLevel(cell.count);
                    }
                }
            }
        }

        App.renderAllLayers();
        App.updateTotalContributions();
        App.updateFramesUI();
        App.saveState();
    };

    // --- TEXT TOOL & SYMBOL GRID DROPDOWN ---
    App.applyTextToGrid = (text, startCol = 0, startLayerIndex = App.state.activeLayerIndex) => {
        if (!text) return;
        const currentFrame = App.state.frames[App.state.currentFrameIndex];
        if (!currentFrame || !currentFrame.layers) return;

        if (!App.state.game.active) {
            App.pushUndoState();
            App.updateUndoRedoButtons();
        }

        const { pixels, maxLayerIndex } = App.getTextPixels(text, startCol, startLayerIndex);

        let layersAdded = false;
        while (currentFrame.layers.length <= maxLayerIndex) {
            const newLayerCells = App.generateGridData();
            App.state.frames.forEach(frame => {
                if (!frame.layers) frame.layers = [];
                frame.layers.push({ cells: JSON.parse(JSON.stringify(newLayerCells)) });
            });
            layersAdded = true;
        }

        for (const { c, r, layerIndex } of pixels) {
            App.applyBrush(c, r, layerIndex);
        }

        if (layersAdded) {
            App.rebuildDrawingAreasDOM();
        }

        if (!App.state.game.active) {
            App.updateTotalContributions();
            App.updateFramesUI();
            App.saveState();
        }

        if (!layersAdded) {
            App.renderAllLayers();
        }
    };

    App.buildSymbolsDropdown = () => {
        const dropdown = App.$('#text-symbols-dropdown');
        if (!dropdown) return;
        dropdown.innerHTML = '';

        App.SYMBOL_CATEGORIES.forEach(cat => {
            const section = document.createElement('div');
            const title = document.createElement('div');
            title.className = 'symbols-category-title';
            title.textContent = cat.name;
            section.appendChild(title);

            const grid = document.createElement('div');
            grid.className = 'symbols-grid';

            cat.items.forEach(([char, label]) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'symbol-btn';
                btn.textContent = char;
                btn.title = `${label} (${char})`;
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    App.insertSymbolIntoTextInput(char);
                });
                grid.appendChild(btn);
            });

            section.appendChild(grid);
            dropdown.appendChild(section);
        });
    };

    App.insertSymbolIntoTextInput = (symbol) => {
        const input = App.$('#text-tool-input');
        if (!input) return;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        const before = input.value.slice(0, start);
        const after = input.value.slice(end);
        input.value = before + symbol + after;
        const newCursor = start + symbol.length;
        input.focus();
        input.setSelectionRange(newCursor, newCursor);
        App.renderAllLayers();
    };

    App.toggleSymbolsDropdown = (forceState) => {
        const dropdown = App.$('#text-symbols-dropdown');
        const toggleBtn = App.$('#text-symbols-toggle');
        if (!dropdown || !toggleBtn) return;
        const shouldOpen = typeof forceState === 'boolean' ? forceState : dropdown.classList.contains('hidden');
        dropdown.classList.toggle('hidden', !shouldOpen);
        toggleBtn.setAttribute('aria-expanded', String(shouldOpen));
    };

    App.closeSymbolsDropdown = () => {
        App.toggleSymbolsDropdown(false);
    };

    // --- SELECT, COPY & PASTE ---
    App.copyAndPasteText = () => {
        const input = App.$('#text-tool-input');
        const text = input?.value || '';
        if (!text) {
            input?.focus();
            return;
        }

        const { pixels, width } = App.getTextPixels(text, 0, 0);
        App.clipboardPattern = {
            type: 'text',
            text,
            offsets: pixels.map(p => ({ dc: p.layerIndex * App.COLS + p.c, r: p.r })),
            width,
            height: App.ROWS,
        };

        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
        }

        App.state.currentTool = 'select';
        App.pasteMode = true;
        App.selection.active = false;
        App.selection.hasSelection = false;
        App.closeSymbolsDropdown();
        App.updateToolUI();
        App.renderAllLayers();
    };

    App.copySelectedArea = () => {
        if (!App.selection.hasSelection) return;
        const cells = App.state.frames[App.state.currentFrameIndex]?.layers[App.selection.layerIndex]?.cells;
        if (!cells) return;

        const c1 = Math.min(App.selection.x1, App.selection.x2);
        const c2 = Math.max(App.selection.x1, App.selection.x2);
        const r1 = Math.min(App.selection.y1, App.selection.y2);
        const r2 = Math.max(App.selection.y1, App.selection.y2);
        const copiedCells = [];

        for (let c = c1; c <= c2; c++) {
            const colArr = [];
            for (let r = r1; r <= r2; r++) {
                const src = cells[c]?.[r];
                colArr.push({ count: src ? src.count : 0, level: src ? src.level : 0 });
            }
            copiedCells.push(colArr);
        }

        App.clipboardPattern = {
            type: 'cells',
            width: c2 - c1 + 1,
            height: r2 - r1 + 1,
            cells: copiedCells,
        };

        App.pasteMode = true;
        App.updateSelectUI();
        App.renderAllLayers();
    };

    App.clearSelectedArea = () => {
        if (!App.selection.hasSelection) return;
        const cells = App.state.frames[App.state.currentFrameIndex]?.layers[App.selection.layerIndex]?.cells;
        if (!cells) return;

        if (!App.state.game.active) {
            App.pushUndoState();
            App.updateUndoRedoButtons();
        }

        const c1 = Math.min(App.selection.x1, App.selection.x2);
        const c2 = Math.max(App.selection.x1, App.selection.x2);
        const r1 = Math.min(App.selection.y1, App.selection.y2);
        const r2 = Math.max(App.selection.y1, App.selection.y2);

        for (let c = c1; c <= c2; c++) {
            for (let r = r1; r <= r2; r++) {
                if (cells[c]?.[r]) {
                    cells[c][r].count = 0;
                    cells[c][r].level = 0;
                }
            }
        }

        if (!App.state.game.active) {
            App.updateTotalContributions();
            App.updateFramesUI();
            App.saveState();
        }
        App.renderAllLayers();
    };

    App.pasteClipboardAt = (startCol, startRow, startLayerIndex) => {
        if (!App.clipboardPattern) return;
        const currentFrame = App.state.frames[App.state.currentFrameIndex];
        if (!currentFrame || !currentFrame.layers) return;

        if (!App.state.game.active) {
            App.pushUndoState();
            App.updateUndoRedoButtons();
        }

        let layersAdded = false;

        if (App.clipboardPattern.type === 'text') {
            let maxLayerIndex = startLayerIndex;
            for (const { dc } of App.clipboardPattern.offsets) {
                const l = Math.floor((startLayerIndex * App.COLS + startCol + dc) / App.COLS);
                if (l > maxLayerIndex) maxLayerIndex = l;
            }

            if (!App.state.game.active) {
                while (currentFrame.layers.length <= maxLayerIndex) {
                    const newLayerCells = App.generateGridData();
                    App.state.frames.forEach(frame => {
                        if (!frame.layers) frame.layers = [];
                        frame.layers.push({ cells: JSON.parse(JSON.stringify(newLayerCells)) });
                    });
                    layersAdded = true;
                }
            }

            for (const { dc, r } of App.clipboardPattern.offsets) {
                const globalCol = startLayerIndex * App.COLS + startCol + dc;
                const targetLayer = Math.floor(globalCol / App.COLS);
                const targetCol = globalCol % App.COLS;
                if (targetLayer < currentFrame.layers.length) {
                    App.applyBrush(targetCol, r, targetLayer);
                }
            }
        } else if (App.clipboardPattern.type === 'cells') {
            const targetCells = currentFrame.layers[startLayerIndex]?.cells;
            if (!targetCells) return;

            for (let dc = 0; dc < App.clipboardPattern.width; dc++) {
                for (let dr = 0; dr < App.clipboardPattern.height; dr++) {
                    const tc = startCol + dc;
                    const tr = startRow + dr;
                    if (tc >= 0 && tc < App.COLS && tr >= 0 && tr < App.ROWS && targetCells[tc]?.[tr]) {
                        const src = App.clipboardPattern.cells[dc][dr];
                        targetCells[tc][tr].count = src.count;
                        targetCells[tc][tr].level = App.calculateLevel(src.count);
                    }
                }
            }
        }

        if (layersAdded) {
            App.rebuildDrawingAreasDOM();
        }
        if (!App.state.game.active) {
            App.updateTotalContributions();
            App.updateFramesUI();
            App.saveState();
        }
        if (!layersAdded) {
            App.renderAllLayers();
        }
    };

    // --- TOOL PANEL UI UPDATES ---
    App.updateToolUI = () => {
        App.$$('.tool-btn').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === App.state.currentTool));
        const showTextControls = App.state.currentTool === 'text' || App.state.currentTool === 'select';
        const textControls = App.$('#text-tool-controls');
        if (textControls) {
            textControls.classList.toggle('hidden', !showTextControls);
        }
        const selectControls = App.$('#select-tool-controls');
        if (selectControls) {
            selectControls.classList.toggle('hidden', App.state.currentTool !== 'select');
        }
        if (App.state.currentTool !== 'text') {
            App.textPreview.active = false;
        }
        if (App.state.currentTool !== 'select') {
            App.pastePreview.active = false;
        }
        if (!showTextControls) {
            App.closeSymbolsDropdown();
        }
        App.updateSelectUI();
    };

    App.updateSelectUI = () => {
        const statusEl = App.$('#select-status-text');
        const copyBtn = App.$('#select-copy-btn');
        const clearBtn = App.$('#select-clear-btn');
        const pasteToggleBtn = App.$('#select-paste-toggle-btn');
        const deselectBtn = App.$('#select-deselect-btn');
        if (!statusEl) return;

        copyBtn.disabled = !App.selection.hasSelection || App.pasteMode;
        clearBtn.disabled = !App.selection.hasSelection || App.pasteMode;

        pasteToggleBtn.classList.toggle('hidden', !App.clipboardPattern);
        pasteToggleBtn.classList.toggle('active-paste', App.pasteMode && !!App.clipboardPattern);
        pasteToggleBtn.textContent = App.pasteMode ? 'Select Area' : 'Paste Mode';

        deselectBtn.classList.toggle('hidden', !(App.selection.hasSelection || App.pasteMode));

        if (App.pasteMode && App.clipboardPattern) {
            const label = App.clipboardPattern.type === 'text'
                ? `"${App.clipboardPattern.text}"`
                : `${App.clipboardPattern.width}×${App.clipboardPattern.height} cells`;
            statusEl.textContent = `Paste mode (${label}): click anywhere on the heatmap to paste.`;
        } else if (App.selection.hasSelection) {
            const w = Math.abs(App.selection.x2 - App.selection.x1) + 1;
            const h = Math.abs(App.selection.y2 - App.selection.y1) + 1;
            statusEl.textContent = `Selected ${w}×${h} cells. Copy Area or Clear Area.`;
        } else {
            statusEl.textContent = 'Drag on the heatmap to select cells, or use Copy & Paste Text.';
        }
    };

    App.updateBrushUI = () => {
        const accentColor = getComputedStyle(document.body).getPropertyValue('--accent-color');
        App.$$('.level-btn').forEach(b => {
            b.style.outline = b.dataset.level == App.state.brush.level ? `2px solid ${accentColor}` : 'none';
        });
        const modeRadio = App.$(`input[name="brush-mode"][value="${App.state.brush.mode}"]`);
        if (modeRadio) modeRadio.checked = true;
        const addNInput = App.$('#brush-add-n');
        if (addNInput) addNInput.value = App.state.brush.addN;
    };

    App.updatePaletteUI = () => {
        for (let i = 0; i < 5; i++) {
            const input = App.$(`#palette-color-${i}`);
            if (input) input.value = App.state.palette[i];
            const btn = App.$(`.level-btn[data-level="${i}"]`);
            if (btn) {
                document.documentElement.style.setProperty(`--level-${i}-bg`, App.state.palette[i]);
            }
        }
    };

    App.updateThresholdsUI = () => {
        for (let i = 1; i <= 4; i++) {
            const input = App.$(`#threshold-${i}`);
            if (input) input.value = App.state.thresholds[i - 1];
        }
    };

    App.updateTotalContributions = () => {
        const cells = App.getActiveCells();
        if (!cells || App.state.game.active) return;
        const total = cells.flat().reduce((sum, cell) => sum + (cell ? cell.count : 0), 0);
        const totalEl = App.$('#total-contributions');
        if (totalEl) totalEl.textContent = total.toLocaleString();
    };
})();
