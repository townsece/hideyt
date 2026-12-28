const thumbnailPath = "#contents ytd-rich-item-renderer #content";
const containerPath = "#contents ytd-rich-item-renderer:not(ytd-rich-section-renderer *)";
const videoPath = ":scope > #content, :scope > yt-lockup-view-model";
const resumeOverlayPath = ".ytd-thumbnail-overlay-resume-playback-renderer";
const resumeOverlayPath_new = ".ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment";
const upcomingOverlayPath = "#time-status [aria-label=\"Upcoming\"]";
const railPath = "ytd-rich-grid-renderer ytd-rich-section-renderer";

const gridBoxPath = "ytd-rich-grid-renderer";
const gridBoxContentPath = ":scope > #contents";

const refilterDelayMs = 750;
let newVideoObserver = null;
let refilterTimer = null;

// make sure we get the actual page not an old one in background
function findActiveGrid() {
    return Array.from(document.querySelectorAll(gridBoxPath)).find(grid => grid.checkVisibility()) ?? null;
}

function stopWatchingForNewVideos() {
    clearTimeout(refilterTimer);
    newVideoObserver?.disconnect();
    newVideoObserver = null;
}

function watchForNewVideos(request) {
    stopWatchingForNewVideos();

    let gridContents = findActiveGrid()?.querySelector(gridBoxContentPath);
    if (!gridContents) {
        console.warn("hideyt: no video grid found to watch for new videos");
        return;
    }
    const observeOptions = { childList: true };

    newVideoObserver = new MutationObserver(records => {
        let anyAdded = records.some(record => Array.from(record.addedNodes).some(node => node.nodeType === Node.ELEMENT_NODE));
        if (!anyAdded) {
            return;
        }
        clearTimeout(refilterTimer);
        refilterTimer = setTimeout(() => {
            // grid belongs to a page we've since navigated away from - wait until it's shown again
            if (!gridContents.checkVisibility()) {
                return;
            }
            // a refilter only removes nodes (rails) and changes attributes, neither of which re-triggers this
            orchestrateRemoveWatched(request);
        }, refilterDelayMs);
    });
    newVideoObserver.observe(gridContents, observeOptions);
}

function handleRequest(request) {
    stopWatchingForNewVideos();
    orchestrateRemoveWatched(request);
    if (request.refilterOnLoad) {
        watchForNewVideos(request);
    }
}

// mark boxes hidden by this extension
const hiddenAttr = "data-hideyt-hidden";

function ensureHideStyle() {
    if (document.getElementById("hideyt-style")) {
        return;
    }
    let style = document.createElement("style");
    style.id = "hideyt-style";
    style.textContent = `[${hiddenAttr}] { display: none !important; }`;
    document.head.append(style);
}

function orchestrateRemoveWatched(request) {
    let grid = findActiveGrid();
    if (!grid) {
        console.warn("hideyt: no video grid found");
        return;
    }

    // wipe rails if selected
    if (request.hideRails) {
        grid.querySelectorAll(railPath).forEach(rail => rail.remove());
    }

    let selectorsToRemove = [resumeOverlayPath, resumeOverlayPath_new];
    if (request.hideUpcoming) {
        selectorsToRemove.push(upcomingOverlayPath);
    }

    // reform the grid to evade youtube re-rendering in already-handled gridboxes
    ensureHideStyle();
    let containers = Array.from(grid.querySelectorAll(containerPath));
    containers.forEach(box => {
        let video = box.querySelector(videoPath);
        let shouldHide = !!video && selectorsToRemove.some(path => video.querySelector(path));
        box.toggleAttribute(hiddenAttr, shouldHide);
    });

    if (request.applyCustomColumns) {
        console.log(`setting columns to ${request.requestedColumns}`);
        let requestedColumnsString = String(request.requestedColumns);
        let flexStyle = grid.getAttribute("style");
        if (flexStyle) {
            flexStyle = flexStyle.replaceAll(/([a-zA-Z0-9\-]+): \d;/gi, `$1: ${requestedColumnsString};`);
            grid.setAttribute("style", flexStyle);
        }
        containers.forEach(box => box.setAttribute("items-per-row", requestedColumnsString));
    }
}

browser.runtime.onMessage.addListener((request) => {
    // Ensure everything has finished loading before firing
    if (document.readyState === 'loading' || document.readyState === 'interactive') {
        document.addEventListener("DOMContentLoaded", () => {
            handleRequest(request);
        })
    } else {
        handleRequest(request);
    }
    return Promise.resolve({ response: "success" });
});
