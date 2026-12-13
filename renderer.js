window.HeatmapApp = window.HeatmapApp || {};

(() => {
    const App = window.HeatmapApp;

    // --- DRAWING PRIMITIVES ---
    App.drawCrispCell = (context, x, y, size, mainColor, level) => {
        const isDarkMode = document.body.classList.contains('dark-mode');
        let borderColor;
        let highlightColor;

        if (isDarkMode) {
            borderColor = level === 0 ? mainColor : App.darkenColor(mainColor, 20);
            highlightColor = getComputedStyle(document.body).getPropertyValue('--bg-color');
        } else {
            borderColor = App.darkenColor(mainColor, 20);
            if (level === 0) {
                highlightColor = App.lightenColor(mainColor, 30);
            } else {
                highlightColor = '#FFFFFF';
            }
        }

        context.fillStyle = mainColor;
        context.fillRect(x, y, size, size);
        context.strokeStyle = borderColor;
        context.lineWidth = 1;
        context.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
        context.fillStyle = highlightColor;
        context.fillRect(x, y, 1, 1);
        context.fillRect(x + size - 1, y, 1, 1);
        context.fillRect(x, y + size - 1, 1, 1);
        context.fillRect(x + size - 1, y + size - 1, 1, 1);
    };

    App.drawGrid = (ctx, cells, alpha = 1.0) => {
        if (!cells) return;
        ctx.globalAlpha = alpha;
        for (let c = 0; c < App.COLS; c++) {
            for (let r = 0; r < App.ROWS; r++) {
                const cell = cells[c][r];
                if (!cell) continue;
                const x = c * (App.cellSize + App.gap);
                const y = r * (App.cellSize + App.gap);
                const mainColor = App.state.palette[cell.level] || App.state.palette[0];
                App.drawCrispCell(ctx, x, y, App.cellSize, mainColor, cell.level);
            }
        }
        ctx.globalAlpha = 1.0;
    };

    // --- OVERLAYS & PREVIEWS ---
    App.drawSelection = (ctx) => {
        const c1 = Math.min(App.selection.x1, App.selection.x2);
        const c2 = Math.max(App.selection.x1, App.selection.x2);
        const r1 = Math.min(App.selection.y1, App.selection.y2);
        const r2 = Math.max(App.selection.y1, App.selection.y2);
        const x = c1 * (App.cellSize + App.gap);
        const y = r1 * (App.cellSize + App.gap);
        const w = (c2 - c1 + 1) * (App.cellSize + App.gap) - App.gap;
        const h = (r2 - r1 + 1) * (App.cellSize + App.gap) - App.gap;

        ctx.save();
        ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent-color');
        ctx.lineWidth = 2;
        if (App.state.currentTool === 'select') {
            ctx.setLineDash([4, 3]);
        }
        ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
        ctx.restore();
    };

    App.drawTextPreview = (ctx, startCol, startLayerIndex, targetLayerIndex) => {
        const text = App.$('#text-tool-input')?.value;
        if (!text) return;
        const { pixels } = App.getTextPixels(text, startCol, startLayerIndex);
        const previewLevel = App.state.brush.mode === 'level'
            ? App.state.brush.level
            : App.calculateLevel(App.state.brush.addN);
        const previewColor = App.state.palette[previewLevel] || App.state.palette[1];

        ctx.save();
        ctx.globalAlpha = 0.6;
        for (const { c, r, layerIndex } of pixels) {
            if (layerIndex === targetLayerIndex) {
                App.drawCrispCell(
                    ctx,
                    c * (App.cellSize + App.gap),
                    r * (App.cellSize + App.gap),
                    App.cellSize,
                    previewColor,
                    previewLevel
                );
            }
        }
        ctx.restore();
    };

    App.drawPastePreview = (ctx, targetLayerIndex) => {
        if (!App.pastePreview.active || !App.clipboardPattern) return;

        ctx.save();
        ctx.globalAlpha = 0.6;

        if (App.clipboardPattern.type === 'text') {
            const previewLevel = App.state.brush.mode === 'level'
                ? App.state.brush.level
                : App.calculateLevel(App.state.brush.addN);
            const previewColor = App.state.palette[previewLevel] || App.state.palette[1];

            for (const { dc, r } of App.clipboardPattern.offsets) {
                const globalCol = App.pastePreview.layerIndex * App.COLS + App.pastePreview.col + dc;
                const l = Math.floor(globalCol / App.COLS);
                const c = globalCol % App.COLS;
                if (l === targetLayerIndex) {
                    App.drawCrispCell(
                        ctx,
                        c * (App.cellSize + App.gap),
                        r * (App.cellSize + App.gap),
                        App.cellSize,
                        previewColor,
                        previewLevel
                    );
                }
            }
        } else if (App.clipboardPattern.type === 'cells' && App.pastePreview.layerIndex === targetLayerIndex) {
            for (let dc = 0; dc < App.clipboardPattern.width; dc++) {
                for (let dr = 0; dr < App.clipboardPattern.height; dr++) {
                    const tc = App.pastePreview.col + dc;
                    const tr = App.pastePreview.row + dr;
                    if (tc >= 0 && tc < App.COLS && tr >= 0 && tr < App.ROWS) {
                        const cell = App.clipboardPattern.cells[dc][dr];
                        const color = App.state.palette[cell.level] || App.state.palette[0];
                        App.drawCrispCell(
                            ctx,
                            tc * (App.cellSize + App.gap),
                            tr * (App.cellSize + App.gap),
                            App.cellSize,
                            color,
                            cell.level
                        );
                    }
                }
            }
            const x = App.pastePreview.col * (App.cellSize + App.gap);
            const y = App.pastePreview.row * (App.cellSize + App.gap);
            const maxW = Math.min(App.clipboardPattern.width, App.COLS - App.pastePreview.col);
            const maxH = Math.min(App.clipboardPattern.height, App.ROWS - App.pastePreview.row);
            const w = maxW * (App.cellSize + App.gap) - App.gap;
            const h = maxH * (App.cellSize + App.gap) - App.gap;
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent-color');
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
        }

        ctx.restore();
    };

    // --- DOM & CANVAS MANAGEMENT ---
    App.rebuildDrawingAreasDOM = () => {
        const drawingAreaContainer = App.$('#drawing-area-container');
        if (!drawingAreaContainer) return;

        drawingAreaContainer.innerHTML = '';
        App.canvasInstances = [];
        App.ctxInstances = [];
        const currentFrame = App.state.frames[App.state.currentFrameIndex];
        if (!currentFrame || !currentFrame.layers) return;

        currentFrame.layers.forEach((layer, index) => {
            const instanceWrapper = document.createElement('div');
            instanceWrapper.className = 'heatmap-instance';
            instanceWrapper.dataset.layerIndex = index;
            if (index === App.state.activeLayerIndex) {
                instanceWrapper.classList.add('active-layer');
            }

            if (currentFrame.layers.length > 1) {
                const closeBtn = document.createElement('button');
                closeBtn.className = 'close-layer-btn';
                closeBtn.innerHTML = '&times;';
                closeBtn.title = 'Remove Layer';
                closeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    App.deleteLayer(index);
                });
                instanceWrapper.appendChild(closeBtn);
            }

            const container = document.createElement('div');
            container.className = 'heatmap-container';
            const labelsTop = document.createElement('div');
            labelsTop.className = 'heatmap-labels-top';
            const labelsLeft = document.createElement('div');
            labelsLeft.className = 'heatmap-labels-left';
            labelsLeft.innerHTML = `<span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span>`;
            const canvas = document.createElement('canvas');
            canvas.className = 'heatmap-canvas';
            canvas.dataset.layerIndex = index;

            container.appendChild(labelsTop);
            container.appendChild(labelsLeft);
            container.appendChild(canvas);
            instanceWrapper.appendChild(container);
            drawingAreaContainer.appendChild(instanceWrapper);

            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            App.canvasInstances.push(canvas);
            App.ctxInstances.push(ctx);

            instanceWrapper.addEventListener('click', () => App.setActiveLayer(index));
            canvas.addEventListener('pointerdown', App.handlePointerDown);
            canvas.addEventListener('pointermove', App.handlePointerMove);
            canvas.addEventListener('pointerup', App.handlePointerUp);
            canvas.addEventListener('pointerleave', () => {
                App.isDrawing = false;
                App.selection.active = false;
                App.textPreview.active = false;
                App.pastePreview.active = false;
                App.renderAllLayers();
            });
        });

        App.resizeAndRenderAll();
    };

    App.resizeAndRenderAll = () => {
        if (App.canvasInstances.length === 0) return;
        const container = App.$('.heatmap-container');
        const dpr = window.devicePixelRatio || 1;
        App.gap = App.GAP_SIZE;

        if (App.state.view.fitToWidth) {
            const style = getComputedStyle(container);
            const paddingX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
            const availableWidth = container.clientWidth - paddingX;
            App.cellSize = Math.max(2, Math.floor(((availableWidth + App.gap) / App.COLS) - App.gap));
        } else {
            App.cellSize = App.BASE_CELL_SIZE * App.state.view.zoom;
        }

        const w = (App.cellSize + App.gap) * App.COLS - App.gap;
        const h = (App.cellSize + App.gap) * App.ROWS - App.gap;

        App.canvasInstances.forEach(canvas => {
            canvas.width = w * dpr;
            canvas.height = h * dpr;
            canvas.style.width = `${w}px`;
            canvas.style.height = `${h}px`;
            const ctx = canvas.getContext('2d');
            ctx.scale(dpr, dpr);
            ctx.imageSmoothingEnabled = false;
        });

        App.renderAllLayers();
        App.renderAllMonthLabels();
    };

    App.renderAllLayers = () => {
        const currentFrame = App.state.frames[App.state.currentFrameIndex];
        if (!currentFrame || !currentFrame.layers) return;

        currentFrame.layers.forEach((layer, index) => {
            const ctx = App.ctxInstances[index];
            if (!ctx) return;
            ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

            if (index === App.state.activeLayerIndex && App.state.imageLegend.img) {
                ctx.globalAlpha = App.state.imageLegend.opacity;
                ctx.drawImage(
                    App.state.imageLegend.img,
                    0,
                    0,
                    (App.cellSize + App.gap) * App.COLS,
                    (App.cellSize + App.gap) * App.ROWS
                );
                ctx.globalAlpha = 1.0;
            }

            if (index === App.state.activeLayerIndex && App.state.animation.onionSkin && App.state.animation.playing) {
                let prevFrameIndex = App.state.currentFrameIndex - 1;
                if (prevFrameIndex < 0) prevFrameIndex = App.state.frames.length - 1;
                if (prevFrameIndex < App.state.frames.length) {
                    const prevLayer = App.state.frames[prevFrameIndex]?.layers[0];
                    if (prevLayer) {
                        App.drawGrid(ctx, prevLayer.cells, 0.3);
                    }
                }
            }

            App.drawGrid(ctx, layer.cells);

            if (App.state.game.active && App.activeGames.length > 0) {
                if (App.state.game.currentGame !== 'gol') {
                    App.activeGames[0].render(ctx, App.cellSize, App.gap, App.drawCrispCell, index);
                }
            }

            const showRectSelection = App.selection.active && index === App.state.activeLayerIndex;
            const showPersistedSelection = App.state.currentTool === 'select'
                && !App.pasteMode
                && App.selection.hasSelection
                && index === App.selection.layerIndex;
            if (showRectSelection || showPersistedSelection) {
                App.drawSelection(ctx);
            }

            if (App.state.currentTool === 'text' && App.textPreview.active && index >= App.textPreview.layerIndex) {
                App.drawTextPreview(ctx, App.textPreview.col, App.textPreview.layerIndex, index);
            }

            if (App.state.currentTool === 'select' && App.pasteMode && App.clipboardPattern && App.pastePreview.active) {
                App.drawPastePreview(ctx, index);
            }
        });
    };

    App.renderAllMonthLabels = () => {
        App.$$('.heatmap-labels-top').forEach((container, index) => {
            container.innerHTML = '';
            let cells;

            if (App.state.game.active) {
                cells = App.editorFramesBackup?.[0]?.layers?.[0]?.cells;
            } else if (App.state.animation.stableMonths) {
                cells = App.state.frames[0]?.layers[0]?.cells;
            } else {
                cells = App.state.frames[App.state.currentFrameIndex]?.layers[index]?.cells;
            }

            if (!cells || cells.length === 0) return;

            const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            let lastMonth = -1;
            for (let c = 0; c < App.COLS; c++) {
                const cell = cells[c]?.find(cell => cell);
                if (!cell) continue;
                const date = new Date(cell.dateISO + 'T00:00:00');
                const month = date.getUTCMonth();
                if (month !== lastMonth && date.getUTCDate() < 8) {
                    const label = document.createElement('span');
                    label.className = 'heatmap-month-label';
                    label.textContent = months[month];
                    label.style.left = `${c * (App.cellSize + App.gap)}px`;
                    container.appendChild(label);
                    lastMonth = month;
                }
            }
        });
    };

    // --- LAYERS LOGIC ---
    App.addLayer = () => {
        if (App.state.game.active) {
            const gameFrame = App.state.frames[0];
            if (!gameFrame || !gameFrame.layers) return;

            const newLayerCells = App.generateGridData();
            gameFrame.layers.push({ cells: newLayerCells });
            App.state.activeLayerIndex = gameFrame.layers.length - 1;

            if (App.activeGames.length > 0) {
                const game = App.activeGames[0];
                if (typeof game.setNumLayers === 'function') {
                    game.setNumLayers(gameFrame.layers.length);
                } else if (App.state.game.currentGame === 'snake') {
                    game.numLayers = gameFrame.layers.length;
                }
            }

            App.rebuildDrawingAreasDOM();
            return;
        }

        App.pushUndoState();
        const newLayerCells = App.generateGridData();
        App.state.frames.forEach(frame => {
            if (!frame.layers) frame.layers = [];
            frame.layers.push({ cells: JSON.parse(JSON.stringify(newLayerCells)) });
        });
        App.state.activeLayerIndex = App.state.frames[0].layers.length - 1;
        App.rebuildDrawingAreasDOM();
        App.saveState();
    };

    App.deleteLayer = (layerIndex) => {
        if (App.state.game.active) {
            const gameFrame = App.state.frames[0];
            if (!gameFrame || !gameFrame.layers) return;

            if (gameFrame.layers.length <= 1) {
                alert("Cannot delete the last game area.");
                return;
            }
            gameFrame.layers.splice(layerIndex, 1);

            if (App.activeGames.length > 0) {
                const game = App.activeGames[0];
                if (typeof game.setNumLayers === 'function') {
                    game.setNumLayers(gameFrame.layers.length);
                } else if (App.state.game.currentGame === 'snake') {
                    game.numLayers = gameFrame.layers.length;
                    game.snake.forEach(part => {
                        if (part.layer >= game.numLayers) part.layer = game.numLayers - 1;
                    });
                    if (game.food && game.food.layer >= game.numLayers) {
                        game.placeFood();
                    }
                }
            }

            if (App.state.activeLayerIndex >= layerIndex) {
                App.state.activeLayerIndex = Math.max(0, App.state.activeLayerIndex - 1);
            }
            App.rebuildDrawingAreasDOM();
            return;
        }

        if (App.state.frames[0].layers.length <= 1) {
            alert("Cannot delete the last layer.");
            return;
        }
        if (!confirm("Are you sure you want to delete this layer from all frames? This cannot be undone.")) {
            return;
        }
        App.pushUndoState();
        App.state.frames.forEach(frame => {
            frame.layers.splice(layerIndex, 1);
        });
        if (App.state.activeLayerIndex >= layerIndex) {
            App.state.activeLayerIndex = Math.max(0, App.state.activeLayerIndex - 1);
        }
        App.rebuildDrawingAreasDOM();
        App.saveState();
    };

    App.setActiveLayer = (layerIndex) => {
        if (App.state.activeLayerIndex === layerIndex &&
            document.querySelector(`.heatmap-instance[data-layer-index="${layerIndex}"]`)?.classList.contains('active-layer')) {
            return;
        }

        App.state.activeLayerIndex = layerIndex;

        App.$$('.heatmap-instance').forEach(el => {
            el.classList.toggle('active-layer', parseInt(el.dataset.layerIndex) === layerIndex);
        });

        if (!App.state.game.active) {
            App.updateTotalContributions();
            App.saveState();
        }
        App.renderAllLayers();
    };
})();
