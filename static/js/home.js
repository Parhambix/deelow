"use strict";

// ─────────────────────────────────────────
// State
// ─────────────────────────────────────────
// Keyed by user id (number): { liked: bool, starred: bool }

const state = new Map();
const cache = new Map();
let   activeModal = null;


function getState(id) {
    return state.get(id) ?? { liked: false, starred: false };
}

function setState(id, next) {
    state.set(id, next);
}


// ─────────────────────────────────────────
// Network
// ─────────────────────────────────────────

const api = {

    async like(toUserId) {
        const res = await fetch("/api/interactions/like", {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body:    JSON.stringify({ to_user_id: toUserId }),
        });
        if (!res.ok) throw new Error(`like failed: ${res.status}`);
        return res.json();
    },

    async star(toUserId) {
        const res = await fetch("/api/interactions/star", {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body:    JSON.stringify({ to_user_id: toUserId }),
        });
        if (!res.ok) throw new Error(`star failed: ${res.status}`);
        return res.json();
    },

    async profile(id) {
        const res = await fetch(`/api/profile/${id}`);
        if (!res.ok) throw new Error(`profile failed: ${res.status}`);
        return res.json();
    },
};


function getCard(id) {
    return document.querySelector(`.participant-card[data-user-id="${id}"]`);
}


function updateCardUI(id) {
    const card = getCard(id);
    if (!card) return;

    const { liked, starred } = getState(id);

    const starBtn = card.querySelector(".star-btn");
    starBtn.classList.toggle("active", starred);
    starBtn.querySelector("i").className =
        starred ? "bi bi-star-fill" : "bi bi-star";

    const likeBtn = card.querySelector(".like-btn");
    likeBtn.classList.toggle("active", liked);
    likeBtn.querySelector("i").className =
        liked ? "bi bi-heart-fill" : "bi bi-heart";

    card.classList.toggle("starred-card", starred);
}

function updateModalUI() {
    if (activeModal === null) return;

    const likeBtn = document.getElementById("modal-like");
    const starBtn = document.getElementById("modal-star");
    if (!likeBtn || !starBtn) return;

    const { liked, starred } = getState(activeModal);

    likeBtn.classList.toggle("active", liked);
    likeBtn.querySelector("i").className =
        liked ? "bi bi-heart-fill" : "bi bi-heart";

    starBtn.classList.toggle("active", starred);
    starBtn.querySelector("i").className =
        starred ? "bi bi-star-fill" : "bi bi-star";
}


async function toggleLike(id) {
    const prev = getState(id);

    setState(id, {
        liked:   !prev.liked,
        starred: prev.liked ? false : prev.starred,
    });
    updateCardUI(id);
    updateModalUI();

    try {
        const data = await api.like(id);
        if (!data.success) throw new Error("API returned success=false");
        setState(id, { liked: data.liked, starred: data.starred });
    } catch (err) {
        console.error(err);
        setState(id, prev);
    }

    updateCardUI(id);
    updateModalUI();
}

async function toggleStar(id) {
    const prev     = getState(id);
    const willStar = !prev.starred;

    setState(id, {
        liked:   willStar ? true : prev.liked,
        starred: willStar,
    });
    updateCardUI(id);
    updateModalUI();

    try {
        const data = await api.star(id);
        if (!data.success) throw new Error("API returned success=false");

        if (data.previous_star != null) {
            const prevId = data.previous_star;
            setState(prevId, { ...getState(prevId), starred: false });
            updateCardUI(prevId);
        }

        setState(id, { liked: data.liked, starred: data.starred });
    } catch (err) {
        console.error(err);
        setState(id, prev);
    }

    updateCardUI(id);
    updateModalUI();
}


async function fetchProfile(id) {
    if (cache.has(id)) return cache.get(id);
    const data = await api.profile(id);
    if (!data.success) throw new Error("profile API error");
    cache.set(id, data.user);
    return data.user;
}

async function openProfile(id) {
    activeModal = id;

    const sheet = ProfileSheet.getSheet();
    sheet.onClose = () => { activeModal = null; };

    await sheet.openWithFetch(async () => {
        const user = await fetchProfile(id);
        return ProfileSheet.renderProfile(user, {
            showActions: true,
            getState,
        });
    });
}


document.addEventListener("DOMContentLoaded", () => {

    document.querySelectorAll(".participant-card").forEach(card => {
        const id = Number(card.dataset.userId);
        setState(id, {
            liked:   card.dataset.liked   === "1",
            starred: card.dataset.starred === "1",
        });
    });

    const list = document.querySelector(".participants-list");

    list?.addEventListener("click", e => {
        const card = e.target.closest(".participant-card");
        if (!card) return;

        const id = Number(card.dataset.userId);

        if (e.target.closest("[data-action='star']")) {
            toggleStar(id);
            return;
        }

        if (e.target.closest("[data-action='like']")) {
            toggleLike(id);
            return;
        }

        if (e.target.closest("[data-action='open']")) {
            openProfile(id);
        }
    });

    ProfileSheet.getSheet()?.contentEl?.addEventListener("click", e => {
        const btn = e.target.closest(".modal-action-btn");
        if (!btn) return;

        const id = Number(btn.dataset.userId);
        if (btn.id === "modal-like") toggleLike(id);
        if (btn.id === "modal-star") toggleStar(id);
    });

});
