window.HeatmapApp = window.HeatmapApp || {};

(() => {
    const App = window.HeatmapApp;

    // --- FRAMES & TIMELINE ---
    App.newFrame = () => {
        if (App.state.game.active) return;
        App.pushUndoState();
        const currentFrame = App.state.frames[App.state.currentFrameIndex];
        const numLayers = currentFrame ? currentFrame.layers.length : 1;
        const newLayers = [];
        for (let i = 0; i < numLayers; i++) {
            newLayers.push({ cells: App.generateGridData() });
        }
        App.state.frames.push({ layers: newLayers });
        App.state.currentFrameIndex = App.state.frames.length - 1;
        App.rebuildDrawingAreasDOM();
        App.updateFramesUI();
        App.saveState();
    };

    App.duplicateFrame = () => {
        if (App.state.game.active || App.state.frames.length === 0) return;
        App.pushUndoState();
        const newFrame = JSON.parse(JSON.stringify(App.state.frames[App.state.currentFrameIndex]));
        App.state.frames.splice(App.state.currentFrameIndex + 1, 0, newFrame);
        App.state.currentFrameIndex++;
        App.rebuildDrawingAreasDOM();
        App.updateFramesUI();
        App.saveState();
    };

    App.deleteFrame = () => {
        if (App.state.game.active || App.state.frames.length <= 1) return;
        App.pushUndoState();
        App.state.frames.splice(App.state.currentFrameIndex, 1);

        if (App.state.currentFrameIndex >= App.state.frames.length) {
            App.state.currentFrameIndex = App.state.frames.length - 1;
        }

        App.rebuildDrawingAreasDOM();
        App.updateFramesUI();
        App.saveState();
    };

    App.selectFrame = (index) => {
        if (index < 0 || index >= App.state.frames.length || index === App.state.currentFrameIndex) return;
        App.state.currentFrameIndex = index;
        App.rebuildDrawingAreasDOM();
        App.updateUIFromState();
    };

    App.addActiveLayerAsNewFrame = () => {
        if (App.state.frames.length === 0) return;
        App.pushUndoState();
        const sourceCells = App.getActiveCells();
        if (!sourceCells) return;
        const numLayers = App.state.frames[0].layers.length;
        const newLayers = [];
        newLayers.push({ cells: JSON.parse(JSON.stringify(sourceCells)) });
        for (let i = 1; i < numLayers; i++) {
            newLayers.push({ cells: App.generateGridData() });
        }
        const newFrame = { layers: newLayers };
        App.state.frames.splice(App.state.currentFrameIndex + 1, 0, newFrame);
        App.state.currentFrameIndex++;
        App.rebuildDrawingAreasDOM();
        App.updateFramesUI();
        App.saveState();
    };

    function handleDragStart(e) {
        App.dragSrcElement = this;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/html', this.innerHTML);
        this.classList.add('dragging');
    }

    function handleDragOver(e) {
        e.preventDefault();
    }

    function handleDrop(e) {
        e.stopPropagation();
        if (App.dragSrcElement !== this) {
            const srcIndex = parseInt(App.dragSrcElement.dataset.index);
            const destIndex = parseInt(this.dataset.index);
            const [removed] = App.state.frames.splice(srcIndex, 1);
            App.state.frames.splice(destIndex, 0, removed);

            if (App.state.currentFrameIndex === srcIndex) {
                App.state.currentFrameIndex = destIndex;
            } else if (srcIndex < App.state.currentFrameIndex && destIndex >= App.state.currentFrameIndex) {
                App.state.currentFrameIndex--;
            } else if (srcIndex > App.state.currentFrameIndex && destIndex <= App.state.currentFrameIndex) {
                App.state.currentFrameIndex++;
            }

            App.updateFramesUI();
            App.rebuildDrawingAreasDOM();
            App.saveState();
        }
    }

    function handleDragEnd() {
        this.classList.remove('dragging');
    }

    App.drawThumbnail = (canvas, cells) => {
        const thumbCtx = canvas.getContext('2d');
        const thumbCellSize = 2;
        thumbCtx.clearRect(0, 0, canvas.width, canvas.height);
        for (let c = 0; c < App.COLS; c++) {
            for (let r = 0; r < App.ROWS; r++) {
                const cell = cells[c][r];
                if (cell) {
                    thumbCtx.fillStyle = App.state.palette[cell.level];
                    thumbCtx.fillRect(c * thumbCellSize, r * thumbCellSize, thumbCellSize, thumbCellSize);
                }
            }
        }
    };

    App.updateFramesUI = () => {
        const list = App.$('#frames-list');
        if (!list) return;
        list.innerHTML = '';

        App.state.frames.forEach((frame, index) => {
            const item = document.createElement('div');
            item.className = 'frame-item';
            item.dataset.index = index;
            if (index === App.state.currentFrameIndex) item.classList.add('selected');

            const thumbCanvas = document.createElement('canvas');
            thumbCanvas.width = 106;
            thumbCanvas.height = 14;
            const topLayerCells = frame.layers[0]?.cells;
            if (topLayerCells) {
                App.drawThumbnail(thumbCanvas, topLayerCells);
            }

            const indexEl = document.createElement('span');
            indexEl.className = 'frame-index';
            indexEl.textContent = index;

            item.appendChild(indexEl);
            item.appendChild(thumbCanvas);
            item.addEventListener('click', () => App.selectFrame(index));
            item.draggable = true;
            item.addEventListener('dragstart', handleDragStart);
            item.addEventListener('dragover', handleDragOver);
            item.addEventListener('drop', handleDrop);
            item.addEventListener('dragend', handleDragEnd);
            list.appendChild(item);
        });
    };

    App.toggleAnimation = () => {
        App.state.animation.playing = !App.state.animation.playing;
        const playBtn = App.$('#anim-play');
        if (playBtn) {
            playBtn.innerHTML = App.state.animation.playing
                ? '<svg viewBox="0 0 24 24"><path d="M14,19H18V5H14M6,19H10V5H6V19Z"/></svg>'
                : '<svg viewBox="0 0 24 24"><path d="M8,5.14V19.14L19,12.14L8,5.14Z"/></svg>';
        }
    };

    App.shiftFrame = (dx, dy) => {
        const isAnimate = App.$('#frame-shift-animate')?.checked;
        const wrap = App.$('#frame-shift-wrap')?.checked;
        const sourceFrame = App.state.frames[App.state.currentFrameIndex];
        if (!sourceFrame?.layers?.length) return;

        const performPixelShift = (sourceLayers, totalDx, totalDy, doWrap) => {
            const numLayers = sourceLayers.length;
            const newLayers = JSON.parse(JSON.stringify(sourceLayers));
            newLayers.forEach(layer => layer.cells.forEach(col => col.forEach(cell => {
                if (cell) {
                    cell.count = 0;
                    cell.level = 0;
                }
            })));

            const useStableMonthsLogic = App.state.animation.stableMonths && totalDx !== 0;

            for (let l = 0; l < numLayers; l++) {
                for (let c = 0; c < App.COLS; c++) {
                    for (let r = 0; r < App.ROWS; r++) {
                        const sourceCell = sourceLayers[l].cells[c][r];
                        if (!sourceCell) continue;

                        let newL = l;
                        let newC = c;
                        let newR = r;
                        let targetFound = true;

                        newR += totalDy;
                        if (doWrap) newR = (newR % App.ROWS + App.ROWS) % App.ROWS;

                        const globalCol = l * App.COLS + c + totalDx;
                        if (doWrap) {
                            const totalCols = App.COLS * numLayers;
                            const wrappedGlobalCol = (globalCol % totalCols + totalCols) % totalCols;
                            newL = Math.floor(wrappedGlobalCol / App.COLS);
                            newC = wrappedGlobalCol % App.COLS;
                        } else if (globalCol >= 0 && globalCol < App.COLS * numLayers) {
                            newL = Math.floor(globalCol / App.COLS);
                            newC = globalCol % App.COLS;
                        } else {
                            targetFound = false;
                        }

                        if (targetFound && newR >= 0 && newR < App.ROWS) {
                            if (useStableMonthsLogic) {
                                const targetCell = newLayers[newL].cells[newC][newR];
                                if (targetCell) {
                                    targetCell.count = sourceCell.count;
                                    targetCell.level = sourceCell.level;
                                }
                            } else {
                                newLayers[newL].cells[newC][newR] = JSON.parse(JSON.stringify(sourceCell));
                            }
                        }
                    }
                }
            }
            return newLayers;
        };

        App.pushUndoState();
        if (isAnimate && (dx !== 0 || dy !== 0)) {
            const newFrames = [];
            const numLayers = sourceFrame.layers.length;
            let cycleLength = 0;
            let stepDx = 0;
            let stepDy = 0;

            if (dx !== 0) {
                cycleLength = numLayers * App.COLS;
                stepDx = dx;
            } else {
                cycleLength = App.ROWS;
                stepDy = dy;
            }

            if (cycleLength > 1) {
                for (let i = 1; i < cycleLength; i++) {
                    const shiftedLayers = performPixelShift(sourceFrame.layers, i * stepDx, i * stepDy, wrap);
                    newFrames.push({ layers: shiftedLayers });
                }
                if (newFrames.length > 0) {
                    App.state.frames.splice(App.state.currentFrameIndex + 1, 0, ...newFrames);
                }
            } else {
                App.state.frames[App.state.currentFrameIndex].layers = performPixelShift(sourceFrame.layers, dx, dy, wrap);
            }
        } else {
            App.state.frames[App.state.currentFrameIndex].layers = performPixelShift(sourceFrame.layers, dx, dy, wrap);
        }

        App.rebuildDrawingAreasDOM();
        App.updateFramesUI();
        App.saveState();
    };

    // --- IMAGE LEGEND ---
    App.loadImageLegend = (dataURL) => {
        const img = new Image();
        img.onload = () => {
            App.state.imageLegend.img = img;
            App.$('#image-legend-controls')?.classList.remove('hidden');
            App.renderAllLayers();
        };
        img.src = dataURL;
    };

    App.clearImageLegend = () => {
        App.state.imageLegend.img = null;
        App.$('#image-legend-controls')?.classList.add('hidden');
        App.renderAllLayers();
    };

    App.applyImageToFrame = () => {
        if (!App.state.imageLegend.img) return;
        App.pushUndoState();
        const cells = App.getActiveCells();
        if (!cells) return;

        const tempCanvas = document.createElement('canvas');
        const tempCtx = tempCanvas.getContext('2d');
        tempCanvas.width = App.COLS;
        tempCanvas.height = App.ROWS;
        tempCtx.drawImage(App.state.imageLegend.img, 0, 0, App.COLS, App.ROWS);
        const imageData = tempCtx.getImageData(0, 0, App.COLS, App.ROWS);

        for (let c = 0; c < App.COLS; c++) {
            for (let r = 0; r < App.ROWS; r++) {
                const index = (r * App.COLS + c) * 4;
                const brightness = (imageData.data[index] + imageData.data[index + 1] + imageData.data[index + 2]) / 3;
                const cell = cells[c][r];
                if (cell) {
                    const level = Math.floor(brightness / 256 * 5);
                    const minCount = App.state.thresholds[level - 1] || (level > 0 ? 1 : 0);
                    cell.count = (level === 0) ? 0 : minCount;
                }
            }
        }
        App.recalculateAllLevels(cells);
        App.updateFramesUI();
        App.updateUIFromState();
        App.renderAllLayers();
    };

    // --- DATA IMPORT / EXPORT ---
    App.openFilePicker = (type) => {
        const fileInput = App.$('#file-input');
        if (!fileInput) return;
        fileInput.accept = type;
        fileInput.click();
    };

    App.handleFileLoad = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            const content = event.target.result;
            App.pushUndoState();
            if (file.type.startsWith('image/')) {
                App.loadImageLegend(content);
            } else if (file.name.endsWith('.json')) {
                App.importJSON(content);
            } else if (file.name.endsWith('.csv')) {
                App.importCSV(content);
            }
            e.target.value = '';
            App.saveState();
        };
        if (file.type.startsWith('image/')) {
            reader.readAsDataURL(file);
        } else {
            reader.readAsText(file);
        }
    };

    App.importJSON = (content) => {
        try {
            const importedState = JSON.parse(content);
            const base = JSON.parse(JSON.stringify(App.defaultState));
            App.state = {
                ...base,
                ...importedState,
                brush: { ...base.brush, ...importedState.brush },
                view: { ...base.view, ...importedState.view },
                animation: { ...base.animation, ...importedState.animation },
                imageLegend: { ...base.imageLegend, ...importedState.imageLegend, img: null },
                game: { ...base.game, ...importedState.game, active: false },
            };
            App.rebuildDrawingAreasDOM();
            App.updateUIFromState();
        } catch (err) {
            alert('Error parsing JSON file.');
            console.error(err);
        }
    };

    App.exportJSON = () => {
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(App.state));
        App.downloadFile(dataStr, "heatmap.json");
    };

    App.importCSV = (content) => {
        const cells = App.getActiveCells();
        if (!cells) return;
        const lines = content.split('\n').map(l => l.trim()).filter(Boolean);
        const dateMap = new Map(cells.flat().filter(Boolean).map(cell => [cell.dateISO, cell]));
        let changed = 0;

        lines.forEach(line => {
            const parts = line.split(',');
            if (parts.length === 2) {
                const [date, countStr] = parts;
                const cell = dateMap.get(date);
                if (cell) {
                    cell.count = parseInt(countStr) || 0;
                    changed++;
                }
            }
        });

        App.recalculateAllLevels(cells);
        App.updateFramesUI();
        App.updateUIFromState();
        App.renderAllLayers();
        alert(`Imported ${changed} data points from CSV.`);
    };

    App.exportCSV = () => {
        let csvContent = "date,count\n";
        const cells = App.getActiveCells();
        if (!cells) return;
        cells.flat().filter(Boolean).forEach(cell => {
            if (cell.count > 0) {
                csvContent += `${cell.dateISO},${cell.count}\n`;
            }
        });
        const dataStr = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
        App.downloadFile(dataStr, "heatmap.csv");
    };

    App.downloadFile = (data, filename) => {
        const link = document.createElement('a');
        link.href = data;
        link.download = filename;
        link.click();
    };

    // --- MODALS ---
    App.openLayerDataModal = () => {
        App.closeActiveModal();
        const activeCells = App.getActiveCells();
        if (!activeCells) {
            alert("No active layer to export.");
            return;
        }
        const textarea = App.$('#layer-data-textarea');
        if (textarea) {
            textarea.value = JSON.stringify(activeCells, null, 2);
            App.$('#modal-backdrop')?.classList.remove('hidden');
            App.$('#layer-data-modal')?.classList.remove('hidden');
            textarea.select();
        }
    };

    App.closeLayerDataModal = () => {
        App.$('#modal-backdrop')?.classList.add('hidden');
        App.$('#layer-data-modal')?.classList.add('hidden');
    };

    App.openHelpModal = () => {
        App.closeActiveModal();
        App.$('#modal-backdrop')?.classList.remove('hidden');
        App.$('#help-modal')?.classList.remove('hidden');
    };

    App.closeHelpModal = () => {
        App.$('#modal-backdrop')?.classList.add('hidden');
        App.$('#help-modal')?.classList.add('hidden');
    };

    App.toggleHelpModal = () => {
        const helpModal = App.$('#help-modal');
        if (helpModal && helpModal.classList.contains('hidden')) {
            App.openHelpModal();
        } else {
            App.closeHelpModal();
        }
    };

    App.closeActiveModal = () => {
        App.closeLayerDataModal();
        App.closeHelpModal();
    };

    // --- IMAGE & ANIMATION EXPORT ---
    App.drawFrameWithLabels = (tempCtx, cells) => {
        const PADDING = 30;
        const exportCellSize = App.BASE_CELL_SIZE;
        const exportGap = App.GAP_SIZE;
        const gridW = (exportCellSize + exportGap) * App.COLS - exportGap;
        const gridH = (exportCellSize + exportGap) * App.ROWS - exportGap;

        tempCtx.canvas.width = gridW + PADDING;
        tempCtx.canvas.height = gridH + PADDING;
        tempCtx.imageSmoothingEnabled = false;
        tempCtx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-color');
        tempCtx.fillRect(0, 0, tempCtx.canvas.width, tempCtx.canvas.height);
        tempCtx.font = '12px ' + getComputedStyle(document.body).getPropertyValue('--font-family');

        tempCtx.fillStyle = getComputedStyle(document.body).getPropertyValue('--fg-color');
        tempCtx.textAlign = 'left';
        tempCtx.textBaseline = 'middle';
        const dayLabels = ["", "Mon", "", "Wed", "", "Fri", ""];
        dayLabels.forEach((label, i) => {
            const y = PADDING + i * (exportCellSize + exportGap) + exportCellSize / 2;
            tempCtx.fillText(label, 0, y);
        });

        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        let lastMonth = -1;
        for (let c = 0; c < App.COLS; c++) {
            const cell = cells[c]?.find(cell => cell);
            if (!cell) continue;
            const date = new Date(cell.dateISO + 'T00:00:00');
            const month = date.getUTCMonth();
            if (month !== lastMonth && date.getUTCDate() < 8) {
                tempCtx.fillText(months[month], PADDING + c * (exportCellSize + exportGap), 20);
                lastMonth = month;
            }
        }

        for (let c = 0; c < App.COLS; c++) {
            for (let r = 0; r < App.ROWS; r++) {
                const cell = cells[c][r];
                if (!cell) continue;
                const x = PADDING + c * (exportCellSize + exportGap);
                const y = PADDING + r * (exportCellSize + exportGap);
                const mainColor = App.state.palette[cell.level];
                App.drawCrispCell(tempCtx, x, y, exportCellSize, mainColor, cell.level);
            }
        }
    };

    App.createFrameCanvas = (cells, includeLabels) => {
        const tempCanvas = document.createElement('canvas');
        const tempCtx = tempCanvas.getContext('2d');
        if (includeLabels) {
            App.drawFrameWithLabels(tempCtx, cells);
        } else {
            const exportCellSize = App.BASE_CELL_SIZE;
            const exportGap = App.GAP_SIZE;
            tempCanvas.width = (exportCellSize + exportGap) * App.COLS - exportGap;
            tempCanvas.height = (exportCellSize + exportGap) * App.ROWS - exportGap;
            tempCtx.imageSmoothingEnabled = false;
            tempCtx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-color');
            tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

            for (let c = 0; c < App.COLS; c++) {
                for (let r = 0; r < App.ROWS; r++) {
                    const cell = cells[c][r];
                    if (!cell) continue;
                    const x = c * (exportCellSize + exportGap);
                    const y = r * (exportCellSize + exportGap);
                    const mainColor = App.state.palette[cell.level];
                    App.drawCrispCell(tempCtx, x, y, exportCellSize, mainColor, cell.level);
                }
            }
        }
        return tempCanvas;
    };

    function getExportCells(topLayer, includeLabels, firstFrameCells) {
        if (App.state.animation.stableMonths && includeLabels && firstFrameCells) {
            const hybridCells = JSON.parse(JSON.stringify(topLayer.cells));
            for (let c = 0; c < App.COLS; c++) {
                for (let r = 0; r < App.ROWS; r++) {
                    if (hybridCells[c][r] && firstFrameCells[c][r]) {
                        hybridCells[c][r].dateISO = firstFrameCells[c][r].dateISO;
                    }
                }
            }
            return hybridCells;
        }
        return topLayer.cells;
    }

    App.exportFrame = (format = 'image/png') => {
        const includeLabels = App.$('#export-include-labels')?.checked;
        const frameCanvas = App.createFrameCanvas(App.getActiveCells(), includeLabels);
        const dataURL = frameCanvas.toDataURL(format);
        const ext = format.split('/')[1];
        App.downloadFile(dataURL, `frame-${App.state.currentFrameIndex}-layer-${App.state.activeLayerIndex}.${ext}`);
    };

    App.exportAnimation = () => {
        if (App.state.frames.length === 0) return;
        const warningEl = App.$('#export-anim-warning');
        if (warningEl) {
            warningEl.textContent = "This will trigger multiple downloads.";
            warningEl.classList.remove('hidden');
        }

        const includeLabels = App.$('#export-include-labels')?.checked;
        const firstFrameCells = App.state.frames[0]?.layers[0]?.cells;
        const downloads = [];

        App.state.frames.forEach((frame, frameIdx) => {
            const topLayer = frame.layers[0];
            if (topLayer) {
                const cellsForExport = getExportCells(topLayer, includeLabels, firstFrameCells);
                downloads.push({ cells: cellsForExport, frameIdx });
            }
        });

        let downloadIndex = 0;
        const downloadNext = () => {
            if (downloadIndex >= downloads.length) {
                warningEl?.classList.add('hidden');
                return;
            }
            const { cells, frameIdx } = downloads[downloadIndex];
            const frameCanvas = App.createFrameCanvas(cells, includeLabels);
            const dataURL = frameCanvas.toDataURL('image/png');
            App.downloadFile(dataURL, `anim-frame-${String(frameIdx).padStart(3, '0')}.png`);
            downloadIndex++;
            setTimeout(downloadNext, 200);
        };
        downloadNext();
    };

    App.exportAnimationGIF = async () => {
        if (App.state.frames.length < 1) {
            return alert("Animation requires at least 1 frame.");
        }
        const warningEl = App.$('#export-anim-warning');
        const exportButtons = App.$$('#export-btn');
        const includeLabels = App.$('#export-include-labels')?.checked;
        const frameDelay = 1000 / App.state.animation.fps;

        try {
            if (warningEl) {
                warningEl.textContent = "Processing GIF...";
                warningEl.classList.remove('hidden');
            }
            exportButtons.forEach(b => b.disabled = true);

            const gif = new GIF({ workers: 2, quality: 10, workerScript: 'gif.worker.js' });
            gif.on('progress', (p) => {
                if (warningEl) warningEl.textContent = `Encoding GIF... ${Math.round(p * 100)}%`;
            });

            const firstFrameCells = App.state.frames[0]?.layers[0]?.cells;
            for (const frame of App.state.frames) {
                const topLayer = frame.layers[0];
                if (topLayer && topLayer.cells) {
                    const cellsForExport = getExportCells(topLayer, includeLabels, firstFrameCells);
                    const frameCanvas = App.createFrameCanvas(cellsForExport, includeLabels);
                    gif.addFrame(frameCanvas, { delay: frameDelay });
                }
            }

            await new Promise((resolve, reject) => {
                gif.on('finished', (blob) => {
                    try {
                        const url = URL.createObjectURL(blob);
                        App.downloadFile(url, 'animation.gif');
                        URL.revokeObjectURL(url);
                        resolve();
                    } catch (e) {
                        reject(e);
                    }
                });
                gif.on('abort', () => reject(new Error("GIF encoding aborted.")));
                gif.render();
            });
        } catch (error) {
            console.error("Failed to export GIF:", error);
            if (warningEl) warningEl.textContent = "Error exporting GIF.";
        } finally {
            warningEl?.classList.add('hidden');
            exportButtons.forEach(b => b.disabled = false);
        }
    };

    App.exportAnimationWEBP = async () => {
        if (App.state.frames.length < 1) {
            return alert("Animation requires at least 1 frame.");
        }
        const warningEl = App.$('#export-anim-warning');
        const exportButtons = App.$$('#export-btn');
        const includeLabels = App.$('#export-include-labels')?.checked;
        const frameDuration = 1000 / App.state.animation.fps;

        try {
            if (warningEl) {
                warningEl.textContent = "Processing...";
                warningEl.classList.remove('hidden');
            }
            exportButtons.forEach(b => b.disabled = true);

            const writer = new WebPWriter();
            const firstFrameCells = App.state.frames[0]?.layers[0]?.cells;
            for (const frame of App.state.frames) {
                const topLayer = frame.layers[0];
                if (topLayer && topLayer.cells) {
                    const cellsForExport = getExportCells(topLayer, includeLabels, firstFrameCells);
                    const frameCanvas = App.createFrameCanvas(cellsForExport, includeLabels);
                    writer.addFrame(frameCanvas.toDataURL('image/webp', { quality: 0.8 }), { duration: frameDuration });
                }
            }

            if (warningEl) warningEl.textContent = "Encoding WEBP...";
            const webpBlob = await writer.complete({ loop: 0 });
            const url = URL.createObjectURL(webpBlob);
            App.downloadFile(url, 'animation.webp');
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error("Failed to export WEBP:", error);
            if (warningEl) warningEl.textContent = "Error exporting WEBP.";
        } finally {
            warningEl?.classList.add('hidden');
            exportButtons.forEach(b => b.disabled = false);
        }
    };
})();
