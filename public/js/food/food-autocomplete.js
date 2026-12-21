/**
 * Reusable food autocomplete widget (uses database-utils search pipeline).
 * Requires: database-utils.js loaded first.
 */

function showServingBubble(description, targetElement) {
    if (!description || !targetElement) return;
    const bubble = document.createElement('div');
    bubble.className = 'serving-bubble';
    bubble.textContent = description;
    targetElement.parentNode.appendChild(bubble);
    const rect = targetElement.getBoundingClientRect();
    bubble.style.top = (rect.bottom + 5) + 'px';
    bubble.style.left = rect.left + 'px';
    setTimeout(function () {
        bubble.remove();
    }, 3000);
}

/**
 * @param {Array<string|{name:string,fdc_id?:number|null,source?:string}>} foodList
 * @param {HTMLInputElement} [foodInput]
 * @param {HTMLInputElement} [gramsInput]
 * @param {HTMLElement} [listEl]
 */
function setupAutocomplete(foodList, foodInput, gramsInput, listEl) {
    let entries = [];
    if (
        foodList &&
        foodList.length &&
        typeof foodList[0] === 'object' &&
        foodList[0].name
    ) {
        entries = foodList;
    } else if (Array.isArray(foodList)) {
        entries = foodList.map(function (n) {
            return {
                name: typeof n === 'string' ? n : n.name,
                fdc_id: typeof n === 'object' && n && 'fdc_id' in n ? n.fdc_id : null,
                source: typeof n === 'object' && n && n.source ? n.source : 'legacy',
            };
        });
    }

    const inputEl =
        foodInput && foodInput.nodeType === 1
            ? foodInput
            : document.querySelector('.food');
    const gramsEl =
        gramsInput && gramsInput.nodeType === 1
            ? gramsInput
            : document.querySelector('.grams');
    const ac =
        listEl && listEl.nodeType === 1
            ? listEl
            : document.getElementById('autocompleteList');
    let debounceTimer = null;
    let currentMatches = [];
    let highlightedIndex = 0;

    function setListVisible(visible) {
        if (!ac) return;
        ac.style.display = visible ? 'block' : 'none';
    }

    function fillServingHints(entry) {
        if (entry.fdc_id != null && entry.fdc_id !== '') {
            getFoodById(entry.fdc_id).then(function (food) {
                if (!food || !gramsEl) return;
                if (food.serving_weight != null) {
                    gramsEl.value = typeof gramsToInputValue === 'function'
                        ? gramsToInputValue(food.serving_weight)
                        : food.serving_weight;
                    gramsEl.select();
                }
                if (food.serving_description) {
                    showServingBubble(food.serving_description, gramsEl);
                }
            });
        } else if (entry.source === 'recipe') {
            getFoodFromRecipeStore(entry.name).then(function (recipeRow) {
                if (!recipeRow || !gramsEl) return;
                if (recipeRow.servingWeight1 != null) {
                    window._radiantSkipGramsClear = true;
                    gramsEl.value = typeof gramsToInputValue === 'function'
                        ? gramsToInputValue(recipeRow.servingWeight1)
                        : recipeRow.servingWeight1;
                    gramsEl.select();
                }
                if (recipeRow.servingDescription1) {
                    showServingBubble(recipeRow.servingDescription1, gramsEl);
                }
            });
        } else {
            fetchValueForKey(entry.name, 'servingWeight1', function (value) {
                if (value && gramsEl) {
                    window._radiantSkipGramsClear = true;
                    gramsEl.value = typeof gramsToInputValue === 'function'
                        ? gramsToInputValue(value)
                        : value;
                    gramsEl.select();
                }
            });
            fetchValueForKey(entry.name, 'servingDescription1', function (description) {
                if (description) {
                    showServingBubble(description, gramsEl);
                }
            });
        }
    }

    function selectEntry(entry) {
        inputEl.value = entry.name;
        if (entry.fdc_id != null && entry.fdc_id !== '') {
            inputEl.dataset.fdcId = String(entry.fdc_id);
        } else {
            delete inputEl.dataset.fdcId;
        }
        if (entry.source === 'recipe') {
            inputEl.dataset.foodSource = 'recipe';
        } else {
            delete inputEl.dataset.foodSource;
        }
        if (ac) {
            ac.innerHTML = '';
            setListVisible(false);
        }
        currentMatches = [];
        highlightedIndex = 0;
        window._radiantSkipGramsClear = true;
        if (gramsEl) {
            gramsEl.focus();
            gramsEl.select();
        }
        fillServingHints(entry);
    }

    function setHighlightedIndex(index) {
        if (!ac || index < 0 || index >= currentMatches.length) return;
        highlightedIndex = index;
        ac.querySelectorAll('.ac-row').forEach(function (item, i) {
            item.classList.toggle('autocomplete-highlighted', i === index);
        });
    }

    function sourceLabel(entry) {
        var s = entry && entry.source;
        if (s === 'recipe') {
            return 'Custom recipe';
        }
        if (s === 'legacy') {
            return 'Legacy';
        }
        if (s === 'sr_legacy' || s === 'branded') {
            return 'USDA';
        }
        return '';
    }

    function setCountText(countEl, matchCount) {
        var dbCount = typeof _fdcCount === 'number' ? _fdcCount : null;
        if (dbCount != null) {
            countEl.textContent = matchCount + ' matches · ' + dbCount + ' in database';
        } else {
            countEl.textContent = matchCount + ' matches';
        }
    }

    function renderList(matches) {
        if (!ac) return;
        currentMatches = matches;
        highlightedIndex = 0;
        while (ac.firstChild) ac.removeChild(ac.firstChild);
        if (!matches.length) {
            setListVisible(false);
            return;
        }
        setListVisible(true);

        var header = document.createElement('div');
        header.className = 'ac-header';

        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'ac-close';
        closeBtn.textContent = 'Close Suggestions';
        closeBtn.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            inputEl.value = '';
            delete inputEl.dataset.fdcId;
            delete inputEl.dataset.foodSource;
            currentMatches = [];
            highlightedIndex = 0;
            ac.innerHTML = '';
            setListVisible(false);
        });
        header.appendChild(closeBtn);

        var count = document.createElement('div');
        count.className = 'ac-count';
        setCountText(count, matches.length);
        header.appendChild(count);

        ac.appendChild(header);

        matches.forEach(function (entry, index) {
            var row = document.createElement('div');
            row.className = 'ac-row';
            if (index === 0) {
                row.classList.add('autocomplete-highlighted');
            }
            var emoji = typeof getFoodEmoji === 'function' ? getFoodEmoji(entry.name) : '';
            var nameSpan = document.createElement('span');
            nameSpan.className = 'ac-name';
            nameSpan.textContent = (emoji ? emoji + ' ' : '') + entry.name;
            row.appendChild(nameSpan);

            var label = sourceLabel(entry);
            if (label) {
                var badge = document.createElement('span');
                badge.className = 'ac-source-badge';
                badge.textContent = label;
                row.appendChild(badge);
            }

            if (entry.fdc_id != null && entry.fdc_id !== '') {
                row.dataset.fdcId = String(entry.fdc_id);
            }
            if (entry.isRecent) {
                row.dataset.recent = 'true';
            }

            row.addEventListener('mouseenter', function () {
                setHighlightedIndex(index);
            });
            row.addEventListener('click', function () {
                selectEntry(entry);
            });
            ac.appendChild(row);
        });
    }

    async function resolveRecentSelections() {
        const rawSelections = RadiantStorage.nutrition.getRecentFoodSelections();
        if (!rawSelections.length) return [];

        const limit = RadiantStorage.nutrition.getRecentSelectionsLimit();
        const recentKeys = rawSelections.slice(0, limit);

        const resolved = await Promise.all(
            recentKeys.map(async (key) => {
                if (key.startsWith('name:')) {
                    const name = key.slice(5);
                    return { name, fdc_id: null, source: 'legacy', isRecent: true };
                }
                if (key.startsWith('fdc:')) {
                    const idStr = key.slice(4);
                    const fdcId = Number(idStr);
                    if (!Number.isFinite(fdcId)) {
                        return { name: idStr, fdc_id: null, source: 'legacy', isRecent: true };
                    }
                    try {
                        const food = await getFoodById(fdcId);
                        if (food && food.name) {
                            return { name: food.name, fdc_id: food.fdc_id, source: food.source || 'sr_legacy', isRecent: true };
                        }
                    } catch (_) {
                        // ignore resolution errors
                    }
                    return { name: idStr, fdc_id: fdcId, source: 'legacy', isRecent: true };
                }
                return null;
            })
        );

        const deduped = new Map();
        for (const entry of resolved) {
            if (!entry) continue;
            const key = entry.name.toLowerCase();
            if (!deduped.has(key)) {
                deduped.set(key, entry);
            }
        }

        return Array.from(deduped.values());
    }

    async function renderRecentSelections() {
        if (!ac || !inputEl) return;
        const matches = await resolveRecentSelections();
        if (!matches.length) {
            setListVisible(false);
            return;
        }
        renderList(matches);
    }

    inputEl.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' || !currentMatches.length) return;
        event.preventDefault();
        selectEntry(currentMatches[highlightedIndex]);
    });

    inputEl.addEventListener('focus', function () {
        if (this.value.trim().length === 0) {
            renderRecentSelections();
        }
    });

    inputEl.addEventListener('blur', function () {
        // Small delay so click on suggestion fires first (mousedown -> click -> blur)
        setTimeout(function () {
            if (ac) {
                setListVisible(false);
            }
        }, 100);
    });

    inputEl.addEventListener('input', function () {
        const userInput = this.value;
        if (debounceTimer) clearTimeout(debounceTimer);

        if (userInput.length === 0) {
            currentMatches = [];
            highlightedIndex = 0;
            if (ac) {
                ac.innerHTML = '';
            }
            delete inputEl.dataset.fdcId;
            delete inputEl.dataset.foodSource;
            renderRecentSelections();
            return;
        }

        if (userInput.length <= 2) {
            debounceTimer = setTimeout(async function () {
                const words = userInput.toLowerCase().split(/\s+/).filter(Boolean);
                const recent = await resolveRecentSelections();
                const recentMatches = recent.filter(function (e) {
                    const entryWords = e.name.toLowerCase().split(/\s+/).filter(Boolean);
                    return words.every(function (w) {
                        return entryWords.some(function (ew) {
                            return ew.startsWith(w);
                        });
                    });
                });
                renderList(recentMatches.slice(0, AUTOCOMPLETE_LIMIT));
            }, 250);
            return;
        }

        debounceTimer = setTimeout(async function () {
            const words = userInput.toLowerCase().split(/\s+/).filter(Boolean);

            if (_fdcCount > ARRAY_MODE_MAX_FOODS && (await getFdcMeta()).brandedImportComplete) {
                const fdcFound = await searchFoodsByPrefix(userInput, AUTOCOMPLETE_LIMIT);
                const customFound = await searchCustomRecipesByPrefix(userInput, AUTOCOMPLETE_LIMIT);
                const seen = new Set();
                const merged = [];
                customFound.forEach(function (e) {
                    const k = e.name.toLowerCase();
                    if (!seen.has(k)) {
                        seen.add(k);
                        merged.push(e);
                    }
                });
                fdcFound.forEach(function (e) {
                    const k = e.name.toLowerCase();
                    if (!seen.has(k)) {
                        seen.add(k);
                        merged.push(e);
                    }
                });

                const recent = await resolveRecentSelections();
                const recentMatches = recent.filter(function (e) {
                    const lower = e.name.toLowerCase();
                    return words.every(function (w) {
                        return lower.includes(w);
                    });
                });
                const recentNames = new Set(recentMatches.map(function (e) {
                    return e.name.toLowerCase();
                }));
                const mergedNonRecent = merged.filter(function (e) {
                    return !recentNames.has(e.name.toLowerCase());
                });

                const combined = recentMatches.concat(
                    sortFoodAutocompleteMatches(mergedNonRecent, userInput)
                );
                renderList(combined.slice(0, AUTOCOMPLETE_LIMIT));
                return;
            }

            const filtered = entries.filter(function (e) {
                const lower = e.name.toLowerCase();
                return words.every(function (w) {
                    return lower.includes(w);
                });
            });

            const recent = await resolveRecentSelections();
            const recentMatches = recent.filter(function (e) {
                const lower = e.name.toLowerCase();
                return words.every(function (w) {
                    return lower.includes(w);
                });
            });
            const recentNames = new Set(recentMatches.map(function (e) {
                return e.name.toLowerCase();
            }));
            const filteredNonRecent = filtered.filter(function (e) {
                return !recentNames.has(e.name.toLowerCase());
            });

            const combined = recentMatches.concat(
                sortFoodAutocompleteMatches(filteredNonRecent, userInput)
            );
            renderList(combined.slice(0, AUTOCOMPLETE_LIMIT));
        }, 250);
    });

    return { renderRecentSelections };
}

/** Bootstrap autocomplete from IndexedDB food cache. */
async function initFoodAutocomplete(foodInput, gramsInput, listEl) {
    try {
        const result = await loadFoodNamesAndCache();
        const widget = setupAutocomplete(result.entries, foodInput, gramsInput, listEl);
        if (document.activeElement === foodInput) {
            widget.renderRecentSelections();
        }
    } catch (e) {
        console.error('Food autocomplete init failed:', e);
        const widget = setupAutocomplete([], foodInput, gramsInput, listEl);
        if (document.activeElement === foodInput) {
            widget.renderRecentSelections();
        }
    }
}
