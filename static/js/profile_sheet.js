"use strict";

/**
 * Shared bottom-sheet profile modal: rendering + open/close/swipe behavior.
 * Used by home.js (participant profiles) and profile_modal.js (my profile).
 */
const ProfileSheet = (function () {

    const CLOSE_THRESHOLD = 110;

    let instance = null;

    function parseTags(raw) {
        if (Array.isArray(raw)) return raw;
        if (!raw) return [];
        try { return JSON.parse(raw); } catch { return []; }
    }

    function renderTags(raw) {
        const tags = parseTags(raw);
        if (!tags.length) return "";
        const pills = tags.map(t => `<span class="tag-pill">${t}</span>`).join("");
        return `<div class="modal-tags">${pills}</div>`;
    }

    function photoSrc(user) {
        return user.photo
            ? `/static/uploads/${user.photo}`
            : "/static/img/placeholder.jpg";
    }

    function hostBadge(user) {
        if (!user.is_admin) return "";
        return `<span class="host-badge"><i class="bi bi-patch-check-fill"></i>میزبان</span>`;
    }

    function renderActionButtons(user, getState) {
        if (user.is_self || typeof getState !== "function") return "";

        const { liked, starred } = getState(user.id);

        return `
            <div class="modal-cover-actions">
                <button
                    id="modal-star"
                    class="modal-action-btn star ${starred ? "active" : ""}"
                    data-user-id="${user.id}"
                    aria-label="ستاره"
                >
                    <i class="${starred ? "bi bi-star-fill" : "bi bi-star"}"></i>
                </button>
                <button
                    id="modal-like"
                    class="modal-action-btn like ${liked ? "active" : ""}"
                    data-user-id="${user.id}"
                    aria-label="لایک"
                >
                    <i class="${liked ? "bi bi-heart-fill" : "bi bi-heart"}"></i>
                </button>
            </div>
        `;
    }

    function renderProfile(user, { showActions = false, getState = null } = {}) {
        return `
            <div class="modal-cover">
                <img src="${photoSrc(user)}" alt="${user.name}">
                ${showActions ? renderActionButtons(user, getState) : ""}
            </div>
            <div class="modal-body">
                <h2 class="modal-name">${user.name}، ${user.age} ${hostBadge(user)}</h2>
                ${user.occupation ? `<p class="modal-field">${user.occupation}</p>` : ""}
                ${user.education  ? `<p class="modal-field modal-edu">${user.education}</p>` : ""}
                ${user.bio        ? `<p class="modal-bio">${user.bio}</p>` : ""}
                ${renderTags(user.tags)}
            </div>
        `;
    }

    function createInstance() {
        const overlay = document.getElementById("profile-sheet-overlay");
        const modal   = document.getElementById("profile-sheet-modal");
        const content = document.getElementById("profile-sheet-content");
        const scroll  = document.getElementById("profile-sheet-scroll");
        const handle  = document.getElementById("profile-sheet-drag-handle");

        if (!overlay || !modal || !content) return null;

        let isOpen    = false;
        let onCloseFn = null;

        function close() {
            if (!isOpen) return;
            isOpen = false;
            overlay.classList.remove("visible");
            modal.classList.remove("open");
            modal.style.transform = "";
            if (onCloseFn) onCloseFn();
        }

        function open(html) {
            scroll.scrollTop = 0;
            content.innerHTML = html;
            overlay.classList.add("visible");
            modal.classList.add("open");
            isOpen = true;
        }

        async function openWithFetch(fetchAndRender) {
            scroll.scrollTop = 0;
            content.innerHTML = `<div class="modal-loading">در حال بارگذاری…</div>`;
            overlay.classList.add("visible");
            modal.classList.add("open");
            isOpen = true;

            try {
                content.innerHTML = await fetchAndRender();
            } catch {
                content.innerHTML = `<div class="modal-error">خطا در بارگذاری پروفایل</div>`;
            }
        }

        overlay.addEventListener("click", close);

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && isOpen) close();
        });

        let dragging = false;
        let startY   = 0;
        let deltaY   = 0;

        function onPointerDown(e) {
            const fromHandle = e.target.closest("#profile-sheet-drag-handle");
            if (!fromHandle && scroll.scrollTop > 0) return;

            dragging = true;
            startY   = e.clientY;
            deltaY   = 0;
            modal.classList.add("dragging");
            modal.setPointerCapture(e.pointerId);
        }

        function onPointerMove(e) {
            if (!dragging) return;
            deltaY = Math.max(0, e.clientY - startY);
            modal.style.transform = `translateY(${deltaY}px)`;
        }

        function endDrag() {
            if (!dragging) return;
            dragging = false;
            modal.classList.remove("dragging");
            modal.style.transform = "";
            if (deltaY > CLOSE_THRESHOLD) close();
            deltaY = 0;
        }

        handle?.addEventListener("pointerdown", onPointerDown);
        modal.addEventListener("pointerdown", onPointerDown);
        modal.addEventListener("pointermove", onPointerMove);
        modal.addEventListener("pointerup", endDrag);
        modal.addEventListener("pointercancel", endDrag);

        return {
            open,
            openWithFetch,
            close,
            get isOpen() { return isOpen; },
            set onClose(fn) { onCloseFn = fn; },
            get contentEl() { return content; },
        };
    }

    function getSheet() {
        if (!instance) instance = createInstance();
        return instance;
    }

    return { getSheet, renderProfile, parseTags };

})();
